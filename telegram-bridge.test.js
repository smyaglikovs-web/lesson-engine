import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare} from 'miniflare';
import {signJWT} from './src/api/auth.js';

const secret='synthetic-telegram-bridge-only-secret';
const teacher={id:'usr_teacher_one',role:'teacher',name:'Teacher'};
const other={id:'usr_teacher_two',role:'teacher',name:'Other'};
const master={id:'master_owner',role:'admin',isMaster:true,name:'Owner'};
const tg={telegramUserId:'123456789',chatId:'123456789',displayName:'Synthetic Telegram learner'};
const stranger={telegramUserId:'987654321',chatId:'987654321'};
const date='2024-09-23';
const mockBot=`
import {WorkerEntrypoint} from 'cloudflare:workers';
export class MockTransport extends WorkerEntrypoint{
 async refreshStudent(p){return {status:200,data:{success:true}};}
 async configureWebhook(){return {status:200,data:{success:true}};}
}
// TEST-ONLY caller for the private service binding; not deployed.
export default {async fetch(request,env){
 const method=new URL(request.url).pathname.slice(1);
 return Response.json(await env.LESSON[method](await request.json()));
}};
`;

test('actual two local Workers + named RPC + D1: pairing, identity, handoff, hub and dedup',async t=>{
 const mf=new Miniflare({workers:[
  {name:'lessons',modules:true,modulesRules:[{type:'ESModule',include:['**/*.js']}],scriptPath:'src/worker-entry.js',modulesRoot:'.',
   compatibilityDate:date,d1Databases:{DB:'synthetic-telegram-shared-db'},bindings:{JWT_SECRET:secret,LESSON_ORIGIN:'https://synthetic.invalid',TELEGRAM_ENABLED:'true'},
   serviceBindings:{TELEGRAM:{name:'bot',entrypoint:'MockTransport'}},outboundService:()=>{throw Error('Network forbidden in test');}},
  {name:'bot',modules:true,script:mockBot,compatibilityDate:date,serviceBindings:{LESSON:{name:'lessons',entrypoint:'TelegramBridge'}},
   outboundService:()=>{throw Error('Network forbidden in test');}}
 ]});
 try{
  const db=await mf.getD1Database('DB','lessons'),site=await mf.getWorker('lessons'),bot=await mf.getWorker('bot');
  const ta=await signJWT(teacher,secret),tb=await signJWT(other,secret),tm=await signJWT(master,secret);
  async function web(path,token,body){
   const response=await site.fetch('https://synthetic.invalid'+path,{method:body===undefined?'GET':'POST',
     headers:{'Content-Type':'application/json','cf-connecting-ip':'192.0.2.45',...(token?{Authorization:'Bearer '+token}:{})},
     ...(body===undefined?{}:{body:JSON.stringify(body)})});
   return {status:response.status,data:await response.json(),cache:response.headers.get('Cache-Control')};
  }
  async function rpc(method,p){const r=await bot.fetch('https://mock-bot.invalid/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(p)});return r.json();}
  async function ok(path,token,body){const r=await web(path,token,body);assert.equal(r.status,200,JSON.stringify(r.data));return r.data;}
  const prefix='/api/teacher/telegram/',roster='/api/teacher/students';
  let student,otherStudent,pairToken,pairId,code,assignment,siteToken,secondAssignment;
  await ok('/api/auth/me',ta);
  const sql=(q,...p)=>db.prepare(q).bind(...p);
  await sql('INSERT INTO lessons (id,teacher_id,title,data) VALUES (?,?,?,?)','lesson-a',teacher.id,'Synthetic lesson','{"pages":[]}').run();
  await sql('INSERT INTO lessons (id,teacher_id,title,data) VALUES (?,?,?,?)','lesson-b',other.id,'Foreign','{"pages":[]}').run();

  await t.test('teacher-bound opaque invitation is atomically claimed; wrong teacher, chat and reuse denied',async()=>{
   student=(await ok(roster,ta,{name:'Synthetic student'})).id;
   otherStudent=(await ok(roster,tb,{name:'Other'})).id;
   assert.equal((await web(prefix+'pair',tb,{studentId:student})).status,404);
   assert.equal((await web(prefix+'pair',null,{studentId:student})).status,403);
   const p=await ok(prefix+'pair',ta,{studentId:student});
   const u=new URL(p.url);assert.equal(u.origin,'https://t.me');assert.equal(u.pathname,'/lessonenginebot');
   pairToken=u.searchParams.get('start');assert.match(pairToken,/^[A-Za-z0-9_-]{43}$/);
   const stored=await sql('SELECT token_hash,expires_at FROM telegram_pairings WHERE student_id=?',student).first();
   assert.match(stored.token_hash,/^[0-9a-f]{64}$/);assert.notEqual(pairToken,stored.token_hash);
   assert.equal(p.expiresAt,stored.expires_at);
   const state=await ok(prefix+'status?studentId='+student,ta);
   assert.equal(state.state,'issued');assert.doesNotMatch(JSON.stringify(state),/token_hash|telegram_user_id|123456789|code/);
   assert.equal((await rpc('claimPairing',{...tg,chatId:'123456780',token:pairToken})).status,400);
   const simultaneous=await Promise.all([rpc('claimPairing',{...tg,token:pairToken}),rpc('claimPairing',{...stranger,token:pairToken})]);
   assert.deepEqual(simultaneous.map(x=>x.status).sort(),[200,409]);
   const winner=simultaneous[0]; // if different scheduling wins, reissue safely
   if(winner.status!==200){
     const replacement=await ok(prefix+'pair',ta,{studentId:student});
     const fresh=await rpc('claimPairing',{...tg,token:new URL(replacement.url).searchParams.get('start')});
     assert.equal(fresh.status,200);pairId=fresh.data.pairId;
   } else pairId=winner.data.pairId;
   assert.equal((await rpc('getCabinet',tg)).data.linked,false);
   assert.equal((await rpc('claimPairing',{...tg,token:pairToken})).status,409);
   assert.equal((await rpc('consentPairing',{...stranger,pairId})).status,409);
  });
  await t.test('student explicit consent, owner proof code, no mixed identity/early cabinet access',async()=>{
   assert.equal((await web(prefix+'approve',ta,{pairId,code:'000000'})).status,409);
   const c=await rpc('consentPairing',{...tg,pairId});assert.equal(c.status,200,JSON.stringify(c));code=c.data.code;
   assert.match(code,/^\d{6}$/);assert.equal((await rpc('consentPairing',{...tg,pairId})).data.code,code);
   const p=await ok(prefix+'status?studentId='+student,ta);assert.equal(p.state,'consented');assert.equal(p.displayName,tg.displayName);
   assert.doesNotMatch(JSON.stringify(p),/token_hash|telegram_user_id|123456789|"code"/);
   assert.equal((await web(prefix+'approve',tb,{pairId,code})).status,409);
   assert.equal((await web(prefix+'approve',ta,{pairId,code:code==='000000'?'111111':'000000'})).status,400);
   assert.equal((await rpc('getCabinet',tg)).data.linked,false);
   const two=await Promise.all([web(prefix+'approve',ta,{pairId,code}),web(prefix+'approve',ta,{pairId,code})]);
   assert.deepEqual(two.map(r=>r.status).sort(),[200,409]);
   const linked=(await rpc('getCabinet',tg)).data;assert.equal(linked.linked,true);assert.equal(linked.name,'Synthetic student');
   assert.equal((await rpc('getCabinet',stranger)).data.linked,false);
   assert.equal((await ok(prefix+'status?studentId='+student,ta)).state,'linked');
   assert.equal((await web(prefix+'pair',ta,{studentId:student})).status,409);
   assert.equal((await sql('SELECT COUNT(*) AS n FROM telegram_links').first()).n,1);
  });
  await t.test('assignment/send owner isolation and one-time browser handoff uses exact V2 identity',async()=>{
   assignment=(await ok('/api/teacher/assignments',ta,{studentId:student,lessonId:'lesson-a'})).id;
   secondAssignment=(await ok('/api/teacher/assignments',tb,{studentId:otherStudent,lessonId:'lesson-b'})).id;
   assert.equal((await web(prefix+'send',tb,{assignmentId:assignment})).status,404);
   assert.equal((await ok(prefix+'send',ta,{assignmentId:assignment})).delivered,true);
   const c=(await rpc('getCabinet',tg)).data;
   assert.deepEqual(c.assignments.map(a=>a.id),[assignment]);assert.equal(c.stats.assigned,1);
   assert.equal((await rpc('createWebHandoff',{...stranger,assignmentId:assignment})).status,401);
   assert.equal((await rpc('createWebHandoff',{...tg,assignmentId:secondAssignment})).status,404);
   const h=await rpc('createWebHandoff',{...tg,assignmentId:assignment});assert.equal(h.status,200,JSON.stringify(h));
   const u=new URL(h.data.url);assert.equal(u.search,'');assert.equal(u.origin,'https://synthetic.invalid');assert.match(u.hash,/^#telegram-access=[A-Za-z0-9_-]{43}$/);
   assert.ok(!h.data.url.includes(student));const token=u.hash.split('=')[1];
   const stored=await sql('SELECT token_hash FROM telegram_handoffs WHERE student_id=?',student).first();assert.notEqual(stored.token_hash,token);
   const two=await Promise.all([web('/api/auth/telegram-handoff',null,{token}),web('/api/auth/telegram-handoff',null,{token})]);
   assert.deepEqual(two.map(r=>r.status).sort(),[200,401]);const s=two.find(r=>r.status===200);siteToken=s.data.token;
   assert.equal(s.cache,'no-store');assert.equal(s.data.user.id,student);assert.equal(s.data.targetPath,'/?assignment='+assignment);
   assert.equal((await ok('/api/auth/me',siteToken)).user.id,student);
   assert.equal((await ok('/api/student/assignments/'+assignment,siteToken)).status,'assigned');
   assert.equal((await web('/api/student/assignments/'+secondAssignment,siteToken)).status,404);
  });
  await t.test('update dedup and one hub lease, stale lease cannot overwrite another operation',async()=>{
   const u=await Promise.all([rpc('claimUpdate',{updateId:73}),rpc('claimUpdate',{updateId:73})]);
   assert.deepEqual(u.map(x=>x.status).sort(),['acquired','busy']);const lease=u.find(x=>x.status==='acquired').lease;
   await rpc('finishUpdate',{updateId:73,lease:'a'.repeat(43),success:true});
   assert.equal((await rpc('claimUpdate',{updateId:73})).status,'busy');
   await rpc('finishUpdate',{updateId:73,lease,success:true});
   assert.equal((await rpc('claimUpdate',{updateId:73})).status,'done');
   const expectedLinkId=(await rpc('getCabinet',tg)).data.linkId;
   assert.equal((await rpc('reserveHub',{...tg,expectedLinkId:'stale-link'})).status,401);
   const two=await Promise.all([rpc('reserveHub',{...tg,expectedLinkId}),rpc('reserveHub',{...tg,expectedLinkId})]);
   assert.deepEqual(two.map(r=>r.data.reserved).sort(),[false,true]);const r=two.find(r=>r.data.reserved).data;
   assert.equal(r.hub.message_id,null);assert.equal(r.hub.revision,0);
   const record={...tg,lease:r.lease,expectedMessageId:null,expectedRevision:0,messageId:123,kind:'widget',screen:'home'};
   assert.equal((await rpc('recordHub',{...record,lease:'x'.repeat(43)})).status,409);
   const saved=await rpc('recordHub',record);assert.equal(saved.status,200,JSON.stringify(saved));assert.equal(saved.data.hub.message_id,123);
   assert.equal((await rpc('recordHub',record)).status,409);
   const next=(await rpc('reserveHub',{...tg,expectedLinkId})).data;assert.equal(next.hub.message_id,123);assert.equal(next.hub.revision,1);
   await rpc('recordHub',{...tg,lease:next.lease,release:true});
   assert.equal((await rpc('getCabinet',tg)).data.hub.message_id,123);
   assert.equal((await rpc('reserveHub',stranger)).status,401);
  });
  await t.test('teacher only configure and unlink/reissue revocation; legacy records retained',async()=>{
   assert.equal((await web('/api/owner/telegram/configure',ta,{confirm:true})).status,403);
   assert.equal((await web('/api/owner/telegram/configure',tm,{})).status,400);
   assert.equal((await ok('/api/owner/telegram/configure',tm,{confirm:true})).configured,true);
   const outstanding=await rpc('createWebHandoff',tg);assert.equal(outstanding.status,200);
   const oldToken=new URL(outstanding.data.url).hash.split('=')[1];
   await ok(roster+'/'+student+'/invite',ta,{});
   assert.equal((await rpc('getCabinet',tg)).data.linked,false);
   assert.equal((await web('/api/auth/me',siteToken)).status,401);
   assert.equal((await web('/api/auth/telegram-handoff',null,{token:oldToken})).status,401);
   assert.equal((await ok(prefix+'status?studentId='+student,ta)).state,'revoked');
   assert.equal((await web(prefix+'unlink',tb,{studentId:student})).status,404);
   await ok(prefix+'unlink',ta,{studentId:student});
   assert.equal((await sql('SELECT COUNT(*) AS n FROM telegram_links').first()).n,0);
   assert.equal((await sql('SELECT COUNT(*) AS n FROM student_assignments').first()).n,2);
   assert.equal((await sql('SELECT COUNT(*) AS n FROM managed_students').first()).n,2);
   assert.equal((await rpc('getCabinet',tg)).data.linked,false);
   const p=await ok(prefix+'pair',ta,{studentId:student});assert.match(p.url,/t\.me\/lessonenginebot/);
   // Named RPC is unavailable via an arbitrary public HTTP path.
   assert.equal((await web('/api/telegramBridge/getCabinet',null,tg)).status,404);
  });
 }finally{await mf.dispose();}
});
