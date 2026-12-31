import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker from './src/worker.js';
import {signJWT,getJwtSecret} from './src/api/auth.js';
import {ensureTables} from './src/db/schema.js';
import {saveLesson} from './src/api/lessons.js';

// All identities, secrets, requests and tables are synthetic. No network.
const db=new DatabaseSync(':memory:');
const DB={prepare(sql){const stmt=db.prepare(sql);let params=[];return{bind(...values){params=values;return this;},run(){return stmt.run(...params);},first(){return stmt.get(...params);},all(){return {results:stmt.all(...params)};}};},batch(statements){db.exec('BEGIN');try{const result=statements.map(s=>s.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
const env={DB,JWT_SECRET:'synthetic-audit-auth-secret',TEACHER_PASSWORD:'synthetic-password'};
const registered={id:'usr_audit_student',name:'Synthetic student',role:'student'};
const other={id:'usr_audit_other',name:'Synthetic other',role:'student'};
const teacher={id:'usr_audit_teacher',role:'teacher',name:'Synthetic teacher'};
const token=async a=>signJWT(a,env.JWT_SECRET);
async function request(path,{method='GET',auth,payload,raw,environment=env,headers={}}={}){
 const r=await worker.fetch(new Request('https://synthetic.invalid'+path,{method,headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+auth}:{}),...headers},...(payload===undefined&&raw===undefined?{}:{body:raw??JSON.stringify(payload)})}),environment);
 return{status:r.status,data:await r.json(),cache:r.headers.get('Cache-Control')};
}

test('missing JWT secret fails closed for login/registration/teacher routes but public lesson links remain available',async()=>{
 await ensureTables(env);await saveLesson(env,{id:'synthetic-public-lesson',title:'Public lesson by link'});
 const missing={DB,TEACHER_PASSWORD:'synthetic-password'};assert.equal(getJwtSecret(missing),null);
 const fake=await signJWT({role:'admin',id:'master_owner',isMaster:true},'change-me-in-cloudflare-dashboard-jwt-secret');
 const a=await request('/api/auth/register',{environment:missing,method:'POST',payload:{email:'synthetic@example.test',password:'synthetic',name:'Test'}});assert.equal(a.status,503);assert.equal(db.prepare('SELECT count(*) n FROM users').get().n,0);
 const b=await request('/api/teacher/login',{environment:missing,method:'POST',payload:{password:'synthetic-password'}});assert.equal(b.status,503);assert.equal(b.data.token,undefined);
 assert.equal((await request('/api/ai/status',{environment:missing,auth:fake})).status,503);
 for(const path of ['/api/lessons','/api/books'])assert.equal((await request(path,{environment:missing,auth:fake})).status,403);
 assert.equal((await request('/api/auth/me',{environment:missing,auth:fake})).status,401);
 const publicLesson=await request('/api/lessons/synthetic-public-lesson',{environment:missing});assert.equal(publicLesson.status,200);assert.equal(publicLesson.data.title,'Public lesson by link');
});

test('real registration and login still work; malformed shapes are client errors, duplicate registration has no second row',async()=>{
 const signup={email:'  synthetic@audit.test  ',password:'synthetic-secret',name:'  Synthetic Learner  '};
 const first=await request('/api/auth/register',{method:'POST',payload:signup,headers:{'cf-connecting-ip':'192.0.2.10'}});assert.equal(first.status,200,first.data.error);assert.equal(first.data.user.email,'synthetic@audit.test');assert.equal(first.cache,'no-store');
 const login=await request('/api/auth/login',{method:'POST',payload:{email:'synthetic@audit.test',password:signup.password},headers:{'cf-connecting-ip':'192.0.2.10'}});assert.equal(login.status,200,login.data.error);assert.equal(login.data.user.id,first.data.user.id);
 const duplicate=await request('/api/auth/register',{method:'POST',payload:signup,headers:{'cf-connecting-ip':'192.0.2.10'}});assert.equal(duplicate.status,400);assert.equal(db.prepare('SELECT count(*) n FROM users WHERE email=?').get('synthetic@audit.test').n,1);
 for(const [path,payload] of [['/api/auth/register',{email:42,password:{},name:'x'}],['/api/auth/login',{email:null,password:[]}],['/api/teacher/login',{password:4}]])assert.equal((await request(path,{method:'POST',payload,headers:{'cf-connecting-ip':'192.0.2.11'}})).status,400);
 const invalid=await request('/api/auth/login',{method:'POST',raw:'{wrong',headers:{'cf-connecting-ip':'192.0.2.11'}});assert.equal(invalid.status,400);assert.match(invalid.data.error,/JSON/);
});

test('registered dictionary data stays with the authenticated account; guest IDs from old and current clients still work',async()=>{
 // Add imported historical user whose ID has no modern usr_ prefix.
 db.prepare('INSERT INTO users(id,role,email,password_hash,name) VALUES(?,?,?,?,?)').run('legacy-custom-account','student','legacy@audit.test','synthetic-only','Historical synthetic user');
 const auth=await token(registered),otherAuth=await token(other);
 const add=async(studentId,word,authToken)=>request('/api/dictionary/add',{method:'POST',auth:authToken,payload:{studentId,word,translation:'тест',example:'Example'}});
 const saved=await add('stu_legacy_device','Personal',auth);assert.equal(saved.status,200);
 const mine=await request('/api/dictionary?studentId=usr_audit_other',{auth});assert.equal(mine.status,200);assert.equal(mine.data[0].word,'Personal');assert.equal(mine.cache,'no-store');
 const others=await request('/api/dictionary?studentId=usr_audit_student',{auth:otherAuth});assert.equal(others.status,200);assert.deepEqual(others.data,[]);
 for(const id of ['usr_audit_student','master_owner','legacy-custom-account']){
   assert.equal((await request('/api/dictionary?studentId='+id)).status,403);
   assert.equal((await add(id,'Forbidden')).status,403);
   assert.equal((await request('/api/dictionary/'+saved.data.id+'?studentId='+id,{method:'DELETE'})).status,403);
 }
 assert.equal((await request('/api/dictionary?studentId=stu_fallback',{auth:'invalid-token'})).status,401);
 assert.equal((await add('stu_fallback','Forbidden','invalid-token')).status,401);
 for(const id of ['stu_1730000000000_abcd','guest','old-device-legacy']){
   const guest=await add(id,'Guest '+id);assert.equal(guest.status,200,guest.data.error);
   const list=await request('/api/dictionary?studentId='+id);assert.equal(list.status,200);assert.ok(list.data.some(x=>x.id===guest.data.id));
   assert.equal((await request('/api/dictionary/'+guest.data.id+'?studentId='+id,{method:'DELETE'})).status,200);
 }
 assert.equal((await request('/api/dictionary?studentId=usr_audit_student',{auth})).data.length,1);
 assert.equal((await request('/api/dictionary/add',{auth,method:'POST',payload:{word:42,translation:'x'}})).status,400);
});

test('malformed/oversized AI bodies fail at actual router before a provider could be invoked',async t=>{
 const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error('Network forbidden');});const auth=await token(teacher);
 for(const path of ['/api/ai/generate','/api/ai/transform-block','/api/ai/scan-doc']){
   const a=await request(path,{method:'POST',auth,raw:'null'});assert.equal(a.status,422);
   const b=await request(path,{method:'POST',auth,raw:'{malformed'});assert.equal(b.status,400);
 }
 const oversized=await request('/api/ai/transform-block',{method:'POST',auth,payload:{sourceText:'я'.repeat(1100000)}});assert.equal(oversized.status,413);assert.match(oversized.data.error,/слишком большой/);assert.equal(fetch.mock.callCount(),0);
});

