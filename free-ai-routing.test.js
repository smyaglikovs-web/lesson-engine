import test from 'node:test';
import assert from 'node:assert/strict';
import { runAiPipeline, transformBlockWithAI, generateFullLessonWithAI, evaluateOpenInputWithAI, scanDocumentAndBuildLesson } from './src/api/ai.js';
import { generateAudioWithAI } from './src/api/audio.js';
import { freeAiStatus } from './src/api/freeInference.js';
import { prepareLesson, prepareBlock } from './src/lessonInput.js';
import { needsReview } from './src/gradingMode.js';

const freeCF={AI_ENABLE_CLOUDFLARE_FREE_FALLBACK:'true',AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'true'};
const privateEnv={PRIVATE_TEXT_BASE_URL:'http://127.0.0.1:11434/v1',PRIVATE_TEXT_MODEL:'qwen2.5:7b'};
const routerEnv={AI_ENABLE_OPENROUTER_FREE:'true',OPENROUTER_API_KEY:'synthetic-secret',OPENROUTER_FREE_TEXT_MODEL:'test/free-text:free',OPENROUTER_FREE_TEXT_PROVIDER:'fixture'};
const aiResult=data=>Response.json({choices:[{message:{content:JSON.stringify(data)}}]});
const validBlock={type:'text',text:'The train arrives at noon.'};
const prompt={operation:'generate',targetType:'text',instruction:'A short train example.',level:'A1',allowHosted:true};

test('existing provider keys and binding alone or incomplete hard-free settings never cause hosted calls',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error('network forbidden')});
  const AI={run:t.mock.fn(async()=>{throw Error('AI forbidden')})};
  const base={GROQ_API_KEY:'existing',GEMINI_API_KEY:'existing',OPENROUTER_API_KEY:'existing',AI};
  for(const env of [base,{...base,AI_ENABLE_CLOUDFLARE_FREE_FALLBACK:'true'},{...base,AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'true'},
    {...base,AI_ENABLE_OPENROUTER_FREE:'true',OPENROUTER_FREE_TEXT_MODEL:'test/paid',OPENROUTER_FREE_TEXT_PROVIDER:'fixture'},
    {...base,AI_ENABLE_GROQ_FREE:'true',GROQ_FREE_MODEL:'openai/gpt-oss-20b'},
    {...base,AI_ENABLE_GEMINI_FREE:'true',GEMINI_FREE_MODEL:'gemini-3.1-flash-lite'}]){
    const result=await runAiPipeline(env,'system','synthetic',100,true,Boolean,{allowHosted:true});
    assert.equal(result.data,null);assert.equal(result.code,'provider_not_configured');
  }
  assert.equal(fetch.mock.callCount(),0);assert.equal(AI.run.mock.callCount(),0);
  assert.equal(freeAiStatus(base).providers.length,0);
});

test('local succeeds without hosted consent; private mode never falls through even with configured free providers',async t=>{
  let ok=true;const fetch=t.mock.method(globalThis,'fetch',async(url,request)=>{
    assert.equal(String(url),'http://127.0.0.1:11434/v1/chat/completions');
    assert.equal(request.redirect,'manual');
    return ok?aiResult({value:42}):new Response('private failure',{status:503});
  });
  const ai={run:t.mock.fn(async()=>{throw Error('unexpected hosted call')})};
  const env={AI:ai,...freeCF,...routerEnv,...privateEnv};
  const local=await runAiPipeline(env,'system','input');
  assert.equal(local.provider,'private');assert.deepEqual(local.data,{value:42});
  ok=false;
  const fail=await runAiPipeline({...env,AI_PROVIDER_MODE:'private'},'system','input',100,true,Boolean,{allowHosted:true});
  assert.equal(fail.data,null);assert.equal(ai.run.mock.callCount(),0);assert.equal(fetch.mock.callCount(),2);
});

