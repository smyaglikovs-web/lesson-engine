import test from 'node:test';
import assert from 'node:assert/strict';
import {aiType,canGenerate,makeBuilderRequest,validateAiProposal,createAiTarget,applyBuilderProposal,undoBuilderProposal,updateBuilderBlock,
 sourceForSelection,safeSourceBlock,browserAiAvailability,runBrowserAi} from './src/frontend/components/builder/builderAi.js';
import {chooseStableLessonId,prepareBuilderSave} from './src/frontend/components/builder/builderSave.js';
import {createEmptyBlock} from './src/frontend/components/builder/lessonBuilder.js';
const source={id:'a',type:'text',text:'Original lesson reading.',tone:'note'};
const baseline={id:'lesson-existing',title:'At the market',pages:[{id:'p1',title:'One',blocks:[source,{id:'b',type:'text',text:'Second block'}]},{id:'p2',title:'Two',blocks:[]}]};

test('explicit individual block requests preserve scoped material and do not send media bytes or hidden notes',()=>{
  const lesson={...baseline,pages:[{...baseline.pages[0],blocks:[source,{id:'media',type:'image',url:'data:image/png;base64,ABC',caption:'A train'},{id:'hidden',type:'teacher_notes',aim:'PRIVATE NOTE'}]}]};
  assert.equal(sourceForSelection(lesson,lesson.pages[0],':block',source),source.text);
  const context=sourceForSelection(lesson,lesson.pages[0],':all',source);
  assert.match(context,/Original/);assert.match(context,/A train/);assert.doesNotMatch(context,/PRIVATE NOTE|base64/);
  const req=makeBuilderRequest({operation:'append',targetType:'matching',original:source,sourceText:source.text,instruction:'',level:'A2'});
  assert.equal(req.allowHosted,false);assert.equal(req.targetType,'matching');assert.equal(req.sourceBlock.text,source.text);
  assert.throws(()=>makeBuilderRequest({operation:'generate',targetType:'text',sourceText:'',instruction:'',level:'A2'}));
  assert.equal(canGenerate('audio'),false);
  assert.deepEqual(safeSourceBlock({type:'image',url:'https://example.test/x',caption:'Train'}),{type:'image',caption:'Train'});
});

test('same-type validated proposals reject unexpected types; ungraded written answers remain ungraded',()=>{
  assert.equal(validateAiProposal([{type:'text',text:'More detail',url:'https://example.test'}],'text','expand')[0].url,undefined);
  assert.throws(()=>validateAiProposal([{type:'image',url:'https://example.test'}],'text','expand'));
  assert.throws(()=>validateAiProposal([{type:'text',text:'x'},{type:'text',text:'y'}],'text','generate'));
  assert.throws(()=>validateAiProposal([{type:'multiple_choice',question:'Q?',options:['Yes','No'],correct:0}],'true_false','generate'));
  const block=validateAiProposal([{type:'gap_fill',text:'I [?] here.'}],'gap_fill','generate')[0];
  assert.equal(block.text,'I [?] here.');
  assert.equal(aiType('paragraph'),'text');
});

