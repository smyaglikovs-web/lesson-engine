import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './src/worker.js';
import {signJWT} from './src/api/auth.js';
import {generateCompactScaffold} from './src/api/compactScaffold.js';
import {generateFullLessonWithAI} from './src/api/ai.js';
import {buildPdfStarter} from './src/api/pdfStarter.js';
import {freeAiStatus} from './src/api/freeInference.js';
import {prepareLesson} from './src/lessonInput.js';
import {needsReview} from './src/gradingMode.js';
import {fullA1ProviderFixture} from './test-fixtures/lego-generation-fixtures.js';

const env={JWT_SECRET:'synthetic-v6-reliability-secret',GROQ_API_KEY:'synthetic-no-live-key',GROQ_FREE_MODEL:'qwen/qwen3.8-27b',AI_ENABLE_GROQ_FREE:'true',AI_GROQ_HARD_FREE_CONFIRMED:'true',AI_GROQ_ZDR_CONFIRMED:'true',GROQ_FREE_MAX_COMPLETION_TOKENS:'850',AI_ENABLE_CLOUDFLARE_FREE_FALLBACK:'true',AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'true'};
const input={mode:'scaffold',topic:'Change a meeting',level:'A1',context:'Synthetic adult practice; read a short email',text:'',format:'live',durationMinutes:45,allowHosted:true};
const actual={h:['Reading: A New Time','Comprehension Check','Next Practice'],r:"Hi Anna,\n\nI am sorry. I cannot come to the meeting at 2:00 PM. I have a doctor's visit.\n\nCan we change the time? I can come at 4:00 PM. Is that okay for you?\n\nPlease let me know.\n\nThanks,\nBen",q:['What time can Ben come to the meeting?',['2:00 PM','4:00 PM','1:00 PM'],1,'I can come at 4:00 PM.']};
const response=(value,finish_reason='stop')=>Response.json({choices:[{finish_reason,message:{content:JSON.stringify(value)}}]});
async function request(e,body,role='teacher',actor='synthetic-reliability-owner',path='/api/ai/generate'){
  const token=role?await signJWT({role,id:actor,name:'Synthetic user'},e.JWT_SECRET):null;
  const r=await worker.fetch(new Request('https://synthetic.invalid'+path,{method:body===undefined?'GET':'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),e);return {status:r.status,data:await r.json()};
}
const cfFixture=(x)=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(x)}}]});

test('compact primary matches verified Playground request settings; safe HTTP status and category, no CF without explicit consent',async t=>{
  let status=400;
  const fetch=t.mock.method(globalThis,'fetch',async(url,r)=>{
    assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');const b=JSON.parse(r.body);
    assert.equal(b.max_completion_tokens,850);assert.equal(b.reasoning_effort,undefined);assert.equal(b.reasoning_format,undefined);assert.deepEqual(b.response_format,{type:'json_object'});
    return new Response('Do not expose private provider body',{status});
  });
  const cf=t.mock.fn(async()=>{throw Error('must not fallback');});const e={...env,AI:{run:cf}};
  for(const [code,kind] of [[400,'request_rejected'],[401,'access_rejected'],[503,'upstream']]){status=code;const r=await request(e,input,'teacher','diagnostic-owner');assert.equal(r.status,503);assert.equal(r.data.code,'provider_unavailable');assert.deepEqual(r.data.diagnostic,{provider:'groq',kind,httpStatus:code});assert.match(r.data.error,new RegExp('HTTP '+code));assert.doesNotMatch(r.data.error,/private provider body/);}
  assert.equal(fetch.mock.callCount(),3);assert.equal(cf.mock.callCount(),0);
});

test('explicit topic-only CF fallback is one fail-fast bounded Gemma call, same strict native validation and truthful provider',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>new Response('synthetic Groq failure',{status:400}));
  const cf=t.mock.fn(async(model,params,options)=>{assert.equal(model,'@cf/google/gemma-4-26b-a4b-it');assert.equal(params.max_completion_tokens,850);assert.deepEqual(params.chat_template_kwargs,{enable_thinking:false});assert.deepEqual(params.response_format,{type:'json_object'});assert.equal(params.store,false);assert.deepEqual(options,{rejectIfBusy:true});return cfFixture(actual);});
  const e={...env,AI:{run:cf}};const r=await request(e,{...input,allowCloudflareFallback:true},'teacher','fallback-owner');
  assert.equal(r.status,200,r.data.error);assert.equal(r.data.provider,'cloudflare');assert.equal(r.data.isFallback,true);assert.match(r.data.note,/резерв Cloudflare/);
  const draft=prepareLesson(JSON.parse(r.data.jsonText)),read=draft.pages[0].blocks.find(b=>b.type==='text');assert.equal(read.text,actual.r);assert.equal(r.data.audioDraft.block.transcript,read.text);
  assert.equal(fetch.mock.callCount(),1);assert.equal(cf.mock.callCount(),1);assert.ok(freeAiStatus(e).providers.some(p=>p.provider==='cloudflare'&&p.scaffoldFallback&&p.fullLesson));assert.ok(freeAiStatus(e).providers.some(p=>p.provider==='groq'&&!p.fullLesson));
});

