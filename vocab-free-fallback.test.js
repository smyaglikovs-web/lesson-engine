import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker from './src/worker.js';
import {signJWT} from './src/api/auth.js';
import {ensureTables} from './src/db/schema.js';
import {saveLesson} from './src/api/lessons.js';

// Real Worker/router + synthetic SQLite; no provider network traffic.
const db=new DatabaseSync(':memory:');
const DB={prepare(sql){const stmt=db.prepare(sql);let params=[];return{bind(...values){params=values;return this;},run(){return stmt.run(...params);},first(){return stmt.get(...params);},all(){return {results:stmt.all(...params)};}};},batch(statements){db.exec('BEGIN');try{const result=statements.map(s=>s.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
let serial=0;
const env={DB,JWT_SECRET:'synthetic-vocab-free-secret',AI_PROVIDER_MODE:'free',AI_ENABLE_GROQ_FREE:'true',AI_GROQ_HARD_FREE_CONFIRMED:'true',AI_GROQ_ZDR_CONFIRMED:'true',GROQ_FREE_MODEL:'qwen/qwen3.8-27b',GROQ_API_KEY:'synthetic-groq-only',
 AI_ENABLE_OPENROUTER_FREE:'false',OPENROUTER_API_KEY:'synthetic-router-only',OPENROUTER_FREE_TEXT_MODEL:'vendor/model:free',OPENROUTER_FREE_TEXT_PROVIDER:'synthetic-provider',AI_ENABLE_CLOUDFLARE_FREE_FALLBACK:'true',AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'true',AI:{run(){throw Error('Cloudflare unexpected');}}};
const routerEnv={...env,AI_ENABLE_OPENROUTER_FREE:'true',AI_OPENROUTER_HARD_FREE_CONFIRMED:'true',AI_OPENROUTER_ZDR_CONFIRMED:'true'};
const generate='/api/ai/vocab-generate',suggest='/api/ai/vocab-suggest';
async function request(payload,{role='teacher',environment=env,url=generate,method='POST',auth}={}){
 const token=auth??(role?await signJWT({role,id:'synthetic_'+role+'_'+(++serial),name:'Synthetic user'},env.JWT_SECRET):null);
 const r=await worker.fetch(new Request('https://synthetic.invalid'+url,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(method==='GET'?{}:{body:JSON.stringify(payload)})}),environment);
 return{status:r.status,data:await r.json(),cache:r.headers.get('Cache-Control')};
}
const row=(word,translation,example)=>({word,translation,example});
const first=[row('deadline','крайний срок','The deadline is next week.'),row('negotiate','вести переговоры','We can negotiate the contract.')];
const second=[row('follow up','связаться повторно','I will follow up after the meeting.'),row('schedule','расписание','Please check the schedule.')];
const third=[row('agenda','повестка дня','The agenda includes three items.'),row('consensus','согласие','We hope to reach a consensus.')];
const base={topic:'work',level:'B2',count:2,avoidWords:[],allowHosted:true,allowedProviders:['groq','cloudflare'],skipProviders:[],attemptBudget:2};
const all={...base,allowedProviders:['cloudflare','openrouter','groq'],attemptBudget:3};
const upstream=(value,finish_reason='stop')=>Response.json({choices:[{finish_reason,message:{content:JSON.stringify(value)}}]});
const cfResponse=value=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]});
const quota=()=>new Response('private provider response MUST NOT LEAK',{status:429,headers:{'Retry-After':'69'}});
const endpoint=(extra={})=>({model_id:'vendor/model:free',tag:'synthetic-provider',pricing:{prompt:'0',completion:'0',request:'0',image:'0',internal_reasoning:'0'},supported_parameters:['response_format','max_tokens'],max_completion_tokens:850,...extra});
const metadata=(e=endpoint())=>Response.json({data:{id:'vendor/model:free',endpoints:[e]}});
const expectedRouterPath='https://openrouter.ai/api/v1/models/vendor/model%3Afree/endpoints';
function checkCloudflare(model,body,options){
 assert.equal(model,'@cf/google/gemma-4-26b-a4b-it');assert.equal(body.max_completion_tokens,850);assert.equal(body.stream,false);assert.equal(body.store,false);assert.deepEqual(body.response_format,{type:'json_object'});assert.deepEqual(body.chat_template_kwargs,{enable_thinking:false});assert.deepEqual(options,{rejectIfBusy:true});assert.equal(body.messages.length,2);
 const input=JSON.parse(body.messages[1].content);assert.equal(input.allowedProviders,undefined);assert.equal(input.skipProviders,undefined);assert.equal(input.attemptBudget,undefined);return input;
}
function checkGroq(url,r){assert.equal(String(url),'https://api.groq.com/openai/v1/chat/completions');assert.equal(r.redirect,'manual');const b=JSON.parse(r.body);assert.equal(b.model,'qwen/qwen3.8-27b');assert.equal(b.max_completion_tokens,850);assert.equal(b.reasoning_effort,undefined);assert.equal(b.reasoning_format,undefined);assert.equal(b.stream,false);return JSON.parse(b.messages[1].content);}