test('local -> OpenRouter pinned zero-price endpoint -> Cloudflare only last, no hidden sharing',async t=>{
  const calls=[];
  const fetch=t.mock.method(globalThis,'fetch',async(url,request)=>{
    const dest=String(url);calls.push(dest);
    if(dest.startsWith('http://127.0.0.1'))return aiResult({blocks:[]});
    assert.equal(dest,'https://openrouter.ai/api/v1/chat/completions');
    const req=JSON.parse(request.body);
    assert.equal(req.model,'test/free-text:free');
    assert.deepEqual(req.provider,{only:['fixture'],allow_fallbacks:false,require_parameters:true,data_collection:'deny',zdr:true,max_price:{prompt:0,completion:0,request:0,image:0}});
    return new Response('quota; confidential provider details',{status:429});
  });
  const AI={run:async model=>{calls.push(model);return {response:JSON.stringify({blocks:[validBlock]})};}};
  const env={...privateEnv,...routerEnv,...freeCF,AI};
  const noConsent=await transformBlockWithAI(env,{...prompt,allowHosted:false});
  assert.ok(noConsent.error);assert.deepEqual(calls,['http://127.0.0.1:11434/v1/chat/completions']);
  calls.length=0;
  const result=await transformBlockWithAI(env,prompt);
  assert.equal(result.provider,'cloudflare');assert.equal(result.isFallback,true);
  assert.deepEqual(calls,['http://127.0.0.1:11434/v1/chat/completions','https://openrouter.ai/api/v1/chat/completions','@cf/qwen/qwen3.8-27b']);
  assert.equal(result.newBlocks[0].text,validBlock.text);assert.equal(result.requiresTeacherReview,true);
});

test('quota stops same-provider attempts and never escalates to paid models; status config only',async t=>{
  const AI={run:t.mock.fn(async()=>{throw Error('3036 daily free allocation secret')})};
  const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error('network forbidden')});
  const result=await runAiPipeline({...freeCF,AI},'system','input',200,true,Boolean,{allowHosted:true});
  assert.equal(result.code,'free_quota');assert.doesNotMatch(result.error,/secret/);
  assert.equal(AI.run.mock.callCount(),1);assert.equal(fetch.mock.callCount(),0);
  const state=freeAiStatus({...freeCF,AI,...routerEnv,...privateEnv});
  assert.deepEqual(state.providers.map(p=>p.provider),['private','openrouter','cloudflare']);
  assert.equal(JSON.stringify(state).includes('synthetic-secret'),false);
});

test('Groq Chinese Qwen route requires verified Free and ZDR, Gemini legacy settings cannot activate non-ZDR routing',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async(url,request)=>{
    assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');
    const req=JSON.parse(request.body);assert.equal(req.model,'qwen/qwen3.8-27b');assert.equal(req.reasoning_format,'hidden');
    return aiResult({value:42});
  });
  const groq={GROQ_API_KEY:'synthetic',AI_ENABLE_GROQ_FREE:'true',AI_GROQ_HARD_FREE_CONFIRMED:'true',GROQ_FREE_MODEL:'qwen/qwen3.8-27b'};
  assert.equal((await runAiPipeline(groq,'system','input',100,true,Boolean,{allowHosted:true})).data,null);
  const local=await runAiPipeline({...groq,AI_GROQ_ZDR_CONFIRMED:'true'},'system','input',100,true,Boolean,{allowHosted:true});
  assert.equal(local.provider,'groq');assert.equal(local.model,'qwen/qwen3.8-27b');
  const gemini={GEMINI_API_KEY:'synthetic',AI_ENABLE_GEMINI_FREE:'true',AI_GEMINI_HARD_FREE_CONFIRMED:'true',AI_GEMINI_PUBLIC_CONTENT_ONLY:'true',GEMINI_FREE_MODEL:'gemini-3.1-flash-lite'};
  assert.equal((await runAiPipeline(gemini,'system','input',100,true,Boolean,{allowHosted:true,allowPublicHosted:true})).data,null);
  assert.equal(fetch.mock.callCount(),1);
});

test('student review stays local or requires existing two explicit review permissions, never public-only Gemini',async t=>{
  const calls=t.mock.fn(async()=>({response:'{"rubricScore":42}'}));
  const env={...freeCF,AI:{run:calls},ALLOW_HOSTED_STUDENT_REVIEW:'true'};
  const answer={prompt:'Question',studentText:'Synthetic'};
  assert.equal((await evaluateOpenInputWithAI(env,answer)).rubricScore,null);
  assert.equal(calls.mock.callCount(),0);
  assert.equal((await evaluateOpenInputWithAI(env,{...answer,allowHostedReview:true})).rubricScore,null);
  assert.ok(calls.mock.callCount()>0);
});

