// Local only: actual Worker, D1 and built app, synthetic credentials. ALL
// outbound connections are intercepted including wrong hosts or redirects.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { signJWT, hashPasswordPBKDF2 } from '../../src/api/auth.js';

const endpoint='/api/owner/zai-diagnostic', origin='http://localhost', model='glm-4.7-flash';
const secret='synthetic-local-only-secret', localPassword='local-only-test-password';
const teacher=await signJWT({role:'teacher',id:'qa-teacher'},secret);
const student=await signJWT({role:'student',id:'qa-student'},secret);
const incompleteOwner=await signJWT({role:'admin',id:'master_owner',isMaster:false},secret);
const post={confirm:'single-synthetic-test'},root=resolve('dist');
const valid={model,choices:[{finish_reason:'stop',message:{role:'assistant',content:'READY'}}]};
let makeResponse=()=>Response.json(valid),calls=0,bad=0;
const bundle=await build({entryPoints:['src/worker.js'],bundle:true,format:'esm',platform:'browser',write:false});
const base={modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2024-09-23',d1Databases:['DB'],
 host:'127.0.0.1',port:0,
 bindings:{JWT_SECRET:secret,TEACHER_PASSWORD:localPassword,ZAI_DIAGNOSTIC_FREE_CONFIRMED:'true',ZAI_API_KEY:'synthetic-never-live',AI_PROVIDER_MODE:'free'},
 outboundService:async r=>{
  calls++;
  try {
   assert.equal(r.url,'https://api.z.ai/api/paas/v4/chat/completions');assert.equal(r.method,'POST');
   assert.equal(r.headers.get('authorization'),'Bearer synthetic-never-live');
   assert.deepEqual(await r.json(),{model,messages:[{role:'user',content:'Reply READY'}],thinking:{type:'disabled'},max_tokens:64,stream:false});
  } catch {bad++; return new Response('INVALID REQUEST',{status:400});}
  return makeResponse();
 },
 serviceBindings:{ASSETS:async req=>{
  let path=resolve(root,'.'+decodeURIComponent(new URL(req.url).pathname));
  if(!path.startsWith(root+sep)&&path!==root) return new Response(null,{status:403});
  let bytes;try{bytes=await readFile(path);}catch{return new Response(null,{status:404});}
  const type={'.html':'text/html;charset=utf-8','.js':'application/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png'}[extname(path)];
  return new Response(bytes,{headers:{'Content-Type':type||'application/octet-stream'}});
 }}};