test('source, private mode, withheld consent or unverified billing never cross to fallback; quota/busy no repeated calls',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>new Response('synthetic',{status:503}));let failure=3040;
  const cf=t.mock.fn(async()=>({success:false,errors:[{code:failure,message:'private error'}]}));const e={...env,AI:{run:cf}};
  for(const [provider,payload] of [[e,{...input,text:'The teacher supplied exact source.',allowCloudflareFallback:true}],[{...e,AI_PROVIDER_MODE:'private'},{...input,allowCloudflareFallback:true}],[e,{...input,allowHosted:false,allowCloudflareFallback:true}],[{...e,AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'false'},{...input,allowCloudflareFallback:true}]])assert.ok((await generateCompactScaffold(provider,payload)).error);
  assert.equal(cf.mock.callCount(),0);assert.equal(fetch.mock.callCount(),2);
  for(const [code,kind] of [[3040,'busy'],[3036,'daily_quota']]){failure=code;const r=await generateCompactScaffold(e,{...input,allowCloudflareFallback:true});assert.equal(r.code,'free_quota');assert.equal(r.diagnostic.kind,kind);assert.doesNotMatch(r.error,/private error/);}
  assert.equal(cf.mock.callCount(),2);assert.equal(fetch.mock.callCount(),4);
});

test('explicit ordinary full lesson fallback never inflates Groq, allows one CF call, labels actual CF failure',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error('no Groq or OR for 3600 tokens');});let result=fullA1ProviderFixture();
  const cf=t.mock.fn(async(model,params,options)=>{assert.equal(model,'@cf/google/gemma-4-26b-a4b-it');assert.equal(params.max_completion_tokens,3500);assert.deepEqual(options,{rejectIfBusy:true});return cfFixture(result);});
  const e={...env,AI:{run:cf}},p={...input,mode:'full'};
  const good=await generateFullLessonWithAI(e,{...p,allowCloudflareFallback:true});assert.equal(good.success,true);assert.equal(good.provider,'cloudflare');assert.equal(JSON.parse(good.jsonText).pages.length,4);
  const no=await generateFullLessonWithAI(e,{...p,allowCloudflareFallback:false});assert.ok(no.error);
  const source=await generateFullLessonWithAI(e,{...p,text:'Private source',allowCloudflareFallback:true});assert.ok(source.error);
  result={paragraph_1:'Too small'};const failed=await generateFullLessonWithAI(e,{...p,allowCloudflareFallback:true});assert.match(failed.error,/Cloudflare был вызван/);
  assert.equal(cf.mock.callCount(),2);assert.equal(fetch.mock.callCount(),0);
});

const pdfSource='  --- PAGE 1 ---\r\n1. Complete: I [___] a book.\nA. read  B. reads\nTom sent a message. The meeting is at ten.  ';
const pdfInput={mode:'pdf_starter',topic:'Synthetic worksheet',level:'A1',text:pdfSource,images:[],allowHosted:true};
const suggestion={heading:'Practice the source',prompt:'Read the source and explain how you chose an answer.',quote:'Tom sent a message.'};
const jpeg='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q=='; // synthetic raster magic, never fetched