test('apply and scoped undo preserve original IDs, placement, formatting and unrelated recent edits',()=>{
  const target=createAiTarget(baseline.pages[0],0,'expand','text');
  const result=applyBuilderProposal(baseline,target,[{type:'text',text:'Expanded content.'}],'replace');
  assert.equal(result.lesson.pages[0].blocks[0].id,'a');assert.equal(result.lesson.pages[0].blocks[0].tone,'note');
  assert.equal(baseline.pages[0].blocks[0].text,source.text);
  const otherEdit={...result.lesson,pages:[{...result.lesson.pages[0],blocks:[result.lesson.pages[0].blocks[0],{id:'b',type:'text',text:'More recent edit'}]},baseline.pages[1]]};
  const undone=undoBuilderProposal(otherEdit,result.transaction);
  assert.equal(undone.pages[0].blocks[0].text,source.text);
  assert.equal(undone.pages[0].blocks[1].text,'More recent edit');
  assert.throws(()=>applyBuilderProposal(otherEdit,target,[{type:'text',text:'Replacement'}],'replace'));
  const added=applyBuilderProposal(baseline,createAiTarget(baseline.pages[0],0,'append','matching'),[{type:'matching',pairs:[{left:'one',right:'1'}]}],'insert');
  assert.equal(added.lesson.pages[0].blocks[0],source);
  assert.deepEqual(added.lesson.pages[0].blocks.map(b=>b.type),['text','matching','text']);
  assert.deepEqual(undoBuilderProposal(added.lesson,added.transaction),baseline);
  const direct=applyBuilderProposal(baseline,createAiTarget(baseline.pages[0],1,'generate','heading'),[{type:'heading',text:'Heading'}],'insert');
  assert.equal(direct.lesson.pages[0].blocks[1].text,'Heading');
});

test('late media result only addresses stable page/block ID and cannot overwrite a newer media edit',()=>{
  const a={id:'media',type:'audio',title:'Original',url:''};
  const lesson={pages:[{id:'p1',blocks:[{id:'other',type:'text',text:'Unchanged'},a]},{id:'p2',blocks:[]}]};
  const moved={...lesson,pages:[lesson.pages[1],lesson.pages[0]]};
  const updated=updateBuilderBlock(moved,'p1','media',a,{...a,url:'/api/media/1'});
  assert.equal(updated.pages[1].blocks[1].url,'/api/media/1');
  const recent={pages:[{id:'p1',blocks:[{...a,title:'New source'}]}]};
  assert.equal(updateBuilderBlock(recent,'p1','media',a,{...a,url:'/api/media/1'}),recent);
  assert.equal(updateBuilderBlock(lesson,'p2','media',a,{...a,url:'/api/media/1'}),lesson);
});

test('save preflight retains identity, allows unchanged legacy blocks, catches incomplete new blocks and size cap',()=>{
  const stable=chooseStableLessonId(undefined,'lesson-abc123456789');
  assert.equal(stable,'lesson-abc123456789');
  assert.equal(chooseStableLessonId('existing',stable),'existing');
  assert.notEqual(chooseStableLessonId(undefined,'foreign'), 'foreign');
  const unchanged={...baseline,pages:[{id:'p1',blocks:[{id:'old',type:'image',images:[]},source]}]};
  assert.equal(prepareBuilderSave(unchanged,unchanged).pages[0].blocks[0].id,'old');
  assert.throws(()=>prepareBuilderSave({...baseline,pages:[{id:'p1',blocks:[createEmptyBlock('image')]}]},baseline),/Страница 1, блок 1/);
  assert.throws(()=>prepareBuilderSave({...baseline,pages:[{id:'p1',blocks:[{id:'x',type:'text',text:'x'.repeat(1_810_000)}]}]},baseline),/1,8/);
  const prepared=prepareBuilderSave(baseline,baseline);
  assert.equal(prepared.id,baseline.id);
  assert.equal(prepared.pages[0].blocks[0],source);
});

test('browser-native adapter is optional, uses local API only and cleans up sessions',async()=>{
  let destroyed=false,received='';
  const model={availability:async()=> 'available',create:async()=>({prompt:async text=>{received=text;return JSON.stringify({blocks:[{type:'text',text:'Local result'}]});},destroy:()=>{destroyed=true;}})};
  const req=makeBuilderRequest({operation:'generate',targetType:'text',sourceText:'',instruction:'At the station.',level:'A2',provider:'browser'});
  const data=await runBrowserAi(req,'text',{model,availability:'available'});
  assert.equal(data.provider,'browser');assert.equal(data.newBlocks[0].text,'Local result');assert.match(received,/At the station/);assert.ok(destroyed);
  assert.equal(await browserAiAvailability(undefined),'unavailable');
});
