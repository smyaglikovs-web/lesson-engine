import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {createTransport,configureWebhook,refreshStudent,revokeHub,stateData,telegramCall} from './telegram-worker/transport.js';
import {verifyInitData} from './telegram-worker/auth.js';
import {widgetHtml} from './telegram-worker/widget-template.js';
import {miniHtml} from './telegram-worker/mini-template.js';
const token='123456789:synthetic_bot_token_for_offline_tests_only',secret='synthetic_webhook_secret_for_transport_tests_only';
const origin='https://lesson-engine-telegram.smyaglikovs.workers.dev';
const A='asn_12345678-1234-1234-1234-123456789012',C='tvc_12345678-1234-1234-1234-123456789012',S='tvs_12345678-1234-1234-1234-123456789012';
const handoff='https://lessons.smyaglikovs.workers.dev/#telegram-access='+'A'.repeat(43);
const pair='tgp_12345678-1234-1234-1234-123456789012';
const user={id:1234567,is_bot:false,first_name:'Test Learner'},chat={id:user.id,type:'private'};
const ok=data=>({status:200,data:{success:true,...data}});
function signedInitData(stamp=Math.floor(Date.now()/1000),u=user,extra={}){
 const pairs={auth_date:String(stamp),query_id:'test',user:JSON.stringify(u),...extra};
 const check=Object.entries(pairs).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>`${k}=${v}`).join('\n');
 const key=createHmac('sha256','WebAppData').update(token).digest();
 return new URLSearchParams({...pairs,hash:createHmac('sha256',key).update(check).digest('hex')}).toString();
}
const question={id:'1:w-1:recognize',wordId:'w-1',mode:'recognize',prompt:'apple',options:[{id:'o-1',label:'яблоко'},{id:'o-2',label:'груша'}],expected:['hidden'],correctOption:'o-1'};
function fixture(){
 let hub=null,rev=0,lease=null,next=100,linked=true,pending=false,consented=false,questionData=question,sessionRevision=0;
 let nextEditMissing=false,nextSendFailure=false,nextSendRejected=false,nextPhotoRejected=false,nextPhotoFailure=false;const updates=new Set(),calls=[],rpc=[],claimed=new Set();
 const collection={id:C,title:'Food',level:'A2',word_count:10,status:'in_progress',progress:{correct:2,incorrect:1,answered:3}};
 const result=()=>ok({collection,session:{id:S,revision:sessionRevision,question:questionData,summary:{roundNumber:1,roundCount:2,total:5,answered:sessionRevision},finished:false,canAdvance:false,canReview:false,seed:'private seed'},student_id:'private student id'});
 const LESSON={
  async claimUpdate(p){rpc.push(['claimUpdate',p]);if(updates.has(p.updateId))return {status:'done'};if(claimed.has(p.updateId))return {status:'busy'};claimed.add(p.updateId);return {status:'acquired',lease:'update-lease-'+p.updateId};},
  async finishUpdate(p){rpc.push(['finishUpdate',p]);assert.equal(p.lease,'update-lease-'+p.updateId);claimed.delete(p.updateId);if(p.success)updates.add(p.updateId);return {status:'done'};},
  async getCabinet(p){rpc.push(['getCabinet',p]);if(p.telegramUserId!==String(user.id)||p.chatId!==String(user.id))return ok({linked:false});return ok({linked,pending,...(pending?{pairId:pair,consented,approvalMode:'auto'}:{}),...(linked?{linkId:'internal-link-a',mediaPanels:true,name:'Learner',assignments:[{id:A,title:'An assigned lesson',level:'B1',status:'assigned'},{id:'asn_closed',title:'Completed',status:'submitted'}],collections:[collection],stats:{assigned:2,submitted:1},hub,telegram_user_id:'never-disclose',student_id:'private student id'}:{})});},
  async reserveHub(p){rpc.push(['reserveHub',p]);if(lease)return ok({reserved:false,hub});lease='test-reservation';return ok({reserved:true,lease,hub});},
  async recordHub(p){rpc.push(['recordHub',p]);assert.equal(p.lease,lease);lease=null;if(p.release)return ok({});assert.equal(p.expectedMessageId,hub?.message_id??null);assert.equal(p.expectedRevision,hub?.revision??0);hub={message_id:p.messageId,kind:p.kind,screen:p.screen,revision:++rev};return ok({hub});},
  async claimPairing(p){rpc.push(['claimPairing',p]);linked=false;pending=true;return ok({pairId:pair,approvalMode:'auto'});},
  async consentPairing(p){rpc.push(['consentPairing',p]);consented=true;pending=false;linked=true;return ok({linked:true,linkId:'internal-link-a'});},
  async createWebHandoff(p){rpc.push(['createWebHandoff',p]);return ok({url:handoff,expiresAt:100});},
  async getOrStartVocab(p){rpc.push(['getOrStartVocab',p]);return result();},
  async answerVocab(p){rpc.push(['answerVocab',p]);assert.equal(p.revision,sessionRevision);assert.equal(p.questionId,questionData.id);sessionRevision++;questionData={...question,id:'1:w-2:recognize',prompt:'pear'};return {status:200,data:{...result().data,feedback:{correct:true,word:'apple',translation:'яблоко',expected:['яблоко']}}};},
  async advanceVocab(p){rpc.push(['advanceVocab',p]);return result();},
  async unlinkTelegram(p){rpc.push(['unlinkTelegram',p]);linked=false;pending=false;hub=null;return ok({unlinked:true});}
 };
 const env={TELEGRAM_BOT_TOKEN:token,TELEGRAM_WEBHOOK_SECRET:secret,LESSON};
 const fetcher=async(url,opts)=>{
  assert.equal(new URL(url).origin,'https://api.telegram.org');assert.equal(opts.redirect,'manual');
  const method=String(url).split('/').at(-1);let body;
  if(method==='sendPhoto'){assert.ok(opts.body instanceof FormData);assert.equal(opts.headers,undefined);const wire=new Request(url,{method:'POST',body:opts.body});assert.match(wire.headers.get('Content-Type'),/^multipart\/form-data; boundary=/);const form=await wire.formData(),photo=form.get('photo');assert.equal(photo.type,'image/jpeg');assert.equal(photo.name,'lesson-engine.jpg');body={...Object.fromEntries(form),photo:Buffer.from(await photo.arrayBuffer()),reply_markup:JSON.parse(form.get('reply_markup'))};assert.equal(body.disable_notification,'true');assert.equal(body.protect_content,'true');}
  else body=JSON.parse(opts.body);calls.push({method,body});assert.equal(body.allow_paid_broadcast,undefined);
  if(method==='sendWidget'&&nextSendFailure){nextSendFailure=false;throw Error('uncertain');}
  if(method==='sendWidget'&&nextSendRejected){nextSendRejected=false;return Response.json({ok:false,error_code:400,description:'Bad Request: widget rejected'},{status:400});}
  if(method==='sendPhoto'&&nextPhotoRejected){nextPhotoRejected=false;return Response.json({ok:false,error_code:400,description:'Bad Request: photo rejected'},{status:400});}
  if(method==='sendPhoto'&&nextPhotoFailure){nextPhotoFailure=false;throw Error('uncertain');}
  if((method==='editMessageWidgetData'||method==='editMessageText'||method==='editMessageCaption')&&nextEditMissing){nextEditMissing=false;return Response.json({ok:false,error_code:400,description:'Bad Request: message to edit not found'},{status:400});}
  if(method==='sendWidget'||method==='sendMessage'||method==='sendPhoto')return Response.json({ok:true,result:{message_id:++next}});
  if(method==='getMe')return Response.json({ok:true,result:{id:123456789,is_bot:true,username:'lessonenginebot'}});
  if(method==='getWebhookInfo')return Response.json({ok:true,result:{url:origin+'/webhook',allowed_updates:['widget_query','message','callback_query'],max_connections:1,has_custom_certificate:false,pending_update_count:0}});
  return Response.json({ok:true,result:true});
 };
 const worker=createTransport(fetcher);
 const post=(path,p,headers={})=>worker.fetch(new Request(origin+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(p)}),env);
 const webhook=(p,auth=secret)=>post('/webhook',p,{'X-Telegram-Bot-Api-Secret-Token':auth});
 const message=(id,text='/menu')=>({update_id:id,message:{message_id:id,from:user,chat,text}});
 const widget=(id,data,messageId=hub?.message_id)=>({update_id:id,widget_query:{id:'query-'+id,from:user,chat,message_id:messageId,type:{type:'data'},data}});
 const callback=(id,data,messageId=hub?.message_id)=>({update_id:id,callback_query:{id:'callback-'+id,from:user,message:{message_id:messageId,chat},data}});
 return {env,fetcher,worker,calls,rpc,post,webhook,message,widget,callback,hub:()=>hub,seedLegacyText:()=>{hub={message_id:++next,kind:'text',screen:'home',revision:++rev};},failSend:()=>{nextSendFailure=true;},rejectSend:()=>{nextSendRejected=true;},rejectPhoto:()=>{nextPhotoRejected=true;},failPhoto:()=>{nextPhotoFailure=true;},missingEdit:()=>{nextEditMissing=true;},unlink:()=>{linked=false;},setQuestion:q=>{questionData=q;},counts:method=>calls.filter(c=>c.method===method).length};
}
test('templates match raw HTML, Widget meets documented byte and compression limits; no provider credentials',()=>{
 assert.equal(widgetHtml,readFileSync(new URL('./telegram-worker/widget.html',import.meta.url),'utf8'));assert.equal(miniHtml,readFileSync(new URL('./telegram-worker/mini.html',import.meta.url),'utf8'));
 assert.ok(Buffer.byteLength(widgetHtml)<=32768);assert.ok(deflateSync(widgetHtml,{level:9}).length<=4096);assert.doesNotMatch(widgetHtml,/\bfetch\(|<script\s+src=/);assert.doesNotMatch(miniHtml,/initDataUnsafe|localStorage|api\.telegram\.org\/bot/);
 const huge={s:'assign',items:Array.from({length:3},()=>({t:'😀'.repeat(500),k:A}))};assert.ok(Buffer.byteLength(stateData(huge))<=1024);assert.doesNotThrow(()=>JSON.parse(stateData(huge)));
});
test('Mini App HMAC rejects tampering, duplicate keys, stale/future age, wrong user',async()=>{
 const raw=signedInitData();assert.deepEqual(await verifyInitData(raw,token),{telegramUserId:String(user.id),chatId:String(user.id)});
 for(const val of [raw.replace('Test+Learner','Other+Learner'),raw+'&user='+encodeURIComponent(JSON.stringify(user)),raw+'&hash=0',signedInitData(Math.floor(Date.now()/1000)-901),signedInitData(Math.floor(Date.now()/1000)+31),signedInitData(undefined,{id:-1}),signedInitData(undefined,{id:user.id,is_bot:true})])assert.equal(await verifyInitData(val,token),null);
 assert.equal(await verifyInitData(raw,'123:other_valid_but_wrong_token_123456'),null);
});
test('webhook secret, private group gate, callback limits and dedupe are enforced before bridge',async()=>{
 const f=fixture();assert.equal((await f.webhook(f.message(1),'wrong')).status,403);assert.equal(f.rpc.length,0);
 const group=f.message(2);group.message.chat={id:-123,type:'group'};assert.equal((await f.webhook(group)).status,200);assert.equal(f.rpc.length,0);
 const hold=await f.env.LESSON.claimUpdate({updateId:'9'});assert.equal(hold.status,'acquired');
 assert.equal((await f.webhook(f.message(9))).status,503);
 await f.env.LESSON.finishUpdate({updateId:'9',lease:hold.lease,success:false});
 assert.equal((await f.webhook(f.message(3))).status,200);assert.equal(f.counts('sendWidget'),1);assert.equal(f.counts('pinChatMessage'),1);
 assert.equal((await f.webhook(f.message(3))).status,200);assert.equal(f.counts('sendWidget'),1);
 assert.equal((await f.webhook(f.message(4))).status,200);assert.equal(f.counts('sendWidget'),1);assert.equal(f.counts('editMessageWidgetData'),1);
 assert.doesNotMatch(JSON.stringify(f.calls.find(c=>c.method==='sendWidget').body.chat_data),/private student|never-disclose|1234567|telegram-access/);
});
test('pairing requires explicit consent, verified Telegram profile and automatic link without code',async()=>{
 const f=fixture(),t='a'.repeat(43);await f.webhook(f.message(11,'/start '+t));assert.equal(f.counts('sendWidget'),0);assert.equal(f.counts('sendMessage'),1);
 const p=f.calls[0].body;assert.equal(p.reply_markup.inline_keyboard[0][0].callback_data,'pair:'+pair);assert.equal(p.reply_markup.inline_keyboard[0][0].text,'Подключить');assert.doesNotMatch(JSON.stringify(p),new RegExp(t));assert.match(p.text,/добровольно.*18 лет/s);assert.match(p.text,/\/unlink/);
 assert.ok(f.rpc.some(([m,a])=>m==='claimPairing'&&a.token===t&&a.approvalMode==='auto'&&a.username===undefined));const cb=f.callback(12,'pair:'+pair,101);cb.callback_query.from={...user,first_name:'Test\u0000Learner',last_name:'\u202e',username:'learner_123'};await f.webhook(cb);assert.equal(f.counts('answerCallbackQuery'),1);
 assert.deepEqual(f.rpc.find(([name])=>name==='consentPairing')[1],{telegramUserId:String(user.id),chatId:String(user.id),pairId:pair,approvalMode:'auto'});
 assert.match(f.calls.find(x=>x.method==='editMessageText').body.text,/Telegram подключён/);assert.doesNotMatch(f.calls.find(x=>x.method==='editMessageText').body.text,/код|123456/);assert.equal(f.counts('sendWidget'),1);assert.equal(f.counts('pinChatMessage'),1);
 await f.webhook(f.message(13,'/menu'));assert.equal(f.calls.at(-1).method,'editMessageWidgetData');assert.equal(f.counts('sendWidget'),1);
 const race=fixture();await race.webhook(race.message(16,'/start '+t));race.env.LESSON.consentPairing=async()=>ok({linked:true,linkId:'internal-link-a'});await race.webhook(race.callback(17,'pair:'+pair,101));assert.equal(race.counts('sendWidget'),0);assert.match(race.calls.at(-1).body.text,/Не удалось открыть кабинет/);
 const legacy=fixture();await legacy.webhook(legacy.message(14,'/start '+t));legacy.env.LESSON.consentPairing=async args=>{assert.equal(args.username,undefined);return ok({code:'123456'});};const old=legacy.callback(15,'pair:'+pair,101);old.callback_query.from={...user,username:'bad@name'};await legacy.webhook(old);assert.match(legacy.calls.at(-1).body.text,/123456/);
});
test('Widget navigation answers before edit, only current message valid, handoff URL ephemeral',async()=>{
 const f=fixture();await f.webhook(f.message(21));const id=f.hub().message_id;
 await f.webhook(f.widget(22,'nav:assign',id));const commands=f.calls.slice(-2).map(x=>x.method);assert.deepEqual(commands,['answerWidgetQuery','editMessageWidgetData']);
 const panel=JSON.parse(f.calls.at(-1).body.chat_data);assert.equal(panel.s,'assign');assert.equal(panel.items.length,2);
 const before=f.counts('editMessageWidgetData');await f.webhook(f.widget(23,'open:'+A,id));assert.equal(f.counts('editMessageWidgetData'),before);assert.equal(JSON.parse(f.calls.at(-1).body.data).link,handoff);
 await f.webhook(f.widget(24,'nav:home',id-1));assert.equal(f.counts('editMessageWidgetData'),before);assert.match(JSON.parse(f.calls.at(-1).body.data).error,/недоступен|menu/);
});
test('Widget quick vocabulary checks question revision and routes non-choice/listen to Mini App',async()=>{
 const f=fixture();await f.webhook(f.message(31));await f.webhook(f.widget(32,'card:'+C));const card=JSON.parse(f.calls.at(-1).body.chat_data).card;
 assert.equal(card.options.length,2);assert.ok(Buffer.byteLength('ans:'+card.k+':0')<=64);assert.doesNotMatch(JSON.stringify(card),/hidden|private seed/);
 await f.webhook(f.widget(33,'ans:'+card.k+':0'));assert.equal(f.rpc.filter(([m])=>m==='answerVocab').length,1);
 await f.webhook(f.widget(34,'ans:'+card.k+':0'));assert.equal(f.rpc.filter(([m])=>m==='answerVocab').length,1);
 f.setQuestion({...question,mode:'listen',audioText:'apple'});await f.webhook(f.widget(35,'card:'+C));assert.equal(JSON.parse(f.calls.at(-1).body.chat_data).card.miniOnly,true);
});
test('one hub lease serializes sends; definite missing replacement; ambiguous send never retries/falls back; explicit rejection may fallback',async()=>{
 const f=fixture();await Promise.all([f.webhook(f.message(41)),f.webhook(f.message(42))]);assert.equal(f.counts('sendWidget'),1);const old=f.hub().message_id;
 f.missingEdit();await f.webhook(f.message(43));assert.equal(f.counts('sendWidget'),2);assert.notEqual(f.hub().message_id,old);
 const u=fixture();u.failSend();await u.webhook(u.message(44));await u.webhook(u.message(44));assert.equal(u.counts('sendWidget'),1);assert.equal(u.counts('sendMessage'),0);
 const n=fixture();n.rejectSend();await n.webhook(n.message(45));assert.equal(n.counts('sendWidget'),1);assert.equal(n.counts('sendPhoto'),1);assert.equal(n.counts('sendMessage'),0);assert.equal(n.hub().kind,'photo');await n.webhook(n.message(46));assert.equal(n.counts('editMessageCaption'),1);
});
test('Mini App API verifies signed identity, rejects cross-user assignments/collections, sanitizes output and private handoff',async()=>{
 const f=fixture(),initData=signedInitData();
 const r=await f.post('/api/mini/cabinet',{initData,telegramUserId:'999'});assert.equal(r.status,200);const data=await r.json();assert.equal(data.linked,true);assert.doesNotMatch(JSON.stringify(data),/never-disclose|private student id|hub/);
 assert.equal((await f.post('/api/mini/cabinet',{initDataUnsafe:user})).status,401);
 assert.equal((await f.post('/api/mini/cabinet',{initData},{Origin:'https://example.invalid'})).status,403);
 assert.equal((await f.post('/api/mini/handoff',{initData,assignmentId:'asn_other'})).status,404);assert.equal((await f.post('/api/mini/vocab/start',{initData,collectionId:'tvc_other'})).status,404);
 const h=await f.post('/api/mini/handoff',{initData,assignmentId:A});assert.equal(h.status,200);assert.equal((await h.json()).url,handoff);
 const q=await f.post('/api/mini/vocab/start',{initData,collectionId:C});assert.equal(q.status,200);const body=await q.json();assert.equal(body.session.question.id,question.id);assert.doesNotMatch(JSON.stringify(body),/correctOption|hidden|private seed|private student/);
 const a=await f.post('/api/mini/vocab/answer',{initData,collectionId:C,sessionId:S,revision:0,questionId:question.id,answer:'o-1'});assert.equal(a.status,200);assert.equal((await a.json()).feedback.correct,true);
 const stranger=await f.post('/api/mini/cabinet',{initData:signedInitData(undefined,{id:100000,is_bot:false})});assert.equal((await stranger.json()).linked,false);
});
test('configureWebhook is private RPC only, verified own bot, no token leak, redirects fail closed',async()=>{
 const f=fixture();assert.equal((await f.post('/api/setup',{})).status,404);assert.equal(f.calls.length,0);
 const result=await configureWebhook(f.env,f.fetcher);assert.equal(result.status,200);assert.doesNotMatch(JSON.stringify(result),/synthetic_|123456789/);
 assert.deepEqual(f.calls.map(x=>x.method),['getMe','getWebhookInfo','setWebhook','getWebhookInfo','setChatMenuButton']);assert.equal(f.calls[2].body.secret_token,secret);assert.equal(f.calls[2].body.drop_pending_updates,false);
 const bad=await configureWebhook(f.env,async()=>Response.json({ok:true,result:{id:123456789,is_bot:true,username:'someotherbot'}}));assert.equal(bad.status,403);
 const redirect=await telegramCall(f.env,'getMe',{},async()=>new Response('no',{status:302,headers:{Location:'https://example.invalid'}}));assert.equal(redirect.kind,'redirect');assert.equal(redirect.definite,false);
 const refresh=await refreshStudent(f.env,{telegramUserId:String(user.id),chatId:String(user.id)},f.fetcher);assert.equal(refresh.status,200);assert.equal(f.counts('sendWidget'),1);
});

test('actual workerd loads named TelegramTransport/TelegramBridge RPC and intercepts all outbound Telegram calls',async()=>{
 const {Miniflare}=await import('miniflare');
 const modules=['entry.js','transport.js','auth.js','widget-template.js','mini-template.js','banner.js'].map(path=>({type:'ESModule',path,contents:readFileSync(new URL('./telegram-worker/'+path,import.meta.url),'utf8')}));
 const compat=readFileSync(new URL('./wrangler.telegram.toml',import.meta.url),'utf8').match(/^compatibility_date\s*=\s*"([^"\n]+)"/m)[1];
 const calls=[];
 const bridgeSource=`import {WorkerEntrypoint} from 'cloudflare:workers';
 const response=x=>({status:200,data:{success:true,...x}});let hub=null,lease=null;
 export default {async fetch(request,env){const method=new URL(request.url).pathname;if(method==='/refresh')return Response.json(await env.BOT.refreshStudent({telegramUserId:'${user.id}',chatId:'${user.id}'}));return new Response('Not found',{status:404});}};
 export class TelegramBridge extends WorkerEntrypoint {
  async claimUpdate(p){return {status:'acquired',lease:'lease-update-'+p.updateId};}
  async finishUpdate(p){if(p.lease!=='lease-update-'+p.updateId)throw Error('wrong lease');return {status:'done'};}
  async getCabinet(p){return response({linked:p.telegramUserId==='${user.id}'&&p.chatId==='${user.id}',name:'Fixture',linkId:'internal-link-a',assignments:[],collections:[],stats:{assigned:0,submitted:0},hub});}
  async reserveHub(){if(lease)return response({reserved:false,hub});lease='lease-hub';return response({reserved:true,lease,hub});}
  async recordHub(p){if(p.lease!==lease)throw Error('wrong lease');lease=null;if(!p.release)hub={message_id:p.messageId,kind:p.kind,screen:p.screen,revision:(hub?.revision||0)+1};return response({hub});}
 }`;
 const mf=new Miniflare({workers:[{name:'telegram-fixture',modules,compatibilityDate:compat,serviceBindings:{LESSON:{name:'lesson-fixture',entrypoint:'TelegramBridge'}},bindings:{TELEGRAM_BOT_TOKEN:token,TELEGRAM_WEBHOOK_SECRET:secret},outboundService:async request=>{const method=new URL(request.url).pathname.split('/').at(-1);calls.push({method,body:await request.json()});return Response.json({ok:true,result:method==='sendWidget'?{message_id:123}:true});}},{name:'lesson-fixture',modules:[{type:'ESModule',path:'bridge.js',contents:bridgeSource}],compatibilityDate:compat,serviceBindings:{BOT:{name:'telegram-fixture',entrypoint:'TelegramTransport'}}}]});
 try{
  const r=await mf.dispatchFetch(origin+'/api/mini/cabinet',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({initData:signedInitData()})});assert.equal(r.status,200);assert.equal((await r.json()).name,'Fixture');
  const w=await mf.dispatchFetch(origin+'/webhook',{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':secret},body:JSON.stringify({update_id:456,message:{message_id:1,from:user,chat,text:'/menu'}})});assert.equal(w.status,200);assert.deepEqual(calls.map(x=>x.method),['sendWidget','pinChatMessage']);
  const lesson=await mf.getWorker('lesson-fixture');const refreshed=await (await lesson.fetch('https://synthetic.invalid/refresh')).json();assert.equal(refreshed.status,200);assert.equal(calls.at(-1).method,'editMessageWidgetData');
 }finally{await mf.dispose();}
});

test('private revocation edits only old message; unlinked during send clears orphan without pin',async()=>{
 const f=fixture(),ids={telegramUserId:String(user.id),chatId:String(user.id),messageId:101,kind:'widget'};
 assert.equal((await revokeHub(f.env,{...ids,chatId:'999'},f.fetcher)).status,400);assert.equal(f.calls.length,0);
 assert.equal((await revokeHub(f.env,ids,f.fetcher)).status,200);assert.deepEqual(JSON.parse(f.calls.at(-1).body.chat_data),{s:'unlinked'});
 assert.equal((await revokeHub(f.env,{...ids,kind:'text'},f.fetcher)).status,200);assert.deepEqual(f.calls.at(-1).body.reply_markup,{inline_keyboard:[]});assert.equal(f.counts('sendWidget')+f.counts('sendMessage'),0);
 const r=fixture();r.env.LESSON.recordHub=async()=>{r.unlink();return {status:409,data:{success:false}};};await r.webhook(r.message(707));
 assert.equal(r.counts('sendWidget'),1);assert.equal(r.counts('pinChatMessage'),0);assert.deepEqual(JSON.parse(r.calls.at(-1).body.chat_data),{s:'unlinked'});
});

test('setup preflight refuses foreign webhook/custom certificate and post-check rejects extra updates',async()=>{
 for(const before of [{url:'https://example.invalid/webhook',has_custom_certificate:false},{url:origin+'/webhook',has_custom_certificate:true}]){const f=fixture();let calls=[];const r=await configureWebhook(f.env,async(url,opts)=>{const method=String(url).split('/').at(-1);calls.push(method);if(method==='getWebhookInfo')return Response.json({ok:true,result:before});return f.fetcher(url,opts);});assert.equal(r.status,409);assert.deepEqual(calls,['getMe','getWebhookInfo']);assert.doesNotMatch(JSON.stringify(r),/example.invalid/);}
 const f=fixture();let times=0;const r=await configureWebhook(f.env,async(url,opts)=>{if(String(url).endsWith('/getWebhookInfo')){times++;return Response.json({ok:true,result:times===1?{url:'',has_custom_certificate:false}:{url:origin+'/webhook',has_custom_certificate:false,max_connections:1,allowed_updates:['message','callback_query','widget_query','edited_message']}});}return f.fetcher(url,opts);});assert.equal(r.status,503);assert.equal(f.counts('setWebhook'),1);assert.equal(f.counts('setChatMenuButton'),0);
});
test('privacy public static page and private help/privacy commands contain no user data or token',async()=>{
 const f=fixture();const r=await f.worker.fetch(new Request(origin+'/privacy'),{});assert.equal(r.status,200);assert.match(r.headers.get('Content-Security-Policy'),/default-src 'none'/);const html=await r.text();assert.match(html,/15 минут/);assert.match(html,/2 минуты/);assert.match(html,/7 дней/);assert.doesNotMatch(html,/synthetic_|<script/);
 await f.webhook(f.message(809,'/help'));assert.match(f.calls.at(-1).body.text,/\/unlink/);assert.equal(f.calls.at(-1).body.reply_markup.inline_keyboard[0][0].url,origin+'/privacy');await f.webhook(f.message(810,'/privacy'));assert.equal(f.calls.at(-1).body.reply_markup.inline_keyboard[0][0].url,origin+'/privacy');assert.equal(f.rpc.filter(([name])=>name==='getCabinet').length,0);
});

test('photo fallback banner and migration are bounded; same caption panel updates and revokes',async()=>{
 const f=fixture();f.seedLegacyText();let old=f.hub().message_id;
 await f.webhook(f.callback(902,'nav:assign',old));assert.equal(f.counts('sendPhoto'),0);
 await f.webhook(f.message(903,'/menu'));assert.equal(f.hub().kind,'photo');assert.notEqual(f.hub().message_id,old);assert.equal(f.counts('unpinChatMessage'),1);assert.equal(f.calls.at(-1).body.message_id,old);
 const sent=f.calls.findLast(x=>x.method==='sendPhoto').body;assert.deepEqual(sent.photo,Buffer.from((await import('./telegram-worker/banner.js')).bannerBase64,'base64'));assert.match(sent.caption,/^Привет, Learner!/);assert.doesNotMatch(sent.caption,/Lesson Engine · личный кабинет/);assert.match(sent.caption,/Твои задания: 1/);assert.match(sent.caption,/Коллекции для тренировки: 1/);assert.equal(sent.parse_mode,undefined);assert.equal(sent.reply_markup.inline_keyboard[1][0].style,'success');assert.ok(!sent.reply_markup.inline_keyboard.flat().some(b=>b.callback_data==='nav:home'));
 await f.webhook(f.message(904));assert.equal(f.counts('sendPhoto'),1);assert.equal(f.counts('editMessageCaption'),1);
 await revokeHub(f.env,{telegramUserId:String(user.id),chatId:String(user.id),messageId:f.hub().message_id,kind:'photo'},f.fetcher);assert.equal(f.calls.at(-1).method,'editMessageCaption');assert.equal(f.calls.at(-1).body.caption,'Кабинет отключён.');
 const r=await f.worker.fetch(new Request(origin+'/banner.jpg'),{});assert.equal(r.status,200);assert.equal(r.headers.get('Content-Type'),'image/jpeg');assert.deepEqual(Buffer.from(await r.arrayBuffer()),Buffer.from((await import('./telegram-worker/banner.js')).bannerBase64,'base64'));
 const term=fixture();term.rejectSend();term.rejectPhoto();await term.webhook(term.message(906));assert.equal(term.hub().kind,'text_fallback');await term.webhook(term.message(907));assert.equal(term.counts('sendPhoto'),1);
 const failMigration=fixture();failMigration.seedLegacyText();failMigration.rejectPhoto();await failMigration.webhook(failMigration.message(908));assert.equal(failMigration.hub().kind,'text_fallback');await failMigration.webhook(failMigration.message(909));assert.equal(failMigration.counts('sendPhoto'),1);assert.equal(failMigration.counts('sendMessage'),0);
 const u=fixture();u.rejectSend();u.failPhoto();await u.webhook(u.message(905));assert.equal(u.counts('sendPhoto'),1);assert.equal(u.counts('sendMessage'),0);
});

test('widget diagnostic allowlists category and numeric status, never raw provider description',async()=>{
 const f=fixture();
 for(const [code,description,reason] of [[404,'Not Found','method_unavailable'],[400,'Bad Request: invalid reply_markup button','invalid_markup'],[400,'Bad Request: invalid widget HTML','invalid_widget_payload'],[400,'Bad Request: synthetic private details 123456','generic_rejected']]){
   const r=await telegramCall(f.env,'sendWidget',{},async()=>Response.json({ok:false,error_code:code,description},{status:code}));
   assert.equal(r.code,code);assert.equal(r.widgetReason,reason);assert.doesNotMatch(JSON.stringify(r),/private details|123456|Bad Request|Not Found/);
 }
});

test('bot-first compatibility: old bridge supports native text but no photo creation/migration until advertised',async()=>{
 const f=fixture(),original=f.env.LESSON.getCabinet;
 f.env.LESSON.getCabinet=async p=>{const r=await original(p);delete r.data.mediaPanels;return r;};
 f.rejectSend();await f.webhook(f.message(447));
 assert.equal(f.counts('sendWidget'),1);assert.equal(f.counts('sendPhoto'),0);assert.equal(f.counts('sendMessage'),1);assert.equal(f.hub().kind,'text');
 await f.webhook(f.message(448));
 assert.equal(f.counts('sendPhoto'),0);assert.equal(f.counts('sendMessage'),1);assert.equal(f.hub().kind,'text');
});

test('Native photo and text panels launch the right Mini App directly, including refresh of existing panel',async()=>{
 const expected=[{text:'Задания',style:'primary',web_app:{url:origin+'/mini?section=assign'}},{text:'Тренажёр слов',style:'primary',web_app:{url:origin+'/mini?section=words'}}];
 const f=fixture();f.rejectSend();await f.webhook(f.message(1001));
 const sent=f.calls.find(c=>c.method==='sendPhoto').body.reply_markup.inline_keyboard;
 assert.deepEqual(sent[0],expected);assert.deepEqual(sent[1],[{text:'Открыть кабинет',style:'success',web_app:{url:origin+'/mini'}}]);
 await f.webhook(f.message(1002,'/menu'));assert.equal(f.counts('sendPhoto'),1);assert.deepEqual(f.calls.findLast(c=>c.method==='editMessageCaption').body.reply_markup.inline_keyboard[0],expected);
 const t=fixture();t.rejectSend();t.rejectPhoto();await t.webhook(t.message(1003));
 assert.deepEqual(t.calls.findLast(c=>c.method==='sendMessage').body.reply_markup.inline_keyboard[0],expected);
 await t.webhook(t.message(1004,'/menu'));assert.deepEqual(t.calls.findLast(c=>c.method==='editMessageText').body.reply_markup.inline_keyboard[0],expected);
 for(const row of sent)for(const button of row){if(button.web_app){assert.equal(button.callback_data,undefined);assert.equal(new URL(button.web_app.url).origin,origin);assert.doesNotMatch(button.web_app.url,/student|token|initData|1234567|telegram-access/);}}
 // Stale legacy callback remains functional until the panel refreshes.
 await f.webhook(f.callback(1005,'nav:assign',f.hub().message_id));assert.deepEqual(f.calls.findLast(c=>c.method==='editMessageCaption').body.reply_markup.inline_keyboard[0],expected);
 const invalid=await f.post('/api/mini/cabinet',{initData:'synthetic invalid',section:'words'});assert.equal(invalid.status,401);
});