test('audio is off without hard-free configuration or consent; saved draft is not fake audio',async t=>{
  const AI={run:t.mock.fn(async()=>{throw Error('3036 daily free allocation')})};
  const DB={};
  for(const [env,allowHosted] of [[{AI,DB},true],[{...freeCF,AI,DB},false]]) {
    const result=await generateAudioWithAI(env,{text:'Synthetic',allowHosted});
    assert.ok(result.error);assert.equal(result.audioUrl,undefined);
  }
  assert.equal(AI.run.mock.callCount(),0);
  const result=await generateAudioWithAI({...freeCF,AI,DB},{text:'Synthetic',allowHosted:true});
  assert.ok(result.error);assert.equal(AI.run.mock.callCount(),1);
});

test('explicit block operations validate all native outputs, no guessing, wrong type, duplicate options or media',async t=>{
  let blocks;
  t.mock.method(globalThis,'fetch',async()=>aiResult({blocks}));
  for(const [target,block] of [
    ['heading',{type:'heading',text:'Travel'}],['text',validBlock],
    ['teacher_notes',{type:'teacher_notes',aim:'Practice asking for directions',speech:'Model the phrase, then let learner repeat.'}],
    ['grammar_card',{type:'grammar_card',title:'Present simple',formula:'Subject + verb',explanation:'Use it for routines.',examples:['I walk daily.']}],
    ['multiple_choice',{type:'multiple_choice',question:'Which is a vehicle?',options:['car','apple'],correct:0}],
    ['gap_fill',{type:'gap_fill',text:'I [walk] daily.'}],
    ['gap_fill_bank',{type:'gap_fill_bank',text:'I [walk] daily.',distractors:['swim']}],
    ['inline_select',{type:'inline_select',text:'I [walk*|walks] daily.'}],
    ['matching',{type:'matching',pairs:[{left:'car',right:'vehicle'},{left:'apple',right:'fruit'}]}],
    ['open_input',{type:'open_input',prompt:'Where do you travel?'}],
    ['sentence_reorder',{type:'sentence_reorder',sentences:['I walk daily.']}],
    ['flashcards',{type:'flashcards',cards:[{front:'train',back:'поезд'}]}],
    ['categorization',{type:'categorization',categories:['Transport','Food'],items:[{text:'car',categoryIndex:0},{text:'apple',categoryIndex:1}]}],
    ['spinning_wheel',{type:'spinning_wheel',items:['Where do you live?','What do you read?']}],
    ['table',{type:'table',columns:['Word','Meaning'],rows:[['train','поезд']]}]
  ]) {
    blocks=[block];const out=await transformBlockWithAI(privateEnv,{...prompt,targetType:target});
    assert.ok(out.success,target+': '+out.error);assert.equal(out.newBlocks.length,1);prepareBlock(out.newBlocks[0]);
    assert.ok(out.requiresTeacherReview);
  }
  for(const [target,invalid] of [
    ['multiple_choice',{type:'multiple_choice',question:'Pick one',options:['same','same'],correct:0}],
    ['multiple_choice',{type:'multiple_choice',question:'Pick one',options:['a','b']}],
    ['inline_select',{type:'inline_select',text:'I [go|stay].'}],
    ['matching',{type:'matching',pairs:[{left:'a',right:'b'},{left:'c',right:'b'}]}],
    ['text',{type:'image',url:'https://example.test/'}]
  ]) {
    blocks=[invalid];const out=await transformBlockWithAI(privateEnv,{...prompt,targetType:target});
    assert.ok(out.error,target);assert.equal(out.newBlocks,undefined);
  }
  blocks=[validBlock,validBlock];
  assert.ok((await transformBlockWithAI(privateEnv,prompt)).error);
  assert.ok((await transformBlockWithAI(privateEnv,{...prompt,targetType:'image'})).error);
});

