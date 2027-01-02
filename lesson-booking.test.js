import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Miniflare} from 'miniflare';
import {signJWT,getManagedStudentJwtSecret,getTelegramBrowserJwtSecret} from './src/api/auth.js';
const secret='synthetic-booking-secret-not-production';
const teacher={id:'usr_booking_teacher',role:'teacher',name:'Teacher'};
const other={id:'usr_other_teacher',role:'teacher',name:'Other'};
const key=()=> 'bkr_'+randomUUID();
const future=new Date(Date.now()+7*86400000);future.setUTCHours(8,0,0,0);future.setUTCDate(future.getUTCDate()+(8-future.getUTCDay())%7);const stamp=future.getTime()/1000;
const teacherPath='/api/teacher/booking',studentPath='/api/student/booking';

test('booking: actual local Worker/D1, multi-choice, isolation, atomic race and safe retries',async t=>{
 const mf=new Miniflare({modules:true,modulesRules:[{type:'ESModule',include:['**/*.js']}],scriptPath:'src/worker.js',modulesRoot:'.',compatibilityDate:'2024-09-23',d1Databases:{DB:'synthetic-lesson-booking'},bindings:{JWT_SECRET:secret,TELEGRAM_ENABLED:'true'},outboundService:()=>{throw Error('No external network in test');}});
 try{
  const db=await mf.getD1Database('DB'),A=await signJWT(teacher,secret),B=await signJWT(other,secret);
  async function route(path,token,body){let r=await mf.dispatchFetch('http://localhost'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','cf-connecting-ip':'192.0.2.91',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,data:await r.json(),cache:r.headers.get('Cache-Control')};}
  async function ok(...args){const r=await route(...args);assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.cache,'no-store');return r.data;}
  const student=async(token,name)=>{const a=await ok('/api/teacher/students',token,{name});const inv=await ok('/api/teacher/students/'+a.id+'/invite',token,{});return {id:a.id,token:(await ok('/api/auth/student-invite',null,{token:inv.token})).token};};
  const sql=(q,...p)=>db.prepare(q).bind(...p);
  await ok('/api/auth/me',A);
  const [a,b,c]=await Promise.all([student(A,'Same'),student(A,'Same'),student(B,'Other student')]);
  let first,second,third,external,requestA,requestB;
  const pub=(token,start,end)=>ok(teacherPath+'/publish',token,{startsAt:start,endsAt:end,timeZone:'UTC'});
  await t.test('role restrictions, bounds, duplicate and overlap publication atomically',async()=>{
   assert.equal((await route(teacherPath,null)).status,403);assert.equal((await route(teacherPath,a.token)).status,403);assert.equal((await route(studentPath,A)).status,401);
   assert.equal((await route(teacherPath+'/publish',A,{startsAt:stamp-8000,endsAt:stamp-4400})).status,400);
   assert.equal((await route(teacherPath+'/publish',A,{startsAt:stamp,endsAt:stamp+600})).status,400);
   first=(await pub(A,stamp,stamp+3000)).id;
   assert.equal((await pub(A,stamp,stamp+3000)).id,first);
   assert.equal((await route(teacherPath+'/publish',A,{startsAt:stamp+1800,endsAt:stamp+5400,timeZone:'UTC'})).status,400);
   second=(await pub(A,stamp+3600,stamp+6600)).id;
   external=(await pub(B,stamp,stamp+3000)).id;
   const pair=await Promise.all([route(teacherPath+'/publish',A,{startsAt:stamp+7200,endsAt:stamp+10200,timeZone:'UTC'}),route(teacherPath+'/publish',A,{startsAt:stamp+7200,endsAt:stamp+10200,timeZone:'UTC'})]);
   assert.deepEqual(pair.map(x=>x.status),[200,200]);assert.equal(pair[0].data.id,pair[1].data.id);third=pair[0].data.id;
   const legacy='bks_'+randomUUID();await sql('INSERT INTO lesson_booking_slots(id,teacher_id,starts_at,ends_at,created_at) VALUES(?,?,?,?,?)',legacy,teacher.id,stamp+12600,stamp+16200,stamp-10).run();
   assert.equal((await route(teacherPath+'/publish',A,{startsAt:stamp+10800,endsAt:stamp+13800,timeZone:'UTC'})).status,409);
   assert.ok((await ok(teacherPath,A)).slots.some(s=>s.id===legacy));await ok(teacherPath+'/close',A,{slotId:legacy});
   assert.equal((await route(teacherPath+'/close',B,{slotId:first})).status,404);
   assert.deepEqual((await ok(studentPath,a.token)).slots.map(s=>s.id),[first,second,third]);
   assert.deepEqual((await ok(studentPath,c.token)).slots.map(s=>s.id),[external]);
   assert.equal((await ok(studentPath,a.token)).nextLesson,null);
  });
  await t.test('multiple choices, private queue, exact request retry, no foreign or malformed choices',async()=>{
   assert.equal((await route(studentPath+'/request',a.token,{slotIds:[external],clientKey:key()})).status,409);
   assert.equal((await route(studentPath+'/request',a.token,{slotIds:[first,first],clientKey:key()})).status,400);
   const k=key(),body={slotIds:[second,first],clientKey:k,studentId:c.id,teacherId:other.id};
   requestA=(await ok(studentPath+'/request',a.token,body)).id;
   const retry=await ok(studentPath+'/request',a.token,{slotIds:[first,second],clientKey:k});assert.equal(retry.id,requestA);assert.equal(retry.reused,true);
   assert.equal((await route(studentPath+'/request',a.token,{slotIds:[second],clientKey:k})).status,409);
   assert.equal((await route(studentPath+'/request',a.token,{slotIds:[second],clientKey:key()})).status,409);
   requestB=(await ok(studentPath+'/request',b.token,{slotIds:[first,third],clientKey:key()})).id;
   assert.equal((await route(studentPath+'/withdraw',a.token,{requestId:requestB})).status,404);
   const viewA=await ok(studentPath,a.token);assert.deepEqual(viewA.requests.map(r=>r.id),[requestA]);assert.equal(viewA.requests[0].choices.length,2);
   assert.doesNotMatch(JSON.stringify(viewA),/teacher_id|student_id|studentName|client_key/);
   const q=await ok(teacherPath,A);assert.equal(q.requests.length,2);assert.equal(q.requests[0].choices.length,2);assert.deepEqual((await ok(teacherPath,B)).requests,[]);
   assert.equal((await route(teacherPath+'/confirm',B,{requestId:requestA,slotId:first})).status,404);
   assert.equal((await route(teacherPath+'/confirm',A,{requestId:requestA,slotId:third})).status,409);
  });
  await t.test('atomic race: competing requests cannot both book same time; loser chooses remaining alternative',async()=>{
   const both=await Promise.all([route(teacherPath+'/confirm',A,{requestId:requestA,slotId:first}),route(teacherPath+'/confirm',A,{requestId:requestB,slotId:first})]);assert.deepEqual(both.map(x=>x.status).sort(),[200,409]);
   const winner=both[0].status===200?a:b,loser=winner===a?b:a,winnerId=winner===a?requestA:requestB,loserId=winner===a?requestB:requestA,alternate=loser===a?second:third;
   const winnerView=await ok(studentPath,winner.token);assert.equal(winnerView.nextLesson.id,first);assert.equal(winnerView.nextLesson.startsAt,stamp);
   assert.equal((await ok(teacherPath+'/confirm',A,{requestId:winnerId,slotId:first})).reused,true);
   const loserView=await ok(studentPath,loser.token);assert.equal(loserView.nextLesson,null);assert.equal(loserView.requests[0].choices.find(s=>s.id===first).available,false);
   assert.equal((await route(teacherPath+'/close',A,{slotId:first})).status,409);
   await ok(teacherPath+'/confirm',A,{requestId:loserId,slotId:alternate});assert.equal((await ok(studentPath,loser.token)).nextLesson.id,alternate);
   assert.equal((await route(studentPath+'/withdraw',winner.token,{requestId:winnerId})).status,409);
   assert.equal((await ok(teacherPath,A)).confirmed.length,2);
   await ok(teacherPath+'/cancel',A,{requestId:winnerId});assert.equal((await ok(studentPath,winner.token)).nextLesson,null);
   assert.equal((await ok(studentPath,winner.token)).slots.some(s=>s.id===first),true);
  });
  await t.test('withdrawal, stale slot, archived session and Telegram origin guard',async()=>{
   const k=key();const r=await ok(studentPath+'/request',a.token,{slotIds:[first],clientKey:k});
   await ok(studentPath+'/withdraw',a.token,{requestId:r.id});assert.equal((await ok(studentPath+'/withdraw',a.token,{requestId:r.id})).success,true);
   await ok(teacherPath+'/close',A,{slotId:first});assert.equal((await route(studentPath+'/request',a.token,{slotIds:[first],clientKey:key()})).status,409);
   const separate=(await pub(A,stamp+14400,stamp+17400)).id;
   const pending=await ok(studentPath+'/request',a.token,{slotIds:[separate],clientKey:key()});
   await ok('/api/teacher/students/'+a.id+'/archive',A,{});
   assert.equal((await route(studentPath,a.token)).status,401);
   assert.equal((await route(teacherPath+'/confirm',A,{requestId:pending.id,slotId:separate})).status,409);
   await ok(teacherPath+'/decline',A,{requestId:pending.id});
   const row=await sql('SELECT session_version,teacher_id FROM managed_students WHERE id=?',b.id).first();
   const link='tgl_'+randomUUID();await sql('INSERT INTO telegram_links(id,student_id,teacher_id,student_version,telegram_user_id,chat_id,display_name,linked_at) VALUES (?,?,?,?,?,?,?,?)',link,b.id,row.teacher_id,row.session_version,'123456','123456','Synthetic',stamp).run();
   const tg=await signJWT({id:b.id,name:'Same',role:'student',managedStudent:true,sessionVersion:row.session_version,telegramOrigin:true,telegramLinkId:link},await getTelegramBrowserJwtSecret({JWT_SECRET:secret}));
   assert.equal((await route(studentPath,tg)).status,200);await sql('DELETE FROM telegram_links WHERE id=?',link).run();assert.equal((await route(studentPath,tg)).status,401);
  });
 }finally{await mf.dispose();}
});

test('booking summary crosses only private named RPC into a signed Telegram Mini App',async()=>{
 const botToken='123456:synthetic_booking_bot_token',webhook='synthetic_webhook_key_no_production',origin='https://lesson-engine-telegram.smyaglikovs.workers.dev',siteOrigin='https://lessons.smyaglikovs.workers.dev';
 const {createHmac}=await import('node:crypto'),tgId=12345678,student={id:tgId,is_bot:false,first_name:'Synthetic'};
 const signed=()=>{const fields={auth_date:String(Math.floor(Date.now()/1000)),query_id:'test-booking',user:JSON.stringify(student)};const data=Object.entries(fields).sort(([a],[b])=>a<b?-1:1).map(([k,v])=>k+'='+v).join('\n');const secret=createHmac('sha256','WebAppData').update(botToken).digest();return new URLSearchParams({...fields,hash:createHmac('sha256',secret).update(data).digest('hex')}).toString();};
 const mf=new Miniflare({workers:[
  {name:'lessons',modules:true,modulesRules:[{type:'ESModule',include:['**/*.js']}],scriptPath:'src/worker-entry.js',modulesRoot:'.',compatibilityDate:'2024-09-23',d1Databases:{DB:'synthetic-booking-bridge'},bindings:{JWT_SECRET:secret,TELEGRAM_ENABLED:'true'},serviceBindings:{TELEGRAM:{name:'bot',entrypoint:'TelegramTransport'}},outboundService:()=>{throw Error('Network forbidden');}},
  {name:'bot',modules:true,modulesRules:[{type:'ESModule',include:['**/*.js']}],scriptPath:'telegram-worker/entry.js',modulesRoot:'.',compatibilityDate:'2024-09-23',bindings:{TELEGRAM_BOT_TOKEN:botToken,TELEGRAM_WEBHOOK_SECRET:webhook},serviceBindings:{LESSON:{name:'lessons',entrypoint:'TelegramBridge'}},outboundService:()=>{throw Error('Network forbidden');}}
 ]});
 try{
  const site=await mf.getWorker('lessons'),bot=await mf.getWorker('bot'),db=await mf.getD1Database('DB','lessons'),token=await signJWT(teacher,secret);
  async function web(path,t,body){let r=await site.fetch(siteOrigin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+t},...(body===undefined?{}:{body:JSON.stringify(body)})});let d=await r.json();assert.equal(r.status,200,JSON.stringify(d));return d;}
  async function mini(init=signed()){const r=await bot.fetch(origin+'/api/mini/cabinet',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({initData:init})});return {status:r.status,data:await r.json()};}
  await web('/api/auth/me',token);const id=(await web('/api/teacher/students',token,{name:'Synthetic'})).id;
  const invite=await web('/api/teacher/students/'+id+'/invite',token,{}),redeem=await site.fetch(siteOrigin+'/api/auth/student-invite',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:invite.token})});const pupilToken=(await redeem.json()).token;assert.ok(pupilToken);
  let row=await db.prepare('SELECT teacher_id,session_version FROM managed_students WHERE id=?').bind(id).first();
  await db.prepare('INSERT INTO telegram_links(id,student_id,teacher_id,student_version,telegram_user_id,chat_id,display_name,linked_at) VALUES (?,?,?,?,?,?,?,?)').bind('tgl_'+randomUUID(),id,row.teacher_id,row.session_version,String(tgId),String(tgId),'Synthetic',stamp).run();
  const slot=(await web(teacherPath+'/publish',token,{startsAt:stamp,endsAt:stamp+3000,timeZone:'UTC'})).id;
  assert.deepEqual((await mini()).data.booking,{nextLesson:null,pending:false});
  const req=(await web(studentPath+'/request',pupilToken,{clientKey:key(),slotIds:[slot]})).id;
  assert.deepEqual((await mini()).data.booking,{nextLesson:null,pending:true});
  await web(teacherPath+'/confirm',token,{requestId:req,slotId:slot});
  const confirmed=await mini();assert.equal(confirmed.status,200);assert.deepEqual(confirmed.data.booking,{nextLesson:{startsAt:stamp,endsAt:stamp+3000},pending:false});assert.doesNotMatch(JSON.stringify(confirmed.data),/usr_managed_|bks_|bkq_|teacher_id|telegram_user_id/);
  assert.equal((await mini(signed()+'x')).status,401);
  await web(teacherPath+'/cancel',token,{requestId:req});assert.equal((await mini()).data.booking.nextLesson,null);
 }finally{await mf.dispose();}
});
