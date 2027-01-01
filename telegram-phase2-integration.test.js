import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,createHash} from 'node:crypto';
import {Miniflare} from 'miniflare';
import {signJWT} from './src/api/auth.js';
import {createVocabPracticeLesson} from './src/frontend/utils/vocabPractice.js';
const secret='synthetic-integration-jwt-secret-only';
const botToken='123456789:synthetic_bot_token_for_integration_only';
const webhookSecret='synthetic_webhook_secret_for_integration_only';
const origin='https://lesson-engine-telegram.smyaglikovs.workers.dev',siteOrigin='https://lessons.smyaglikovs.workers.dev';
const teacher={id:'usr_synthetic_owner',role:'teacher',name:'Teacher'};
const master={id:'master_owner',role:'admin',isMaster:true,name:'Owner'};
const user={id:1234567,is_bot:false,first_name:'Synthetic Learner'},chat={id:user.id,type:'private'};
const compat='2024-09-23';
const signed=()=>{
 const fields={auth_date:String(Math.floor(Date.now()/1000)),query_id:'test-only',user:JSON.stringify(user)};
 const data=Object.entries(fields).sort(([a],[b])=>a<b?-1:1).map(([k,v])=>k+'='+v).join('\n');
 const key=createHmac('sha256','WebAppData').update(botToken).digest();
 return new URLSearchParams({...fields,hash:createHmac('sha256',key).update(data).digest('hex')}).toString();
};
test('real Lesson Engine + actual Telegram Worker + private RPC + shared local D1 integration, no network',async t=>{
 const calls=[];let nextMessage=50,webhookConfigured=false,rejectWidget=false;
 const mockTelegram=async request=>{
  assert.equal(new URL(request.url).origin,'https://api.telegram.org');
  const method=new URL(request.url).pathname.split('/').at(-1);
  let body;
  if(method==='sendPhoto'){
    const form=await request.formData(),photo=form.get('photo');
    assert.equal(photo.type,'image/jpeg');assert.equal(photo.name,'lesson-engine.jpg');
    assert.equal(createHash('sha256').update(Buffer.from(await photo.arrayBuffer())).digest('hex'),'c521629c2de6611ec1973a9d6c789f212341e00cd575a3293b64dc633499eef2');
    body={...Object.fromEntries([...form].filter(([k])=>k!=='photo')),reply_markup:JSON.parse(form.get('reply_markup'))};
  }else body=await request.json();
  calls.push({method,body});
  assert.equal(body.allow_paid_broadcast,undefined);
  if(method==='sendWidget'&&rejectWidget)return Response.json({ok:false,error_code:400,description:'Bad Request: invalid widget HTML synthetic fixture'},{status:400});
  if(method==='sendMessage'||method==='sendWidget'||method==='sendPhoto')return Response.json({ok:true,result:{message_id:++nextMessage}});
  if(method==='getMe')return Response.json({ok:true,result:{id:123456789,is_bot:true,username:'lessonenginebot'}});
  if(method==='setWebhook')webhookConfigured=true;
  if(method==='getWebhookInfo')return Response.json({ok:true,result:{url:webhookConfigured?origin+'/webhook':'',has_custom_certificate:false,max_connections:1,allowed_updates:['message','callback_query','widget_query'],pending_update_count:0}});
  return Response.json({ok:true,result:true});
 };
 const mf=new Miniflare({workers:[
  {name:'lessons',modules:true,modulesRules:[{type:'ESModule',include:['**/*.js']}],scriptPath:'src/worker-entry.js',modulesRoot:'.',
   compatibilityDate:compat,d1Databases:{DB:'synthetic-real-telegram-db'},bindings:{JWT_SECRET:secret,TELEGRAM_ENABLED:'true'},
   serviceBindings:{TELEGRAM:{name:'bot',entrypoint:'TelegramTransport'}},outboundService:()=>{throw Error('Network forbidden');}},
  {name:'bot',modules:true,modulesRules:[{type:'ESModule',include:['**/*.js']}],scriptPath:'telegram-worker/entry.js',modulesRoot:'.',
   compatibilityDate:compat,bindings:{TELEGRAM_BOT_TOKEN:botToken,TELEGRAM_WEBHOOK_SECRET:webhookSecret},
   serviceBindings:{LESSON:{name:'lessons',entrypoint:'TelegramBridge'}},outboundService:mockTelegram}
 ]});
 try{
  const site=await mf.getWorker('lessons'),bot=await mf.getWorker('bot'),db=await mf.getD1Database('DB','lessons');
  const teacherToken=await signJWT(teacher,secret),masterToken=await signJWT(master,secret);
  async function web(path,token,body){
   const r=await site.fetch(siteOrigin+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','cf-connecting-ip':'192.0.2.61',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,data:await r.json()};
  }
  async function botPost(path,body,headers={}){
   const r=await bot.fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
   return {status:r.status,data:await r.json()};
  }
  const webhook=(body,key=webhookSecret)=>botPost('/webhook',body,{'X-Telegram-Bot-Api-Secret-Token':key});
  const message=(id,text)=>({update_id:id,message:{message_id:id,from:user,chat,text}});
  const callback=(id,data,messageId)=>({update_id:id,callback_query:{id:'query-'+id,data,from:user,message:{message_id:messageId,chat}}});
  const widget=(id,data,messageId)=>({update_id:id,widget_query:{id:'widget-'+id,from:user,chat,message_id:messageId,type:{type:'data'},data}});
  const mini=(path,p={})=>botPost('/api/mini/'+path,{initData:signed(),...p});
  const ok=async(...args)=>{const a=await web(...args);assert.equal(a.status,200,JSON.stringify(a.data));return a.data;};
  await ok('/api/auth/me',teacherToken);
  const learner=(await ok('/api/teacher/students',teacherToken,{name:'Synthetic student'})).id;
  const invitation=await ok('/api/teacher/students/'+learner+'/invite',teacherToken,{});
  const directToken=(await ok('/api/auth/student-invite',null,{token:invitation.token})).token;
  await db.prepare('INSERT INTO lessons (id,teacher_id,title,level,data) VALUES (?,?,?,?,?)').bind('lesson-demo',teacher.id,'Synthetic lesson','B1','{"pages":[]}').run();
  const pack=createVocabPracticeLesson('Synthetic Word Lab','B1',[{word:'apple',translation:'яблоко'},{word:'pear',translation:'груша'},{word:'plum',translation:'слива'}]);
  await db.prepare('INSERT INTO lessons (id,teacher_id,title,level,data) VALUES (?,?,?,?,?)').bind(pack.id,teacher.id,pack.title,pack.level,JSON.stringify(pack)).run();
  const assignment=(await ok('/api/teacher/assignments',teacherToken,{studentId:learner,lessonId:'lesson-demo'})).id;
  const collection=(await ok('/api/teacher/telegram/collections',teacherToken,{studentId:learner,lessonId:pack.id})).collection;
  let siteToken,hubId;
  await t.test('owner config via private service, secret gate, one explicit student consent creates one pinned widget without any teacher approval',async()=>{
   assert.equal((await web('/api/owner/telegram/configure',teacherToken,{confirm:true})).status,403);
   assert.equal((await ok('/api/owner/telegram/configure',masterToken,{confirm:true})).configured,true);
   const set=calls.find(c=>c.method==='setWebhook').body;assert.equal(set.url,origin+'/webhook');assert.equal(set.secret_token,webhookSecret);assert.deepEqual(set.allowed_updates,['message','callback_query','widget_query']);
   const p=await ok('/api/teacher/telegram/pair',teacherToken,{studentId:learner});
   const token=new URL(p.url).searchParams.get('start');
   assert.equal((await webhook(message(1,'/start '+token),'wrong')).status,403);
   assert.equal((await webhook(message(1,'/start '+token))).status,200);
   const prompt=calls.find(c=>c.method==='sendMessage');assert.ok(prompt);
   const action=prompt.body.reply_markup.inline_keyboard[0][0].callback_data;assert.match(action,/^pair:tgp_/);assert.equal(prompt.body.reply_markup.inline_keyboard[0][0].text,'Подключить');
   const before=await mini('cabinet');assert.equal(before.status,200);assert.equal(before.data.linked,false);assert.deepEqual(before.data.assignments,[]);
   assert.equal((await webhook(callback(2,action,51))).status,200);
   const doneMessage=calls.filter(c=>c.method==='editMessageText').at(-1);assert.ok(doneMessage);
   assert.match(doneMessage.body.text,/Telegram подключён/);assert.doesNotMatch(doneMessage.body.text,/\b\d{6}\b/);
   const status=await ok('/api/teacher/telegram/status?studentId='+learner,teacherToken);assert.equal(status.state,'linked');
   assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM telegram_pairings WHERE student_id=?').bind(learner).first()).n,0);
   assert.equal((await mini('cabinet')).data.linked,true);
   assert.equal(calls.filter(c=>c.method==='sendWidget').length,1);assert.equal(calls.filter(c=>c.method==='pinChatMessage').length,1);
   const row=await db.prepare('SELECT message_id,revision FROM telegram_hubs').first();hubId=row.message_id;assert.equal(hubId,52);
   const w=calls.find(c=>c.method==='sendWidget').body;assert.equal(w.protect_content,true);assert.equal(w.is_shared,false);assert.equal(w.public_data,undefined);assert.ok(new TextEncoder().encode(w.chat_data).length<=1024);
   assert.doesNotMatch(JSON.stringify(w.chat_data),/usr_managed_|telegram-access|1234567/);
  });
  await t.test('repeat update and teacher send edit the same widget; unauthorized stale message denied; Mini App shows only own data',async()=>{
   assert.equal((await webhook(message(3,'/menu'))).status,200);
   assert.equal((await webhook(message(3,'/menu'))).status,200);
   assert.equal((await ok('/api/teacher/telegram/send',teacherToken,{assignmentId:assignment})).delivered,true);
   assert.equal(calls.filter(c=>c.method==='sendWidget').length,1);
   assert.equal((await webhook(widget(4,'nav:assign',hubId))).status,200);
   const edits=calls.filter(c=>c.method==='editMessageWidgetData');assert.ok(edits.length>=3);assert.ok(edits.every(c=>c.body.message_id===hubId));
   const last=edits.at(-1);assert.equal(JSON.parse(last.body.chat_data).s,'assign');
   const count=edits.length;await webhook(widget(5,'nav:home',hubId-1));assert.equal(calls.filter(c=>c.method==='editMessageWidgetData').length,count);
   const cabinet=await mini('cabinet');assert.equal(cabinet.status,200);assert.equal(cabinet.data.linked,true);assert.deepEqual(cabinet.data.assignments.map(a=>a.id),[assignment]);assert.deepEqual(cabinet.data.collections.map(c=>c.id),[collection.id]);assert.doesNotMatch(JSON.stringify(cabinet.data),/usr_managed_|telegram_user_id/);
  });
  await t.test('actual Mini App signed handoff consumed once; shared persistent Word Lab progress across browser and Telegram',async()=>{
   const r=await mini('handoff',{assignmentId:assignment});assert.equal(r.status,200,JSON.stringify(r.data));const token=new URL(r.data.url).hash.split('=')[1];assert.match(token,/^[A-Za-z0-9_-]{43}$/);
   const session=await ok('/api/auth/telegram-handoff',null,{token});siteToken=session.token;assert.equal(session.user.id,learner);assert.equal(session.targetPath,'/?assignment='+assignment);
   assert.equal((await web('/api/auth/telegram-handoff',null,{token})).status,401);
   assert.equal((await ok('/api/student/assignments/'+assignment,siteToken)).status,'assigned');
   const start=await mini('vocab/start',{collectionId:collection.id});assert.equal(start.status,200,JSON.stringify(start.data));const s=start.data.session;assert.ok(s.question);assert.equal(s.question.expected,undefined);assert.equal(s.question.correctOption,undefined);
   const payload={collectionId:collection.id,sessionId:s.id,questionId:s.question.id,revision:s.revision,skipped:true};
   const result=await mini('vocab/answer',payload);assert.equal(result.status,200,JSON.stringify(result.data));assert.equal(result.data.session.revision,s.revision+1);
   assert.equal((await mini('vocab/answer',payload)).status,409);
   const list=await ok('/api/student/vocab-collections',siteToken);assert.equal(list.collections[0].progress.skipped,1);
   assert.equal((await ok('/api/student/vocab-collections/'+collection.id+'/start',siteToken,{})).session.revision,s.revision+1);
   assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM homework_submissions').first()).n,0);
  });
  await t.test('revocation blocks previously signed Telegram Mini App and handoff, assignment stays intact',async()=>{
   const pending=await mini('handoff');assert.equal(pending.status,200);
   await ok('/api/student/telegram/unlink',siteToken,{});
   assert.equal((await mini('cabinet')).data.linked,false);
   assert.equal((await mini('vocab/start',{collectionId:collection.id})).status,403);
   assert.equal((await web('/api/auth/telegram-handoff',null,{token:new URL(pending.data.url).hash.split('=')[1]})).status,401);
   assert.equal((await web('/api/auth/me',siteToken)).status,401);
   assert.equal((await web('/api/student/assignments/'+assignment,siteToken)).status,401);
   assert.equal((await web('/api/student/vocab-collections',siteToken)).status,401);
   assert.equal((await ok('/api/auth/me',directToken)).user.id,learner);
   assert.equal((await ok('/api/student/assignments/'+assignment,directToken)).status,'assigned');
   assert.equal((await ok('/api/student/vocab-collections',directToken)).collections[0].progress.skipped,1);
   assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM telegram_links').first()).n,0);
  });
  await t.test('definite widget rejection sends one exact multipart photo, updates caption, migrates legacy text once',async()=>{
   rejectWidget=true;
   const p=await ok('/api/teacher/telegram/pair',teacherToken,{studentId:learner});
   assert.equal((await webhook(message(111,'/start '+new URL(p.url).searchParams.get('start')))).status,200);
   const prompt=calls.filter(c=>c.method==='sendMessage').at(-1),promptId=nextMessage,action=prompt.body.reply_markup.inline_keyboard[0][0].callback_data;
   assert.equal((await webhook(callback(112,action,promptId))).status,200);
   const photoCalls=()=>calls.filter(c=>c.method==='sendPhoto');
   assert.equal(photoCalls().length,1);const photo=photoCalls()[0].body;
   assert.equal(photo.protect_content,'true');assert.equal(photo.disable_notification,'true');
   assert.match(photo.caption,/^Привет, Synthetic student!/);assert.doesNotMatch(photo.caption,/Lesson Engine · личный кабинет/);assert.match(photo.caption,/Твои задания: 1/);assert.match(photo.caption,/Коллекции для тренировки: 1/);assert.ok(photo.reply_markup.inline_keyboard.flat().some(b=>b.style==='success'&&b.text==='Открыть кабинет'));
   const first=await db.prepare('SELECT message_id,kind FROM telegram_hubs').first();assert.equal(first.kind,'photo');
   const pinsBefore=calls.filter(c=>c.method==='pinChatMessage').length;
   await webhook(message(113,'/menu'));await webhook(callback(114,'nav:assign',first.message_id));
   assert.equal(photoCalls().length,1);assert.equal(calls.filter(c=>c.method==='pinChatMessage').length,pinsBefore);
   const edits=calls.filter(c=>c.method==='editMessageCaption');assert.ok(edits.length>=2);assert.equal(edits.at(-1).body.message_id,first.message_id);
   // Exact static known legacy DB state as installed before this release.
   await db.prepare("UPDATE telegram_hubs SET kind='text' WHERE message_id=?").bind(first.message_id).run();
   await webhook(message(115,'/menu'));
   const second=await db.prepare('SELECT message_id,kind FROM telegram_hubs').first();assert.equal(second.kind,'photo');assert.notEqual(second.message_id,first.message_id);
   assert.equal(photoCalls().length,2);assert.equal(calls.filter(c=>c.method==='pinChatMessage').length,pinsBefore+1);
   assert.ok(calls.some(c=>c.method==='unpinChatMessage'&&c.body.message_id===first.message_id));
   await webhook(message(116,'/menu'));assert.equal(photoCalls().length,2);assert.equal(calls.filter(c=>c.method==='pinChatMessage').length,pinsBefore+1);
  });
 }finally{await mf.dispose();}
});
test('bridge release defaults disabled; existing website auth remains available',async()=>{
 const mf=new Miniflare({modules:true,modulesRules:[{type:'ESModule',include:['**/*.js']}],scriptPath:'src/worker-entry.js',modulesRoot:'.',compatibilityDate:compat,d1Databases:{DB:'synthetic-disabled-db'},bindings:{JWT_SECRET:secret,TELEGRAM_ENABLED:'false'},outboundService:()=>{throw Error('Network forbidden');}});
 try{
  const token=await signJWT(teacher,secret),headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
  const r=await mf.dispatchFetch('https://synthetic.invalid/api/auth/me',{headers});assert.equal(r.status,200);assert.equal((await r.json()).features.telegram,false);
  const before=await mf.dispatchFetch('https://synthetic.invalid/api/teacher/students',{headers,method:'POST',body:'{"name":"Existing flow"}'});assert.equal(before.status,200);
  const disabled=await mf.dispatchFetch('https://synthetic.invalid/api/teacher/telegram/pair',{headers,method:'POST',body:'{}'});assert.equal(disabled.status,503);assert.equal((await disabled.json()).code,'feature_disabled');
 }finally{await mf.dispose();}
});
