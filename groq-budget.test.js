import test from 'node:test';
import assert from 'node:assert/strict';
import { runAiPipeline, transformBlockWithAI, generateFullLessonWithAI, generatePodcastScript, scanDocumentAndBuildLesson } from './src/api/ai.js';
import { freeAiStatus } from './src/api/freeInference.js';
import { fullA1ProviderFixture } from './test-fixtures/lego-generation-fixtures.js';
import worker from './src/worker.js';
import { signJWT } from './src/api/auth.js';

// Synthetic requests only. No live provider, educator, student or secret.
const groq={GROQ_API_KEY:'synthetic-secret',AI_ENABLE_GROQ_FREE:'true',AI_GROQ_HARD_FREE_CONFIRMED:'true',AI_GROQ_ZDR_CONFIRMED:'true',GROQ_FREE_MODEL:'qwen/qwen3.8-27b'};
const or={AI_ENABLE_OPENROUTER_FREE:'true',OPENROUTER_API_KEY:'synthetic',OPENROUTER_FREE_TEXT_MODEL:'example/text:free',OPENROUTER_FREE_TEXT_PROVIDER:'fixture'};
const cf={AI_ENABLE_CLOUDFLARE_FREE_FALLBACK:'true',AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'true'};
const request={operation:'generate',targetType:'multiple_choice',instruction:'Create one A1 comprehension question.',sourceText:'The train arrives at noon.',level:'A1',allowHosted:true};
const block={type:'multiple_choice',question:'When does the train arrive?',options:['Noon','Midnight'],correct:0};
const answer=(data,finish_reason='stop')=>Response.json({choices:[{message:{content:JSON.stringify(data)},finish_reason}]});

test('short explicit LEGO uses bounded Qwen instruct lane with complete, unchanged source and teacher review',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async(url,req)=>{
    assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');
    const body=JSON.parse(req.body);
    assert.equal(body.model,groq.GROQ_FREE_MODEL);assert.equal(body.max_completion_tokens,850);assert.equal(body.max_tokens,undefined);
    assert.equal(body.reasoning_effort,'none');assert.equal(body.reasoning_format,'hidden');
    assert.deepEqual(body.response_format,{type:'json_object'});
    assert.match(body.messages[0].content,/never omit items/);
    assert.equal(JSON.parse(body.messages[1].content).sourceText,request.sourceText);
    assert.equal(JSON.parse(body.messages[1].content).teacherInstruction,request.instruction);
    return answer({blocks:[block]});
  });
  const result=await transformBlockWithAI(groq,request);
  assert.equal(fetch.mock.callCount(),1);assert.equal(result.success,true);assert.equal(result.provider,'groq');
  assert.equal(result.requiresTeacherReview,true);assert.equal(result.newBlocks[0].correct,0);
  assert.equal(freeAiStatus(groq).providers[0].maxCompletionTokens,850);
});

test('long source, large requested outputs (EN/RU), unsafe partial edits, scans, whole lessons, podcast and legacy requests skip compact Groq',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error('Network forbidden');});
  for(const payload of [
    {...request,sourceText:'English sentence '.repeat(350)},
    {...request,targetType:'text',instruction:'Write an 800-word reading.'},
    {...request,targetType:'text',instruction:'Write eight hundred words.'},
    {...request,targetType:'flashcards',instruction:'Generate 35 flashcards with examples.'},
    {...request,targetType:'flashcards',instruction:'Создай 24 карточки с примерами.'},
    {...request,targetType:'matching',instruction:'Create thirty pairs.'},
    {...request,operation:'expand',sourceBlock:{type:'text',text:'Original detail '.repeat(200)},targetType:'text',instruction:'Expand without losing facts.'},
    {...request,operation:'revise',sourceBlock:{type:'matching',pairs:[{left:'one',right:'один'},{left:'two',right:'два'}]},targetType:'matching',instruction:'Add an example.'},
    {actions:['multiple_choice'],sourceText:'The train arrives at noon.',allowHosted:true},
  ]){
    const r=await transformBlockWithAI(groq,payload);
    assert.equal(r.code,'provider_unavailable');assert.match(r.error,/лимит Groq/);assert.equal(r.newBlocks,undefined);
  }
  for(const r of [await generateFullLessonWithAI(groq,{topic:'Trains',level:'A1',allowHosted:true}),
    await scanDocumentAndBuildLesson(groq,{text:'The train arrives at noon.',allowHosted:true}),
    await generatePodcastScript(groq,{topic:'Trains',allowHosted:true})])assert.equal(r.code,'provider_unavailable');
  assert.equal(fetch.mock.callCount(),0);
});