test('real account profile: Groq succeeds first, quota on second uses one explicit last-resort CF, later batches skip exhausted Groq; no data writes',async t=>{
 await ensureTables(env);await saveLesson(env,{id:'old-lesson',title:'Previous lesson'});
 db.prepare('INSERT INTO dictionary(id,student_id,word,translation,example) VALUES(?,?,?,?,?)').run('old-dict','old-device','legacy','прежний','private previous example');
 const beforeLessons=db.prepare('SELECT * FROM lessons').all(),beforeDictionary=db.prepare('SELECT * FROM dictionary').all();
 const trace=[];let cf=0,groq=0;
 const e={...env,AI:{async run(model,b,o){trace.push('cloudflare');const input=checkCloudflare(model,b,o);assert.equal(input.topic,'work');assert.doesNotMatch(JSON.stringify(b),/private previous example|old-device/);return cfResponse({words:++cf===1?second:third});}}};
 const f=t.mock.method(globalThis,'fetch',async(url,r)=>{trace.push('groq');const input=checkGroq(url,r);assert.equal(input.topic,'work');return ++groq===1?upstream({words:first}):quota();});
 const status=await request(null,{environment:e,url:'/api/ai/status',method:'GET'});assert.equal(status.status,200);assert.deepEqual(status.data.vocabProviders,['groq','cloudflare']);assert.deepEqual(trace,[]);
 const a=await request(base,{environment:e});assert.equal(a.status,200,a.data.error);assert.deepEqual(a.data.words,first);assert.equal(a.data.provider,'groq');assert.equal(a.data.providerAttempts,1);assert.deepEqual(a.data.attemptedProviders,['groq']);assert.deepEqual(a.data.exhaustedProviders,[]);assert.equal(a.data.isFallback,false);
 const b=await request({...base,avoidWords:first.map(w=>w.word)},{environment:e});assert.equal(b.status,200,b.data.error);assert.deepEqual(b.data.words,second);assert.equal(b.data.provider,'cloudflare');assert.equal(b.data.isFallback,true);assert.equal(b.data.providerAttempts,2);assert.deepEqual(b.data.attemptedProviders,['groq','cloudflare']);assert.deepEqual(b.data.exhaustedProviders,['groq']);assert.deepEqual(b.data.diagnostics,[{provider:'groq',kind:'quota'}]);assert.equal(b.data.retryAfterSeconds,undefined);
 const c=await request({...base,avoidWords:[...first,...second].map(w=>w.word),skipProviders:b.data.exhaustedProviders,attemptBudget:1},{environment:e});assert.equal(c.status,200,c.data.error);assert.deepEqual(c.data.words,third);assert.equal(c.data.providerAttempts,1);assert.deepEqual(c.data.attemptedProviders,['cloudflare']);assert.equal(f.mock.callCount(),2);assert.deepEqual(trace,['groq','groq','cloudflare','cloudflare']);
 assert.deepEqual(db.prepare('SELECT * FROM lessons').all(),beforeLessons);assert.deepEqual(db.prepare('SELECT * FROM dictionary').all(),beforeDictionary);
});

