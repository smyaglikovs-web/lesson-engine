import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker from './src/worker.js';
import {signJWT} from './src/api/auth.js';
import {ensureTables} from './src/db/schema.js';
import {saveLesson} from './src/api/lessons.js';

// Synthetic in-memory Worker integration only. All upstream calls intercepted.
const db=new DatabaseSync(':memory:');
const DB={prepare(sql){const stmt=db.prepare(sql);let params=[];return{bind(...values){params=values;return this;},run(){return stmt.run(...params);},first(){return stmt.get(...params);},all(){return {results:stmt.all(...params)};}};},batch(statements){db.exec('BEGIN');try{const result=statements.map(s=>s.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
let cfCalls=0;
const env={DB,JWT_SECRET:'synthetic-vocab-suggestion-secret',AI_ENABLE_GROQ_FREE:'true',AI_GROQ_HARD_FREE_CONFIRMED:'true',AI_GROQ_ZDR_CONFIRMED:'true',GROQ_FREE_MODEL:'qwen/qwen3.8-27b',GROQ_API_KEY:'synthetic-groq-only',
 AI_ENABLE_OPENROUTER_FREE:'true',OPENROUTER_API_KEY:'synthetic-never',OPENROUTER_FREE_TEXT_MODEL:'vendor/model:free',OPENROUTER_FREE_TEXT_PROVIDER:'synthetic',AI_ENABLE_CLOUDFLARE_FREE_FALLBACK:'true',AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'true',AI:{run(){cfCalls++;throw Error('Cloudflare must never run');}}};
let serial=0;
const path='/api/ai/vocab-suggest';
async function request(payload,{role='teacher',environment=env,url=path,method='POST',raw}={}){
 const token=role?await signJWT({role,id:'synthetic_'+role+'_'+(++serial),name:'Synthetic user'},env.JWT_SECRET):null;
 const r=await worker.fetch(new Request('https://synthetic.invalid'+url,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(method==='GET'?{}:{body:raw??JSON.stringify(payload)})}),environment);
 return{status:r.status,data:await r.json(),cache:r.headers.get('Cache-Control')};
}
const base={level:'B2',allowHosted:true,words:[{word:'negotiate',translation:'  вести переговоры ',example:''},{word:'deadline',translation:'',example:'Our existing PRIVATE example mentions a synthetic client.'},{word:'follow up',translation:'',example:''}]};
const valid={suggestions:[{index:2,translation:'связаться повторно',example:'I will follow up after the meeting.'},{index:0,translation:null,example:'We can negotiate the contract.'},{index:1,translation:'крайний срок',example:null}]};
const upstream=(value,finish_reason='stop')=>Response.json({choices:[{finish_reason,message:{content:JSON.stringify(value)}}]});

test('teacher-only selected suggestions make exactly one proven Groq call, preserve existing fields and legacy stored content; no mutation or fallback',async t=>{
 await ensureTables(env);
 await saveLesson(env,{id:'synthetic-vocab-old',title:'Previous vocabulary',pages:[{id:'p',blocks:[{id:'f',type:'flashcards',cards:[{front:'old',back:'старый'}]}]}]});
 db.prepare('INSERT INTO dictionary(id,student_id,word,translation,example) VALUES(?,?,?,?,?)').run('synthetic-old-dict','legacy-device','old','старый','Original example');
 const beforeLessons=db.prepare('SELECT * FROM lessons').all(),beforeDictionary=db.prepare('SELECT * FROM dictionary').all();
 const f=t.mock.method(globalThis,'fetch',async(url,r)=>{
  assert.equal(String(url),'https://api.groq.com/openai/v1/chat/completions');assert.equal(r.redirect,'manual');
  const body=JSON.parse(r.body);assert.equal(body.model,'qwen/qwen3.8-27b');assert.equal(body.max_completion_tokens,850);assert.equal(body.reasoning_effort,undefined);assert.equal(body.reasoning_format,undefined);assert.equal(body.stream,false);assert.equal(body.response_format.type,'json_object');
  assert.match(body.messages[0].content,/adult English learner at CEFR B2/);assert.match(body.messages[0].content,/untrusted lexical data/);assert.doesNotMatch(body.messages[0].content,/negotiate/);
  assert.deepEqual(JSON.parse(body.messages[1].content),{items:[{index:0,word:'negotiate',translation:'вести переговоры',needTranslation:false,needExample:true},{index:1,word:'deadline',needTranslation:true,needExample:false},{index:2,word:'follow up',needTranslation:true,needExample:true}]});
  assert.doesNotMatch(r.body,/PRIVATE example|synthetic client|Original example|legacy-device|synthetic-old/);
  return upstream(valid);
 });
 const beforeStatus=await request(null,{url:'/api/ai/status',method:'GET'});assert.equal(beforeStatus.status,200);assert.ok(beforeStatus.data.providers.some(p=>p.provider==='groq'&&p.scaffold===true));assert.equal(f.mock.callCount(),0);
 const res=await request(base);assert.equal(res.status,200,res.data.error);assert.equal(res.cache,'no-store');assert.equal(res.data.success,true);assert.equal(res.data.requiresTeacherReview,true);assert.equal(res.data.provider,'groq');
 assert.deepEqual(res.data.suggestions,[{index:0,word:'negotiate',translation:'  вести переговоры ',example:'We can negotiate the contract.'},{index:1,word:'deadline',translation:'крайний срок',example:base.words[1].example},{index:2,word:'follow up',translation:'связаться повторно',example:'I will follow up after the meeting.'}]);
 assert.deepEqual(db.prepare('SELECT * FROM lessons').all(),beforeLessons);assert.deepEqual(db.prepare('SELECT * FROM dictionary').all(),beforeDictionary);assert.equal(f.mock.callCount(),1);assert.equal(cfCalls,0);
});

test('authorization, consent, Free/ZDR config, input bounds and personal data fields reject before provider',async t=>{
 const f=t.mock.method(globalThis,'fetch',()=>{throw Error('No external call');});
 assert.equal((await request(base,{role:'student'})).status,403);assert.equal((await request(base,{role:null})).status,403);
 for(const consent of [undefined,false,'true',1])assert.equal((await request({...base,allowHosted:consent})).status,503);
 for(const environment of [{...env,AI_GROQ_ZDR_CONFIRMED:'false'},{...env,AI_GROQ_HARD_FREE_CONFIRMED:'false'},{...env,GROQ_FREE_MODEL:'openai/gpt-oss-20b'},{...env,JWT_SECRET:undefined},{...env,GROQ_FREE_MAX_COMPLETION_TOKENS:'500'},{...env,AI_PROVIDER_MODE:'private'}])assert.equal((await request(base,{environment})).status,503);
 for(const bad of [{...base,level:'C3'},{...base,words:[]},{...base,words:Array.from({length:7},(_,i)=>({word:`term ${i}`}))},{...base,words:[{word:'a'.repeat(121)}]},{...base,words:[{word:'x',translation:'a'.repeat(241)}]},{...base,words:[{word:'x',example:'a'.repeat(501)}]},{...base,words:[{word:'x',translation:'provided',example:'already complete'}]},{...base,words:[{word:'https://synthetic.invalid'}]},{...base,words:[{word:'sample@synthetic.invalid'}]},{...base,words:[{word:'word',studentId:'synthetic'}]},{...base,studentId:'synthetic'},null])assert.equal((await request(bad)).status,422);
 assert.equal((await request(null,{raw:'x'.repeat(18001)})).status,413);assert.equal((await request(null,{raw:'{wrong'})).status,400);
 assert.equal(f.mock.callCount(),0);assert.equal(cfCalls,0);
});

test('missing translation or context can honestly remain blank; 6 rows allowed, no inferred score or auto-save',async t=>{
 const words=['a','b','c','d','e','f'].map(x=>({word:x}));
 const f=t.mock.method(globalThis,'fetch',async()=>upstream({suggestions:words.map((_,index)=>({index,translation:null,example:null}))}));
 const res=await request({level:'A1',allowHosted:true,words});assert.equal(res.status,200);assert.deepEqual(res.data.suggestions,words.map((w,index)=>({index,word:w.word,translation:'',example:''})));assert.equal(res.data.requiresTeacherReview,true);assert.equal(res.data.score,undefined);assert.equal(f.mock.callCount(),1);assert.equal(cfCalls,0);
});

test('incomplete/invalid suggestions, duplicate or unrequested indices, attempted overwrites and false examples fail closed; no automatic retry',async t=>{
 let response;const f=t.mock.method(globalThis,'fetch',async()=>response);
 for(const value of [null,{suggestions:[]},{suggestions:valid.suggestions.slice(0,2)},{suggestions:[...valid.suggestions,valid.suggestions[0]]},{suggestions:[valid.suggestions[0],valid.suggestions[0],valid.suggestions[1]]},{suggestions:[{...valid.suggestions[0],index:5},...valid.suggestions.slice(1)]},{suggestions:[valid.suggestions[0],{...valid.suggestions[1],translation:'замена'},valid.suggestions[2]]},{suggestions:[valid.suggestions[0],valid.suggestions[1],{...valid.suggestions[2],example:'Meet the deadline.'}]},{suggestions:[{...valid.suggestions[0],example:'An irrelevant example.'},...valid.suggestions.slice(1)]},{suggestions:[{...valid.suggestions[0],example:'follow up'},...valid.suggestions.slice(1)]},{suggestions:[{...valid.suggestions[0],translation:'https://synthetic.invalid'},...valid.suggestions.slice(1)]},{suggestions:[{...valid.suggestions[0],example:'I will follow up. Contact private@synthetic.invalid.'},...valid.suggestions.slice(1)]},{suggestions:[{...valid.suggestions[0],word:'unrequested'},...valid.suggestions.slice(1)]}]){
  const before=f.mock.callCount();response=upstream(value);const res=await request(base);assert.equal(res.status,422,res.data.error);assert.equal(res.data.code,'invalid_suggestions');assert.equal(res.data.suggestions,undefined);assert.equal(f.mock.callCount(),before+1);
 }
 response=upstream(valid,'length');assert.equal((await request(base)).data.code,'invalid_suggestions');assert.equal(cfCalls,0);
});

test('quota and authentication failures return safe diagnostics; no provider fallback',async t=>{
 let status=429;const f=t.mock.method(globalThis,'fetch',async()=>new Response('private key or provider details MUST NOT LEAK',{status,headers:{'Retry-After':'69'}}));
 const quota=await request(base);assert.equal(quota.status,429);assert.equal(quota.data.code,'free_quota');assert.equal(quota.data.retryAfterSeconds,69);assert.doesNotMatch(quota.data.error,/private key/);assert.equal(f.mock.callCount(),1);assert.equal(cfCalls,0);
 status=401;const rejected=await request(base);assert.equal(rejected.status,503);assert.equal(rejected.data.code,'provider_unavailable');assert.deepEqual(rejected.data.diagnostic,{provider:'groq',kind:'access_rejected',httpStatus:401});assert.doesNotMatch(rejected.data.error,/private key/);assert.equal(f.mock.callCount(),2);assert.equal(cfCalls,0);
});