test('larger work maintains original free-provider budgets and never silently falls back to paid service',async t=>{
  const calls=[];
  const fetch=t.mock.method(globalThis,'fetch',async(url,req)=>{
    calls.push(url);assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
    const body=JSON.parse(req.body);assert.equal(body.max_tokens,3600);assert.equal(body.model,'example/text:free');
    assert.deepEqual(body.provider,{only:['fixture'],allow_fallbacks:false,require_parameters:true,data_collection:'deny',zdr:true,max_price:{prompt:0,completion:0,request:0,image:0}});
    return new Response('no free endpoint',{status:503});
  });
  const AI={run:async(model,input)=>{calls.push(model);assert.equal(input.max_tokens,3500);return {response:JSON.stringify(fullA1ProviderFixture())};}};
  const r=await generateFullLessonWithAI({...groq,...or,...cf,AI},{topic:'Change a meeting',level:'A1',allowHosted:true});
  assert.equal(r.success,true);assert.equal(r.provider,'cloudflare');assert.equal(JSON.parse(r.jsonText).pages.length,4);
  assert.deepEqual(calls,['https://openrouter.ai/api/v1/chat/completions','@cf/qwen/qwen3.8-27b']);assert.equal(fetch.mock.callCount(),1);
});

test('429 uses bounded retry indicator, no repeated same-provider request; explicit free CF may still succeed',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>new Response('private provider details',{status:429,headers:{'Retry-After':'42'}}));
  const r=await transformBlockWithAI(groq,request);
  assert.equal(r.code,'free_quota');assert.equal(r.retryAfterSeconds,42);assert.match(r.error,/42 сек/);assert.doesNotMatch(r.error,/private provider details/);
  assert.equal(fetch.mock.callCount(),1);
  const AI={run:t.mock.fn(async()=>({response:JSON.stringify({blocks:[block]})}))};
  const fallback=await transformBlockWithAI({...groq,...cf,AI},request);
  assert.equal(fallback.provider,'cloudflare');assert.equal(AI.run.mock.callCount(),1);assert.equal(fetch.mock.callCount(),2);
});

test('malformed, finish-length, cannot-fit and invalid key are never returned as successful compact proposals',async t=>{
  let response;
  const fetch=t.mock.method(globalThis,'fetch',async()=>response);
  for(const value of [answer({blocks:[block]},'length'),answer({cannot_fit:true}),answer({blocks:[{...block,correct:null}]}),answer({blocks:[{...block,options:['same','same']}]}),answer({blocks:[block,block]}),answer({blocks:[{type:'text',text:'wrong type'}]})]){
    response=value;const r=await transformBlockWithAI(groq,request);assert.equal(r.code,'provider_unavailable');assert.equal(r.newBlocks,undefined);
  }
  assert.equal(fetch.mock.callCount(),6);
});

test('output ceiling configuration is server-only and requires distinct limit confirmation to exceed 850',async t=>{
  const budgets=[];
  const fetch=t.mock.method(globalThis,'fetch',async(url,req)=>{budgets.push(JSON.parse(req.body).max_completion_tokens);return answer({blocks:[block]});});
  const unconfirmed=await transformBlockWithAI({...groq,GROQ_FREE_MAX_COMPLETION_TOKENS:'3000'},request);
  assert.equal(unconfirmed.success,true);assert.equal(budgets.at(-1),850);
  const confirmed=await transformBlockWithAI({...groq,GROQ_FREE_MAX_COMPLETION_TOKENS:'3000',AI_GROQ_OUTPUT_LIMIT_CONFIRMED:'true'},request);
  assert.equal(confirmed.success,true);assert.equal(budgets.at(-1),2400); // unchanged original route budget
  const smaller=await transformBlockWithAI({...groq,GROQ_FREE_MAX_COMPLETION_TOKENS:'750'},request);
  assert.equal(smaller.success,true);assert.equal(budgets.at(-1),750);
  for(const env of [{...groq,GROQ_FREE_MAX_COMPLETION_TOKENS:'not-a-limit'}, {...groq,GROQ_FREE_MAX_COMPLETION_TOKENS:'700'}, {...groq,GROQ_FREE_MODEL:'openai/gpt-oss-20b'}]) {
    assert.equal((await transformBlockWithAI(env,request)).code,'provider_unavailable');
  }
  assert.equal((await transformBlockWithAI(groq,{...request,allowHosted:false,GROQ_FREE_MAX_COMPLETION_TOKENS:3000,groqCompact:true})).code,'hosted_consent_required');
  assert.equal(fetch.mock.callCount(),3);
  // Ordinary small lookups retain their original lower output budget.
  const r=await runAiPipeline(groq,'system','input',220,true,Boolean,{allowHosted:true});
  assert.equal(r.provider,'groq');assert.equal(budgets.at(-1),220);
});