test('OpenRouter only when explicitly attested and fresh pinned endpoint price+JSON verified; fixed order, no hidden provider fallback or user data in preflight',async t=>{
 const trace=[];const e={...routerEnv,AI:{run(){trace.push('cloudflare');throw Error('CF must not run');}}};
 const f=t.mock.method(globalThis,'fetch',async(url,r)=>{
  const u=String(url);
  if(u.includes('api.groq.com')){trace.push('groq');checkGroq(url,r);return quota();}
  if(u===expectedRouterPath){trace.push('catalog');assert.equal(r.method,'GET');assert.equal(r.redirect,'manual');assert.equal(r.body,undefined);assert.equal(r.headers.Authorization,'Bearer synthetic-router-only');assert.doesNotMatch(u,/work/);return metadata();}
  assert.equal(u,'https://openrouter.ai/api/v1/chat/completions');trace.push('openrouter');assert.equal(r.redirect,'manual');const b=JSON.parse(r.body);assert.equal(b.model,'vendor/model:free');assert.equal(b.max_tokens,850);assert.equal(b.models,undefined);assert.equal(b.plugins,undefined);assert.equal(b.tools,undefined);assert.deepEqual(b.response_format,{type:'json_object'});assert.deepEqual(b.provider,{only:['synthetic-provider'],allow_fallbacks:false,require_parameters:true,data_collection:'deny',zdr:true,max_price:{prompt:0,completion:0,request:0,image:0}});assert.deepEqual(JSON.parse(b.messages[1].content),{topic:'work',level:'B2',count:2,avoidWords:[]});return upstream({words:first});
 });
 const status=await request(null,{environment:e,url:'/api/ai/status',method:'GET'});assert.deepEqual(status.data.vocabProviders,['groq','openrouter','cloudflare']);assert.equal(f.mock.callCount(),0);
 const r=await request(all,{environment:e});assert.equal(r.status,200,r.data.error);assert.equal(r.data.provider,'openrouter');assert.deepEqual(r.data.words,first);assert.equal(r.data.providerAttempts,2);assert.deepEqual(r.data.attemptedProviders,['groq','openrouter']);assert.deepEqual(r.data.exhaustedProviders,['groq']);assert.deepEqual(trace,['groq','catalog','openrouter']);
});