test('editing enforces source type, identity and actual length direction; manual key stays manual',async t=>{
  let blocks=[{type:'text',text:'Short.'}];
  t.mock.method(globalThis,'fetch',async()=>aiResult({blocks}));
  const sourceBlock={id:'stable',type:'text',text:'This is a longer example sentence.'};
  const shorten=await transformBlockWithAI(privateEnv,{operation:'shorten',targetType:'text',sourceBlock,instruction:''});
  assert.equal(shorten.newBlocks[0].id,'stable');assert.equal(shorten.newBlocks[0].text,'Short.');
  assert.ok((await transformBlockWithAI(privateEnv,{operation:'expand',targetType:'text',sourceBlock})).error);
  blocks=[{type:'multiple_choice',question:'Pick one',options:['a','b'],correct:0}];
  const manual=await transformBlockWithAI(privateEnv,{operation:'revise',targetType:'multiple_choice',sourceBlock:{type:'multiple_choice',id:'q',question:'Pick one',options:['a','b'],correct:null},instruction:'Clarify wording'});
  assert.equal(manual.newBlocks[0].correct,null);assert.equal(needsReview(manual.newBlocks[0]),true);
});

const complete={
  paragraph_1:'Maya takes the train to town every morning. She buys a ticket at the station and waits on platform two.',
  paragraph_2:'Today the train is late. She checks the timetable and asks a member of staff for help. They explain the delay.',
  paragraph_3:'Maya arrives safely. She learns useful phrases for the next journey and writes them in her notebook.',
  warmupQuestions:['Do you travel by train?','Where do you buy tickets?','What do you do while waiting?'],
  targetWords:['train','station','ticket','platform','delay','journey'].map((front,i)=>({front,back:['поезд','станция','билет','платформа','задержка','поездка'][i],example:'A short example about '+front+'.'})),
  comprehensionQuestions:[
    {question:'Where does Maya wait?',options:['Platform two','A bus stop'],correct:0,explanation:'The first paragraph says platform two.'},
    {question:'What is late?',options:['The train','The ticket'],correct:0,explanation:'The train is late.'},
    {question:'Who helps Maya?',options:['A staff member','A police officer'],correct:0,explanation:'She asks staff.'}
  ],
  matchingPairs:[{left:'train',right:'rail vehicle'},{left:'station',right:'rail stop'},{left:'ticket',right:'travel pass'},{left:'delay',right:'late arrival'},{left:'journey',right:'trip'}],
  grammarFocus:{title:'Present simple',formula:'Subject + verb',explanation:'Describe regular habits.',examples:['Maya travels daily.']},
  inlineSelectLines:['She [takes*|take] the train.','I [wait*|waits] daily.','They [arrive*|arrives] at noon.'],
  gapFillLines:['I buy a [ticket].','She waits at the [station].','The train has a [delay].'],
  speakingWheelQuestions:['Where do you travel?','When do you leave?','Which ticket do you buy?','How do you ask for help?','What do you do when a train is late?'],
  productionPrompt:'Write three sentences about your next train journey.'
};
test('full lesson retries incomplete fake content, forwards actual context/format and returns four valid native stages',async t=>{
  const calls=[];
  const fetch=t.mock.method(globalThis,'fetch',async(url,req)=>{
    const body=JSON.parse(req.body);calls.push(body);
    if(calls.length===1)return aiResult({...complete,targetWords:[]});
    return aiResult(complete);
  });
  const out=await generateFullLessonWithAI({...privateEnv,...routerEnv},{topic:'Train travel',level:'A1',format:'homework',
    context:'Adult beginner commuters',text:'Synthetic source about a journey',allowHosted:true});
  assert.ok(out.success,out.error);assert.equal(out.model,'test/free-text:free');
  const user=JSON.parse(calls[0].messages[1].content);assert.equal(user.context,'Adult beginner commuters');assert.equal(user.format,'homework');assert.match(user.sourceText,/Synthetic source/);
  const lesson=prepareLesson(JSON.parse(out.jsonText));assert.equal(lesson.pages.length,4);
  const blocks=lesson.pages.flatMap(p=>p.blocks);assert.ok(blocks.some(b=>b.type==='flashcards'));assert.ok(blocks.some(b=>b.type==='matching'));assert.ok(blocks.filter(b=>b.type==='multiple_choice').every(b=>b.correct!==null));
  assert.equal(fetch.mock.callCount(),2);assert.equal(out.requiresTeacherReview,true);
});

test('scan conversion does not invent answer placeholders or remote images',async t=>{
  t.mock.method(globalThis,'fetch',async()=>aiResult({pages:[{blocks:[{type:'matching',pairs:[]},{type:'image',prompt:'some picture'}]}]}));
  const result=await scanDocumentAndBuildLesson(privateEnv,{text:'Synthetic worksheet'});
  assert.ok(result.error);assert.equal(result.jsonText,undefined);
});