test('real Worker teacher endpoint carries provider quota metadata, rejects unconsented requests without calling provider',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>new Response('do not expose',{status:429,headers:{'retry-after':'38'}}));
  const env={...groq,JWT_SECRET:'synthetic-groq-budget-entry-test'};
  const token=await signJWT({role:'teacher',id:'synthetic-groq-teacher',name:'Synthetic teacher'},env.JWT_SECRET);
  const call=body=>worker.fetch(new Request('https://synthetic.invalid/api/ai/transform-block',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)}),env);
  const unconsented=await call({...request,allowHosted:false});assert.equal(unconsented.status,503);assert.equal(fetch.mock.callCount(),0);
  const limited=await call(request);assert.equal(limited.status,429);const data=await limited.json();assert.equal(data.retryAfterSeconds,38);assert.equal(data.code,'free_quota');assert.doesNotMatch(data.error,/do not expose/);assert.equal(fetch.mock.callCount(),1);
});

test('new long C1 starter remains usable as exact LEGO source; title words are not quantities, source duplication is removed only when exact',async t=>{
  const source='The train arrives at noon. '+Array.from({length:34},(_,i)=>`In scene ${i+1}, the adult learner compares different possible interpretations.`).join(' ');
  assert.ok(new TextEncoder().encode(source).length>2200&&new TextEncoder().encode(source).length<3600);
  const calls=[];const f=t.mock.method(globalThis,'fetch',async(url,r)=>{assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');const b=JSON.parse(r.body);assert.equal(b.max_completion_tokens,850);calls.push(JSON.parse(b.messages[1].content));return answer({blocks:[block]});});
  const p={...request,operation:'append',sourceBlock:{type:'text',text:source},sourceText:source,instruction:'Twenty One Pilots — Breach: ask one question from the supplied source.',level:'C1'};
  const first=await transformBlockWithAI(groq,p);assert.equal(first.success,true,first.error);assert.equal(calls[0].sourceBlock.text,source);assert.equal(calls[0].sourceText,'','the complete source is present once, not clipped');
  const additional='Use the learner’s interests as context.';const second=await transformBlockWithAI(groq,{...p,sourceText:additional});assert.equal(second.success,true,second.error);assert.equal(calls[1].sourceText,additional);assert.equal(calls[1].sourceBlock.text,source);
  const standalone=await transformBlockWithAI(groq,{...request,sourceText:source,instruction:'Twenty One Pilots and Breach: one comprehension question.',level:'C1'});assert.equal(standalone.success,true,standalone.error);assert.equal(calls[2].sourceText,source);assert.equal(f.mock.callCount(),3);
});

test('standalone C1 350-word request can use the real 850-token lane; larger classes of work and raw oversized source fail without truncation',async t=>{
  const raw={type:'text',text:Array.from({length:350},(_,i)=>'word'+i).join(' ')};
  const f=t.mock.method(globalThis,'fetch',async(_url,r)=>{const b=JSON.parse(r.body);assert.equal(b.max_completion_tokens,850);return answer({blocks:[raw]});});
  for(const instruction of ['Write a 350-word reading about music.','Write three hundred words about music.','Twenty One Pilots Breach — create a C1 text.']){
    const r=await transformBlockWithAI(groq,{...request,targetType:'text',instruction,sourceText:'',level:'C1'});assert.equal(r.success,true,r.error);assert.equal(r.newBlocks[0].text,raw.text);
  }
  for(const instruction of ['Write 800 words.','Write eight hundred words.','Write a full lesson.']){
    const r=await transformBlockWithAI(groq,{...request,targetType:'text',instruction,sourceText:'',level:'C1'});assert.equal(r.code,'provider_unavailable');assert.match(r.error,/лимит Groq/);
  }
  const oversized=await transformBlockWithAI(groq,{...request,sourceText:'x'.repeat(12001)});assert.equal(oversized.code,'invalid_input');assert.equal(f.mock.callCount(),3);
});

test('provider diagnostic for LEGO failure is actionable without exposing upstream text or secret',async t=>{
  const f=t.mock.method(globalThis,'fetch',async()=>new Response('private provider details',{status:401}));const r=await transformBlockWithAI(groq,request);
  assert.equal(r.code,'provider_unavailable');assert.deepEqual(r.diagnostic,{provider:'groq',kind:'access_rejected',httpStatus:401});assert.match(r.error,/HTTP 401/);assert.doesNotMatch(r.error,/private provider details/);assert.equal(f.mock.callCount(),1);
});
