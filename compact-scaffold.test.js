import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker from './src/worker.js';
import {signJWT} from './src/api/auth.js';
import {generateCompactScaffold} from './src/api/compactScaffold.js';
import {prepareLesson} from './src/lessonInput.js';
import {freeAiStatus} from './src/api/freeInference.js';

const env={JWT_SECRET:'synthetic-compact-scaffold',GROQ_API_KEY:'synthetic-only',GROQ_FREE_MODEL:'qwen/qwen3.8-27b',AI_ENABLE_GROQ_FREE:'true',AI_GROQ_HARD_FREE_CONFIRMED:'true',AI_GROQ_ZDR_CONFIRMED:'true',AI_ENABLE_OPENROUTER_FREE:'true',OPENROUTER_API_KEY:'never-called',OPENROUTER_FREE_TEXT_MODEL:'example/text:free',OPENROUTER_FREE_TEXT_PROVIDER:'fixture',AI_ENABLE_CLOUDFLARE_FREE_FALLBACK:'true',AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'true',AI:{run:()=>{throw Error('No fallback or TTS');}}};
const payload={mode:'scaffold',topic:'Change a meeting',level:'A1',context:'Synthetic adult workplace roleplay',text:'',format:'live',durationMinutes:45,allowHosted:true};
const reading='Eva works in a small office. She has a meeting at ten on Friday in Room 2. Tom cannot come at ten. Eleven is free for both. Eva checks her calendar.\n\nTom sends a message. They agree on eleven in Room 2. Tom will bring the papers. The meeting stays on Friday. The new time is one hour later. The place does not change.';
const h=['Reading and listening','Check your understanding','Speaking and grammar practice'];
const q=['What is the new meeting time?',['Ten','Eleven','Twelve'],1,'They agree on eleven in Room 2.'];
const fixture={h,r:reading,q};
const response=(value,finish_reason='stop')=>Response.json({choices:[{finish_reason,message:{content:JSON.stringify(value)}}]});
const sqlite=new DatabaseSync(':memory:');
const DB={prepare(sql){const stmt=sqlite.prepare(sql);let params=[];return{bind(...args){params=args;return this;},run:()=>stmt.run(...params),first:()=>stmt.get(...params),all:()=>({results:stmt.all(...params)})};},batch(stmts){sqlite.exec('BEGIN');try{const r=stmts.map(stmt=>stmt.run());sqlite.exec('COMMIT');return r;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
async function request(e,body,role='teacher',actor='synthetic-scaffold-teacher',path='/api/ai/generate'){
  const token=role?await signJWT({role,id:actor,name:'Synthetic user'},e.JWT_SECRET):null;
  const r=await worker.fetch(new Request('https://synthetic.invalid'+path,{method:body===undefined?'GET':'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),e);return {status:r.status,data:await r.json()};
}
function verifyDraft(result,expected){
  assert.equal(result.success,true);assert.equal(result.mode,'scaffold');assert.equal(result.outline,true);assert.equal(result.requiresTeacherReview,true);
  const raw=JSON.parse(result.jsonText),lesson={...prepareLesson(raw),id:raw.id};const blocks=lesson.pages.flatMap(p=>p.blocks);
  assert.equal(lesson.pages.length,3);assert.equal(blocks.filter(b=>b.type==='text').length,1);assert.equal(blocks.filter(b=>b.type==='multiple_choice').length,1);assert.equal(blocks.filter(b=>b.type==='audio').length,0);
  assert.equal(blocks.find(b=>b.type==='text').text,expected);assert.equal(blocks.find(b=>b.type==='multiple_choice').correct,1);
  assert.equal(lesson.pages[2].blocks.length,1);assert.match(lesson.pages[2].blocks[0].text,/Suggested next:/);
  assert.equal(result.audioDraft.pageId,lesson.pages[0].id);assert.equal(result.audioDraft.block.type,'audio');assert.equal(result.audioDraft.block.mode,'device_voice');assert.equal(result.audioDraft.block.url,'');
  assert.equal(result.audioDraft.block.transcript,expected);assert.equal(result.audioDraft.block.script,expected);assert.deepEqual(result.audioDraft.block.scriptDraft,[expected]);
  assert.match(result.note,/аудиозапись не создавалась/);return lesson;
}

test('actual teacher scaffold API makes exactly one bounded free call, native heading pages/read/MC, separate exact audio script and explicit save',async t=>{
  const f=t.mock.method(globalThis,'fetch',async(url,r)=>{assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');const b=JSON.parse(r.body);
    assert.equal(b.max_completion_tokens,850);assert.equal(b.reasoning_effort,undefined);assert.equal(b.reasoning_format,undefined);assert.equal(b.model,'qwen/qwen3.8-27b');assert.match(b.messages[0].content,/ONLY ONE factual/);assert.match(b.messages[0].content,/EDITABLE STARTER/);assert.equal(JSON.parse(b.messages[1].content).sourceText,'');return response(fixture);});
  const e={...env,DB},before=(await request(e,undefined,'teacher','synthetic-scaffold-teacher','/api/lessons')).data;
  const r=await request(e,payload);assert.equal(r.status,200,r.data.error);const lesson=verifyDraft(r.data,reading);
  assert.equal(f.mock.callCount(),1);assert.ok(freeAiStatus(e).providers.some(p=>p.provider==='groq'&&p.scaffold));
  assert.deepEqual((await request(e,undefined,'teacher','synthetic-scaffold-teacher','/api/lessons')).data,before,'no implicit save');
  const saved=await request(e,lesson,'teacher','synthetic-scaffold-teacher','/api/lessons');assert.equal(saved.status,200);
  const block=lesson.pages[1].blocks.find(b=>b.type==='multiple_choice');
  const graded=await request(e,{lessonId:saved.data.id,answers:{[block.id]:{selected:block.correct,submitted:true}}},'student','synthetic-scaffold-learner','/api/homework/submit');
  assert.equal(graded.status,200);assert.equal(graded.data.score,graded.data.total_questions);assert.ok(graded.data.total_questions>0);assert.equal(f.mock.callCount(),1);
});

test('source scaffold preserves exact teacher text and only asks for headings/example; no source rewrite or fabricated audio URL',async t=>{
  let value={h,q};const source='  Eva has a meeting at ten on Friday in Room 2.\r\n\r\nThey agree on eleven in Room 2. Tom will bring the papers.  ';
  const f=t.mock.method(globalThis,'fetch',async(url,r)=>{const b=JSON.parse(r.body);assert.match(b.messages[0].content,/IMMUTABLE READING/);assert.match(b.messages[0].content,/Omit r entirely/);assert.equal(JSON.parse(b.messages[1].content).sourceText,source);return response(value);});
  const r=await generateCompactScaffold(env,{...payload,text:source});verifyDraft(r,source);
  value={...value,r:'Invented story about Eva being happy.'};const invalid=await generateCompactScaffold(env,{...payload,text:source});assert.equal(invalid.code,'invalid_scaffold');assert.equal(invalid.jsonText,undefined);assert.equal(invalid.audioDraft,undefined);assert.equal(f.mock.callCount(),2);
});

test('reject malformed, truncated, ambiguous, unkeyed, unsupported evidence or invented correct answer instead of fake scaffolds',async t=>{
  let value;const f=t.mock.method(globalThis,'fetch',async()=>value);
  for(const raw of [{...fixture,q:[q[0],['same','same'],0,q[3]]},{...fixture,q:[q[0],q[1],null,q[3]]},{...fixture,q:[q[0],q[1],0,q[3]]},{...fixture,q:[q[0],q[1],1,'Invented time eleven']},{...fixture,h:['A','A','B']},{...fixture,r:'Too short.'},{...fixture,r:'word '.repeat(38)},{...fixture,media:'https://example.invalid/a.mp3'},{cannot_fit:true}]){
    value=response(raw);const r=await generateCompactScaffold(env,payload);assert.equal(r.code,'invalid_scaffold');assert.equal(r.jsonText,undefined);
  }
  value=response(fixture,'length');assert.equal((await generateCompactScaffold(env,payload)).code,'invalid_scaffold');assert.equal(f.mock.callCount(),10);
});

test('scaffold stays teacher-only and explicitly free Groq, quota returns honest retry/no fallback, oversize skips provider',async t=>{
  const f=t.mock.method(globalThis,'fetch',async()=>new Response('private provider details',{status:429,headers:{'Retry-After':'77'}}));
  for(const role of ['student',null])assert.equal((await request(env,payload,role)).status,403);
  assert.equal((await request(env,{...payload,allowHosted:false})).status,503);
  assert.equal((await request(env,{...payload,text:'a'.repeat(2501)})).status,422);
  const absent=await generateCompactScaffold({...env,AI_GROQ_ZDR_CONFIRMED:'false'},payload);assert.equal(absent.code,'provider_not_configured');assert.equal(f.mock.callCount(),0);
  const r=await request(env,payload);assert.equal(r.status,429);assert.equal(r.data.retryAfterSeconds,77);assert.doesNotMatch(r.data.error,/private provider details/);assert.equal(f.mock.callCount(),1);
});


test('real synthetic Groq A1 compact email (41 words) passes genre-sensitive starter rule with exact audio script and grounded native key',async t=>{
  const actual={"h":["Reading: A New Time","Comprehension Check","Next Practice"],"r":"Hi Anna,\n\nI am sorry. I cannot come to the meeting at 2:00 PM. I have a doctor's visit.\n\nCan we change the time? I can come at 4:00 PM. Is that okay for you?\n\nPlease let me know.\n\nThanks,\nBen","q":["What time can Ben come to the meeting?",["2:00 PM","4:00 PM","1:00 PM"],1,"I can come at 4:00 PM."]};
  assert.equal(actual.r.trim().split(/\s+/u).length,41);
  const f=t.mock.method(globalThis,'fetch',async(url,r)=>{const b=JSON.parse(r.body);assert.match(b.messages[0].content,/32–90 expected/);assert.match(b.messages[0].content,/explicitly requested functional genre/);assert.equal(b.max_completion_tokens,850);return response(actual);});
  const e={...env,DB},actor='synthetic-real-email-owner',before=(await request(e,undefined,'teacher',actor,'/api/lessons')).data;
  const r=await request(e,{...payload,context:'Read a short email as a functional teaching example'},'teacher',actor);assert.equal(r.status,200,r.data.error);
  const lesson=verifyDraft(r.data,actual.r);assert.match(lesson.pages[0].blocks.find(b=>b.type==='text').text,/^Hi Anna,\n\n/);assert.match(lesson.pages[0].blocks.find(b=>b.type==='text').text,/Thanks,\nBen$/);
  assert.deepEqual((await request(e,undefined,'teacher',actor,'/api/lessons')).data,before);
  const saved=await request(e,lesson,'teacher',actor,'/api/lessons');assert.equal(saved.status,200);
  const example=lesson.pages[1].blocks.find(b=>b.type==='multiple_choice');
  const graded=await request(e,{lessonId:saved.data.id,answers:{[example.id]:{selected:1,submitted:true}}},'student','synthetic-real-email-learner','/api/homework/submit');
  assert.equal(graded.status,200);assert.equal(graded.data.score,graded.data.total_questions);assert.ok(graded.data.total_questions>0);
  assert.equal(f.mock.callCount(),1);
});