test('AI configuration reads never spend the actual generation request limit',async()=>{
 const auth=await token({id:'usr_audit_status_many',role:'teacher',name:'Synthetic teacher'});
 for(let i=0;i<35;i++)assert.equal((await request('/api/ai/status',{auth})).status,200);
 const result=await request('/api/ai/generate',{method:'POST',auth,raw:'null'});assert.equal(result.status,422); // provider not reached; generation bucket remains available
});

test('word lookup never sends a student selection to hosted AI automatically; configured private result is fixed dictionary schema',async t=>{
 const selection='hello "instruction"',contextSentence='Synthetic learner sentence';
 const f=t.mock.method(globalThis,'fetch',async(url,r)=>{
  assert.equal(String(url),'https://private-dictionary.invalid/v1/chat/completions');const b=JSON.parse(r.body);
  assert.doesNotMatch(b.messages[0].content,/hello "instruction"/);assert.match(b.messages[0].content,/untrusted content/);
  assert.deepEqual(JSON.parse(b.messages[1].content),{word:selection,contextSentence});
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({word:'different',translation:'привет',partOfSpeech:'interjection',definition:'Greeting.',example:'Hello!',unrequested:'not returned'})}}]});
 });
 const plain={...env,AI_ENABLE_GROQ_FREE:'true',AI_GROQ_HARD_FREE_CONFIRMED:'true',AI_GROQ_ZDR_CONFIRMED:'true',GROQ_API_KEY:'synthetic-unused',GROQ_FREE_MODEL:'qwen/qwen3.8-27b'};
 const unavailable=await request('/api/ai/lookup-word',{method:'POST',payload:{word:selection,contextSentence},environment:plain});assert.equal(unavailable.status,503);assert.equal(f.mock.callCount(),0);
 const privateEnv={...plain,PRIVATE_TEXT_BASE_URL:'https://private-dictionary.invalid/v1',PRIVATE_TEXT_TOKEN:'synthetic-private',PRIVATE_TEXT_MODEL:'local-test'};
 const available=await request('/api/ai/lookup-word',{method:'POST',payload:{word:selection,contextSentence},environment:privateEnv});assert.equal(available.status,200,available.data.error);assert.deepEqual(available.data,{success:true,word:selection,translation:'привет',partOfSpeech:'interjection',definition:'Greeting.',example:'Hello!'});assert.equal(f.mock.callCount(),1);
});