test('PDF text starter exact source, one ungraded suggestion, no answer keys, one default-profile bounded Groq call',async t=>{
  const cf=t.mock.fn(async()=>{throw Error('no alternate PDF provider');});
  const fetch=t.mock.method(globalThis,'fetch',async(url,r)=>{assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');const b=JSON.parse(r.body);assert.equal(b.max_completion_tokens,850);assert.equal(b.reasoning_effort,undefined);assert.equal(JSON.parse(b.messages[1].content).sourceText,pdfSource);assert.match(b.messages[0].content,/Never output answers/);return response(suggestion);});
  const r=await request({...env,AI:{run:cf}},pdfInput,'teacher','pdf-teacher','/api/ai/scan-doc');assert.equal(r.status,200,r.data.error);assert.equal(r.data.mode,'pdf_starter');assert.equal(r.data.requiresTeacherReview,true);
  const lesson=prepareLesson(JSON.parse(r.data.jsonText)),blocks=lesson.pages.flatMap(p=>p.blocks);assert.equal(blocks.find(b=>b.type==='text').text,pdfSource);assert.equal(blocks.filter(b=>b.type==='open_input').length,1);assert.ok(!blocks.some(b=>['multiple_choice','gap_fill','inline_select','matching'].includes(b.type)));assert.equal(fetch.mock.callCount(),1);assert.equal(cf.mock.callCount(),0);
});

test('PDF limits and unverified vision fail before outbound inference; manual source-only preserves exact text and scan raster without AI',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error('no inference');});const cf=t.mock.fn(async()=>{throw Error('no cloud');});const e={...env,AI:{run:cf}};
  for(const [p,code] of [[{...pdfInput,text:'я'.repeat(1251)},'invalid_input'],[{...pdfInput,images:[jpeg]},'vision_unavailable'],[{...pdfInput,allowHosted:false},'hosted_consent_required']])assert.equal((await buildPdfStarter(e,p)).code,code);
  const manual=await request({...e,AI_PROVIDER_MODE:'disabled'}, {...pdfInput,mode:'pdf_source_only',images:[jpeg],allowHosted:false},'teacher','manual-pdf-teacher','/api/ai/scan-doc');
  assert.equal(manual.status,200,manual.data.error);assert.equal(manual.data.noProviderCall,true);const lesson=prepareLesson(JSON.parse(manual.data.jsonText));const blocks=lesson.pages.flatMap(p=>p.blocks);assert.equal(blocks.find(b=>b.type==='text').text,pdfSource);assert.equal(blocks.find(b=>b.type==='image').url,jpeg);assert.ok(!blocks.some(b=>['multiple_choice','gap_fill','inline_select','open_input'].includes(b.type)));
  assert.equal((await buildPdfStarter(e,{...pdfInput,mode:'pdf_source_only',images:['https://example.test/scan.png']})).code,'invalid_input');
  assert.equal((await buildPdfStarter(e,{...pdfInput,mode:'pdf_source_only',images:['data:image/png;base64,AAAA']})).code,'invalid_input');
  assert.equal(fetch.mock.callCount(),0);assert.equal(cf.mock.callCount(),0);
  assert.equal((await request(e,pdfInput,'student','student','/api/ai/scan-doc')).status,403);
});

test('PDF suggestion with invented key, rewritten source or fabricated evidence fails closed',async t=>{
  let value;const fetch=t.mock.method(globalThis,'fetch',async()=>response(value));
  for(const raw of [{...suggestion,correct:1},{...suggestion,source:'invented replacement'},{...suggestion,quote:'This fact is absent'},{cannot_fit:true}]){value=raw;const r=await buildPdfStarter(env,pdfInput);assert.equal(r.code,'invalid_pdf_starter');assert.equal(r.jsonText,undefined);}
  assert.equal(fetch.mock.callCount(),4);
});

test('Gemma JSON mode accepts documented completion and binding envelopes only; strict draft keys and evidence remain required',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>new Response('synthetic Groq failure',{status:400}));
  let value;
  const cf=t.mock.fn(async(model,p,options)=>{
    assert.equal(model,'@cf/google/gemma-4-26b-a4b-it');assert.deepEqual(p.response_format,{type:'json_object'});
    assert.equal(p.max_completion_tokens,850);assert.equal(p.store,false);assert.equal(p.stream,false);
    assert.deepEqual(options,{rejectIfBusy:true});return value;
  });
  const e={...env,AI:{run:cf}}, payload={...input,allowCloudflareFallback:true};
  for(const envelope of [cfFixture(actual),{success:true,result:cfFixture(actual)},{response:actual},{response:JSON.stringify(actual)}]){
    value=envelope;const r=await generateCompactScaffold(e,payload);assert.equal(r.success,true,r.error);assert.equal(r.provider,'cloudflare');
    const draft=prepareLesson(JSON.parse(r.jsonText));assert.equal(draft.pages[0].blocks.find(b=>b.type==='text').text,actual.r);
  }
  for(const envelope of [actual,{unexpected:actual},{response:{choices:cfFixture(actual).choices}},{choices:[{finish_reason:'length',message:{content:JSON.stringify(actual)}}]},{choices:[{finish_reason:'tool_calls',message:{content:JSON.stringify(actual)}}]},{response:{...actual,q:[...actual.q.slice(0,3),'This is not in the text.']}},{response:{...actual,unrequested:true}}]){
    value=envelope;const r=await generateCompactScaffold(e,payload);assert.equal(r.success,undefined);assert.equal(r.jsonText,undefined);assert.equal(r.diagnostic.kind,'invalid_response');
  }
  assert.equal(fetch.mock.callCount(),11);assert.equal(cf.mock.callCount(),11);
});
