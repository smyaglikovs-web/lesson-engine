import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareScaffoldProposal,scaffoldFieldLimits} from './src/frontend/components/builder/scaffoldLesson.js';
import {prepareBlock,prepareLesson} from './src/lessonInput.js';
import {prepareBuilderSave} from './src/frontend/components/builder/builderSave.js';
const reading='Mia takes a short bus trip to the library. She borrows a book and meets her friend outside.';
const lesson={title:'Library',level:'A2',topic:'Library',pages:[
  {id:'p1',title:'Reading',blocks:[{id:'h1',type:'heading',text:'Read and listen',level:2},{id:'r',type:'text',text:reading}]},
  {id:'p2',title:'Practice',blocks:[{id:'h2',type:'heading',text:'Practice',level:2},{id:'q',type:'multiple_choice',question:'Where does Mia go?',options:['Library','Station'],correct:0}]},
  {id:'p3',title:'Build more',blocks:[{id:'h3',type:'heading',text:'Add your own tasks',level:2}]}
]};
const result={success:true,mode:'scaffold',outline:true,requiresTeacherReview:true,jsonText:JSON.stringify(lesson),
 audioDraft:{pageId:'p1',block:{id:'b-audio',type:'audio',mode:'device_voice',title:'Listen',transcript:reading,url:''}}};
test('compact scaffold keeps one main text and one example exercise; audio uses same transcript and no fake URL',()=>{
 const proposal=prepareScaffoldProposal(result);
 const audio=proposal.lesson.pages[0].blocks.at(-1);
 assert.deepEqual(audio,{id:'b-audio',type:'audio',mode:'device_voice',title:'Listen',transcript:reading,url:''});
 assert.equal(proposal.lesson.pages.flatMap(p=>p.blocks).filter(b=>b.type==='multiple_choice').length,1);
 assert.equal(prepareBuilderSave({...proposal.lesson,id:'new-test'}).pages[0].blocks.at(-1).transcript,reading);
 assert.deepEqual(prepareLesson(proposal.lesson).pages[0].blocks.at(-1),audio);
 assert.equal(JSON.stringify(lesson),result.jsonText);
});
test('compact proposal rejects full response, mismatched source, fabricated audio and multiple exercises',()=>{
 assert.throws(()=>prepareScaffoldProposal({...result,mode:'full'}));
 assert.throws(()=>prepareScaffoldProposal({...result,audioDraft:{...result.audioDraft,block:{...result.audioDraft.block,transcript:'Changed'}}}));
 assert.throws(()=>prepareScaffoldProposal({...result,audioDraft:{...result.audioDraft,block:{...result.audioDraft.block,url:'https://example.test/fake'}}}));
 const extra=structuredClone(lesson);extra.pages[1].blocks.push({...extra.pages[1].blocks[1],id:'q2'});
 assert.throws(()=>prepareScaffoldProposal({...result,jsonText:JSON.stringify(extra)}));
});
test('only explicit device voice with nonempty transcript may omit audio URL; real recording paths unchanged',()=>{
 assert.throws(()=>prepareBlock({type:'audio',transcript:reading,url:''}));
 assert.throws(()=>prepareBlock({type:'audio',mode:'device_voice',transcript:' ',url:''}));
 assert.throws(()=>prepareBlock({type:'audio',mode:'device_voice',transcript:reading,url:'invalid'}));
 const legacy={type:'audio',url:'https://example.test/recording.mp3',transcript:'Original'};
 assert.deepEqual(prepareBlock(legacy),legacy);
 assert.equal(prepareBlock({...legacy,mode:'device_voice'}).url,legacy.url);
});

test('compact limits match UTF-8 request bytes and topic character cap without truncating source',()=>{
 const exact=scaffoldFieldLimits({topic:'я'.repeat(200),context:'я'.repeat(300),text:'я'.repeat(1250)});
 assert.equal(exact.over,false);
 assert.equal(exact.topic.bytes,400);assert.equal(exact.context.bytes,600);assert.equal(exact.text.bytes,2500);
 assert.equal(scaffoldFieldLimits({topic:'a'.repeat(201)}).topic.over,true);
 assert.equal(scaffoldFieldLimits({context:'я'.repeat(301)}).context.over,true);
 assert.equal(scaffoldFieldLimits({text:'я'.repeat(1251)}).text.over,true);
 const preserved=scaffoldFieldLimits({topic:'   hi  ',context:' a ',text:' '+ 'a'.repeat(2499)+' '});
 assert.equal(preserved.topic.bytes,2);assert.equal(preserved.context.bytes,1);assert.equal(preserved.text.bytes,2501);
 assert.equal(preserved.text.over,true);
});