base.serviceBindings.ASSETS = ((original)=>async req=>original(new URL(req.url).pathname==='/' ? new Request(new URL('/index.html',req.url),req):req))(base.serviceBindings.ASSETS);
const mf=new Miniflare(base);
const dispatch=(method,token,input,path=endpoint)=>mf.dispatchFetch(origin+path,{method,headers:token?{Authorization:'Bearer '+token,'Content-Type':'application/json'}:{},...(input===undefined?{}:{body:JSON.stringify(input)})});
async function check(method,token,input,status,state,path){
 const r=await dispatch(method,token,input,path);assert.equal(r.status,status);assert.equal(r.headers.get('cache-control'),'no-store');assert.deepEqual(await r.json(),{state});
}
// Obtain master and ordinary admin sessions from the real login routes.
const db=await mf.getD1Database('DB');
async function login(route, payload){
 const r=await dispatch('POST',null,payload,route);assert.equal(r.status,200);
 const result=await r.json();assert(result.success && result.token);return result;
}
const master=await login('/api/teacher/login',{password:localPassword});
assert.equal(master.user.id,'master_owner');assert.equal(master.user.isMaster,true);
const owner=master.token,email='qa-admin@example.invalid';
await db.prepare("INSERT INTO users (id, role, email, password_hash, name) VALUES (?, 'admin', ?, ?, ?)").bind('usr_qa_admin',email,await hashPasswordPBKDF2(localPassword),'Local fixture').run();
const nonOwner=await login('/api/auth/login',{email,password:localPassword});
assert.equal(nonOwner.user.role,'admin');assert.equal(nonOwner.user.isMaster,true);
assert.notEqual(nonOwner.user.id,'master_owner');
const ordinaryAdmin=nonOwner.token;
if(process.argv.includes('--serve')){
 const url=await mf.ready;
 console.log(JSON.stringify({url:url.href,owner,teacher,ordinaryAdmin}));
 process.on('SIGTERM',async()=>{await mf.dispose();process.exit(bad?1:0);});
} else {
try{
 // Test-only legacy sentinels. The new route must not increase even the
 // number of tables until explicit confirmation; both original rows survive.
 await db.exec("INSERT INTO lessons (id, title, data) VALUES ('l','Local legacy lesson','legacy-lesson');");
 await db.exec("INSERT INTO book_lessons (id,book,level,unit,section,pos,title,data) VALUES ('b','Fixture','B1',1,1,1,'Local legacy book','legacy-book');");
 const tables=()=>db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='zai_diagnostic_v1'").first('n');
 for(const [t,http] of [[null,401],['invalid',401],[student,403],[teacher,403],[ordinaryAdmin,403],[incompleteOwner,403]]) {
  await check('GET',t,undefined,http,'forbidden'); await check('POST',t,post,http,'forbidden');
 }
 await check('GET',owner,undefined,200,'ready');
 await check('DELETE',owner,undefined,405,'invalid');await check('POST',owner,post,400,'invalid',endpoint+'?model=other');
 for(const invalid of [{},null,[],{...post,data:'should-not-leave'},{confirm:'wrong'},{confirm:'x'.repeat(100)}]) await check('POST',owner,invalid,400,'invalid');
 assert.equal(await tables(),0);assert.equal(calls,0);
 console.log('PASS roles, read-only status, bounded confirmation, method, no provider and no DB writes');
 for(const partial of [{ZAI_DIAGNOSTIC_FREE_CONFIRMED:'false'},{ZAI_API_KEY:''},{AI_PROVIDER_MODE:'private'},{AI_PROVIDER_MODE:'disabled'}]) {
  const alt=new Miniflare({...base,bindings:{...base.bindings,...partial}});
  try {const r=await alt.dispatchFetch(origin+endpoint,{method:'POST',headers:{Authorization:'Bearer '+owner},body:JSON.stringify(post)});
   assert.deepEqual(await r.json(),{state:'off'});} finally {await alt.dispose();}
 }
 assert.equal(calls,0);console.log('PASS no key / no operator confirmation / private / disabled');
 makeResponse=async()=>{await new Promise(r=>setTimeout(r,50));return Response.json(valid);};
 const race=await Promise.all(Array.from({length:8},()=>dispatch('POST',owner,post)));
 const states=await Promise.all(race.map(r=>r.json()));
 assert(states.some(x=>x.state==='verified'));assert(states.every(x=>['pending','verified'].includes(x.state)));assert.equal(calls,1);
 await check('POST',owner,post,200,'verified');await check('GET',owner,undefined,200,'verified');assert.equal(calls,1);
 assert.equal(await db.prepare("SELECT data FROM lessons WHERE id='l'").first('data'),'legacy-lesson');
 assert.equal(await db.prepare("SELECT data FROM book_lessons WHERE id='b'").first('data'),'legacy-book');
 console.log('PASS eight competing clicks, repeated POST and later GET: exactly one synthetic call; legacy rows unchanged');
 for(const [name,response,state] of [
  ['redirect',()=>new Response(null,{status:302,headers:{Location:'https://must-not-follow.invalid/'}}),'unavailable'],
  ['credentials',()=>new Response('never expose underlying provider body',{status:401}),'auth_denied'],
  ['quota',()=>new Response(null,{status:429}),'rate_limited'],
  ['billing',()=>new Response(null,{status:402}),'unavailable'],
  ['server',()=>new Response(null,{status:500}),'unavailable'],
  ['wrong status',()=>Response.json(valid,{status:201}),'unavailable'],
  ['oversize',()=>Response.json({...valid,extra:'x'.repeat(8192)}),'unexpected'],
  ['wrong model',()=>Response.json({...valid,model:'glm-4.7-flashx'}),'unexpected'],
  ['truncated',()=>Response.json({...valid,choices:[{...valid.choices[0],finish_reason:'length'}]}),'unexpected'],
  ['role',()=>Response.json({...valid,choices:[{finish_reason:'stop',message:{role:'user',content:'READY'}}]}),'unexpected'],
  ['wrong content',()=>Response.json({...valid,choices:[{finish_reason:'stop',message:{role:'assistant',content:'private result'}}]}),'unexpected'],
  ['malformed',()=>new Response('{',{headers:{'Content-Type':'application/json'}}),'unexpected'],
  ['mimetype',()=>new Response(JSON.stringify(valid)),'unexpected']
 ]){
  await db.exec('DELETE FROM zai_diagnostic_v1'); makeResponse=response;const start=calls;
  await check('POST',owner,post,200,state);await check('POST',owner,post,200,state);assert.equal(calls,start+1,name);
 }
 assert.equal(bad,0);console.log('PASS thirteen negative provider fixtures, no leakage, no fallback, no retry');
 await db.exec('DELETE FROM zai_diagnostic_v1'); makeResponse=async()=>{await new Promise(r=>setTimeout(r,14000));return Response.json(valid);};
 const at=Date.now(),beforeTimeout=calls;
 await check('POST',owner,post,200,'unavailable');assert(Date.now()-at < 14000);
 await check('POST',owner,post,200,'unavailable');assert.equal(calls,beforeTimeout+1);
 console.log('PASS provider deadline commits inconclusive result once; no retry');
 await db.exec('DELETE FROM zai_diagnostic_v1');await db.exec("INSERT INTO zai_diagnostic_v1 VALUES (1,'pending')");
 const before=calls;await check('POST',owner,post,200,'pending');assert.equal(calls,before);
 console.log('PASS unacknowledged/crashed prior claim cannot be retried');
 await db.exec('DROP TABLE zai_diagnostic_v1');await db.exec('CREATE TABLE zai_diagnostic_v1 (id INTEGER PRIMARY KEY, incompatible TEXT)');
 await check('POST',owner,post,503,'storage_unavailable');assert.equal(calls,before);
 console.log('PASS storage error before atomic claim: no inference request');
} finally {await mf.dispose();}
}