test('OpenRouter preflight fails closed for missing attestations, paid/unknown price, tiny positive price, mismatched model/tag, unsupported JSON, redirects or incompatible endpoint',async t=>{
 let catalogResponse=metadata();let cfCalls=0,routerPosts=0,catalogCalls=0;
 const e={...routerEnv,AI:{run(model,b,o){cfCalls++;checkCloudflare(model,b,o);return {response:{words:first}};}}};
 const f=t.mock.method(globalThis,'fetch',async(url,r)=>{const u=String(url);if(u.includes('api.groq.com'))return quota();if(u===expectedRouterPath){catalogCalls++;assert.equal(r.body,undefined);return catalogResponse;}routerPosts++;throw Error('unverified endpoint must never receive teaching content');});
 for(const config of [{AI_ENABLE_OPENROUTER_FREE:'false'},{AI_OPENROUTER_HARD_FREE_CONFIRMED:'false'},{AI_OPENROUTER_ZDR_CONFIRMED:'false'},{OPENROUTER_FREE_TEXT_MODEL:'vendor/paid'},{OPENROUTER_FREE_TEXT_MODEL:'openrouter/free'},{OPENROUTER_FREE_TEXT_PROVIDER:''}]){
  const r=await request(all,{environment:{...e,...config}});assert.equal(r.status,200,r.data.error);assert.equal(r.data.provider,'cloudflare');assert.deepEqual(r.data.attemptedProviders,['groq','cloudflare']);assert.deepEqual(r.data.exhaustedProviders,['groq','openrouter']);assert.equal(r.data.providerAttempts,2);assert.equal(catalogCalls,0);assert.equal(routerPosts,0);
 }
 for(const fixture of [metadata(endpoint({pricing:{prompt:'0.001',completion:'0'}})),metadata(endpoint({pricing:{prompt:'1e-999',completion:'0'}})),metadata(endpoint({pricing:{prompt:'0',completion:'0',request:'0.1'}})),metadata(endpoint({pricing:{prompt:'0',completion:'0',internal_reasoning:'0.1'}})),metadata(endpoint({pricing:{prompt:'0'}})),metadata(endpoint({model_id:'vendor/paid'})),metadata(endpoint({tag:'other-provider'})),metadata(endpoint({supported_parameters:['max_tokens']})),metadata(endpoint({max_completion_tokens:400})),Response.json({data:{id:'vendor/paid',endpoints:[endpoint()]}}),new Response('',{status:302,headers:{Location:'https://synthetic.invalid'}})]){
  catalogResponse=fixture;const r=await request(all,{environment:e});assert.equal(r.status,200,r.data.error);assert.equal(r.data.provider,'cloudflare');assert.equal(r.data.providerAttempts,3);assert.deepEqual(r.data.attemptedProviders,['groq','openrouter','cloudflare']);assert.deepEqual(r.data.exhaustedProviders,['groq','openrouter']);assert.equal(routerPosts,0);
 }
 assert.equal(cfCalls,17);assert.equal(catalogCalls,11);assert.equal(routerPosts,0);assert.ok(f.mock.callCount()>0);
});

test('no explicit consent / malformed provider choices / private mode / missing hard-Free flag / skip all cannot trigger a fallback',async t=>{
 let cfCalls=0;const e={...env,AI:{run(){cfCalls++;throw Error('CF unexpected');}}};
 const f=t.mock.method(globalThis,'fetch',()=>{throw Error('No external call');});
 for(const role of ['student',null])assert.equal((await request(base,{role,environment:e})).status,403);
 assert.equal((await request({...base,allowHosted:false},{environment:e})).status,503);
 for(const bad of [{...base,allowedProviders:['paid']},{...base,allowedProviders:[]},{...base,allowedProviders:['groq','groq']},{...base,skipProviders:['openrouter']},{...base,skipProviders:['groq','groq']},{...base,attemptBudget:0},{...base,attemptBudget:4},{...base,attemptBudget:'2'},{...base,attemptBudget:undefined},{...base,allowedProviders:undefined}])assert.equal((await request(bad,{environment:e})).status,422);
 for(const [payload,config] of [[base,{AI_PROVIDER_MODE:'private'}],[base,{AI_PROVIDER_MODE:'disabled'}],[{...base,allowedProviders:['cloudflare'],attemptBudget:1},{AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'false'}],[{...base,skipProviders:['groq','cloudflare']},{}]]){
  const r=await request(payload,{environment:{...e,...config}});assert.equal(r.status,503);assert.equal(r.data.providerAttempts,0);assert.deepEqual(r.data.attemptedProviders,[]);
 }
 assert.equal(f.mock.callCount(),0);assert.equal(cfCalls,0);
});

test('real quota and attempt budget stop, all refused providers reported; no retry or paid inference',async t=>{
 let cfCalls=0,routerPosts=0;const e={...routerEnv,AI:{run(model,b,o){cfCalls++;checkCloudflare(model,b,o);return {success:false,errors:[{code:3036,message:'private provider details'}]};}}};
 const f=t.mock.method(globalThis,'fetch',async(url,r)=>{const u=String(url);if(u.includes('api.groq.com'))return quota();if(u===expectedRouterPath)return metadata();routerPosts++;return new Response('negative credits secret',{status:402});});
 const limited=await request({...all,attemptBudget:1},{environment:e});assert.equal(limited.status,429);assert.equal(limited.data.providerAttempts,1);assert.deepEqual(limited.data.attemptedProviders,['groq']);assert.equal(routerPosts,0);assert.equal(cfCalls,0);assert.equal(limited.data.retryAfterSeconds,69);
 const r=await request(all,{environment:e});assert.equal(r.status,429,r.data.error);assert.equal(r.data.code,'free_quota');assert.equal(r.data.providerAttempts,3);assert.deepEqual(r.data.attemptedProviders,['groq','openrouter','cloudflare']);assert.deepEqual(r.data.exhaustedProviders,['groq','openrouter','cloudflare']);assert.ok(r.data.retryAfterSeconds>0&&r.data.retryAfterSeconds<=69);assert.equal(r.data.diagnostics.at(-1).kind,'daily_quota');assert.doesNotMatch(JSON.stringify(r.data),/secret|private provider|negative credits/);assert.equal(routerPosts,1);assert.equal(cfCalls,1);assert.equal(f.mock.callCount(),4);
 const blocked=await request({...all,skipProviders:r.data.exhaustedProviders},{environment:e});assert.equal(blocked.status,503);assert.equal(blocked.data.providerAttempts,0);assert.equal(f.mock.callCount(),4);assert.equal(cfCalls,1);
});

test('partial valid word batch is retained immediately; only entirely unusable responses may fall through to a separately allowed provider',async t=>{
 let calls=0,cf=0;
 const e={...env,AI:{run(model,b,o){cf++;checkCloudflare(model,b,o);return {response:{words:second}};}}};
 const f=t.mock.method(globalThis,'fetch',async()=>{calls++;return calls===1?upstream({words:[{...first[0],example:'They missed the date.'}]}):upstream({words:[{word:'broken',translation:null}]});});
 const partial=await request(base,{environment:e});assert.equal(partial.status,200);assert.equal(partial.data.acceptedCount,1);assert.equal(partial.data.withoutContextCount,1);assert.equal(partial.data.partial,true);assert.equal(partial.data.providerAttempts,1);assert.equal(cf,0);
 const invalid=await request(base,{environment:e});assert.equal(invalid.status,200);assert.deepEqual(invalid.data.words,second);assert.equal(invalid.data.providerAttempts,2);assert.deepEqual(invalid.data.exhaustedProviders,['groq']);assert.equal(cf,1);assert.equal(f.mock.callCount(),2);
});

test('selected incomplete-word suggestions use the same explicit free last resort, retain teacher fields and omit existing examples from every provider',async t=>{
 const input={level:'B2',words:[{word:'deadline',translation:'  крайний срок ',example:''},{word:'negotiate',translation:'',example:'PRIVATE existing example unchanged.'}],allowHosted:true,allowedProviders:['groq','cloudflare'],skipProviders:[],attemptBudget:2};
 let cf=0;const e={...env,AI:{run(model,b,o){cf++;const v=checkCloudflare(model,b,o);assert.deepEqual(v,{items:[{index:0,word:'deadline',translation:'крайний срок',needTranslation:false,needExample:true},{index:1,word:'negotiate',needTranslation:true,needExample:false}]});assert.doesNotMatch(JSON.stringify(b),/PRIVATE existing/);return {response:{suggestions:[{index:0,translation:null,example:'The deadline is Friday.'},{index:1,translation:'вести переговоры',example:null}]}};}}};
 const f=t.mock.method(globalThis,'fetch',async(url,r)=>{checkGroq(url,r);assert.doesNotMatch(r.body,/PRIVATE existing/);return quota();});
 const r=await request(input,{environment:e,url:suggest});assert.equal(r.status,200,r.data.error);assert.equal(r.data.provider,'cloudflare');assert.equal(r.data.requiresTeacherReview,true);assert.equal(r.data.providerAttempts,2);assert.deepEqual(r.data.exhaustedProviders,['groq']);assert.deepEqual(r.data.suggestions,[{index:0,word:'deadline',translation:input.words[0].translation,example:'The deadline is Friday.'},{index:1,word:'negotiate',translation:'вести переговоры',example:input.words[1].example}]);assert.equal(cf,1);assert.equal(f.mock.callCount(),1);
});
