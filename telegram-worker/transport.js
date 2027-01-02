import {bannerBase64} from './banner.js';
import {widgetHtml} from './widget-template.js';
import {miniHtml} from './mini-template.js';
import {byteLength,idString,opaqueId,botTokenOk,webhookSecretOk,timingEqual,shortDigest,verifyInitData,boundedJson} from './auth.js';
const BOT='lessonenginebot';
const APP_ORIGIN='https://lesson-engine-telegram.smyaglikovs.workers.dev';
const SITE_ORIGIN='https://lessons.smyaglikovs.workers.dev';
const MINI_LINK=`https://t.me/${BOT}?startapp`;
const MINI_URL=APP_ORIGIN+'/mini';
const PRIVACY_URL=APP_ORIGIN+'/privacy';
const HOME_URL=SITE_ORIGIN+'/student';
const GENERIC='Кабинет временно недоступен. Попробуйте позже.';
const NOT_LINKED='Попросите преподавателя прислать персональную ссылку-приглашение.';
const PENDING='Согласие получено. Дождитесь завершения привязки. Затем нажмите /menu.';
const allowedUpdates=['message','callback_query','widget_query'];
const HTTP_JSON={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:HTTP_JSON});
const fail=(status=503,message=GENERIC)=>({status,data:{success:false,error:message}});
const ok=data=>({status:200,data:{success:true,...data}});
const isOk=result=>result?.status>=200&&result.status<300&&result.data?.success!==false;
const text=(value,max=80)=>typeof value==='string'?Array.from(value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ')).slice(0,max).join(''):'';
const count=(n,max=100000)=>Math.max(0,Math.min(max,Number.isFinite(Number(n))?Math.floor(Number(n)):0));
const sameId=(a,b)=>a!==null&&a!==undefined&&b!==null&&b!==undefined&&String(a)===String(b);
const msgId=v=>Number.isSafeInteger(v)&&v>0?v:null;
const privateIds=ids=>typeof ids?.telegramUserId==='string'&&/^[1-9]\d{0,15}$/.test(ids.telegramUserId)&&idString(Number(ids.telegramUserId))===ids.telegramUserId&&ids.telegramUserId===ids.chatId;
const safeConfig=env=>botTokenOk(env?.TELEGRAM_BOT_TOKEN)&&webhookSecretOk(env?.TELEGRAM_WEBHOOK_SECRET)&&
  (!env.TELEGRAM_PUBLIC_ORIGIN||env.TELEGRAM_PUBLIC_ORIGIN===APP_ORIGIN)&&(!env.SITE_ORIGIN||env.SITE_ORIGIN===SITE_ORIGIN);
// Only these coarse categories may leave the provider response parser.
// Never carry the raw description, request/token, account or message data.
function widgetRejectionReason(code,description){
  if(code===404&&description.trim()==='not found'||/(?:unknown|unsupported) method|method (?:not found|not supported|unavailable)/.test(description))return 'method_unavailable';
  if(/reply markup|reply_markup|keyboard|web_app|button/.test(description))return 'invalid_markup';
  if(/widget|chat_data|chat data|html|compress|zlib|parse/.test(description))return 'invalid_widget_payload';
  return 'generic_rejected';
}
// Never propagate upstream errors, bodies, request URL or token into logs or responses.
export async function telegramCall(env,method,data,fetcher=globalThis.fetch){
  if(!safeConfig(env)||!['sendWidget','sendPhoto','sendMessage','editMessageWidgetData','editMessageText','editMessageCaption','unpinChatMessage','answerWidgetQuery','answerCallbackQuery','pinChatMessage','setWebhook','getMe','getWebhookInfo','setChatMenuButton'].includes(method))return {ok:false,definite:true,code:0,kind:'config'};
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),3500);
  try{
    const multipart=method==='sendPhoto'&&data instanceof FormData;
    if(method==='sendPhoto'&&!multipart)return {ok:false,definite:true,code:0,kind:'config'};
    const r=await fetcher(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`,{method:'POST',redirect:'manual',signal:controller.signal,...(multipart?{body:data}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(data||{})})});
    if(r.status>=300&&r.status<400)return {ok:false,definite:false,code:r.status,kind:'redirect'};
    if(r.status>=500||r.status===429)return {ok:false,definite:false,code:r.status,kind:'temporary'};
    let body;try{body=await r.json();}catch{return {ok:false,definite:false,code:r.status,kind:'invalid'};}
    if(r.ok&&body?.ok===true)return {ok:true,result:body.result};
    if(body?.ok!==false)return {ok:false,definite:false,code:r.status,kind:'invalid'};
    const code=Number(body.error_code||r.status),description=String(body.description||'').toLowerCase();
    // Classify only documented/recognizable permanent errors. Never expose the description.
    const missing=code===400&&(/message to edit not found|message not found|message identifier is not specified/.test(description));
    const unchanged=code===400&&description.includes('message is not modified');
    const definite=code>=400&&code<500&&code!==429;
    return {ok:false,code,definite,kind:missing?'missing':unchanged?'unchanged':definite?'rejected':'temporary',...(method==='sendWidget'&&[400,404].includes(code)?{widgetReason:widgetRejectionReason(code,description)}:{})};
  }catch{return {ok:false,definite:false,code:0,kind:'network'};}finally{clearTimeout(timer);}
}
function identity(from,chat){const telegramUserId=idString(from?.id),chatId=idString(chat?.id);return telegramUserId&&chatId===telegramUserId&&chat?.type==='private'&&from?.is_bot===false?{telegramUserId,chatId}:null;}
function messageContext(update){
  if(update.message){const m=update.message,who=identity(m.from,m.chat);if(who&&typeof m.text==='string')return {kind:'message',who,m};}
  if(update.callback_query){const q=update.callback_query,who=identity(q.from,q.message?.chat);if(who&&msgId(q.message?.message_id)&&typeof q.id==='string'&&q.id.length<=100&&typeof q.data==='string'&&byteLength(q.data)<=64&&!q.inline_message_id)return {kind:'callback',who,q};}
  if(update.widget_query){const q=update.widget_query,who=identity(q.from,q.chat);if(who&&msgId(q.message_id)&&typeof q.id==='string'&&q.id.length<=100&&typeof q.data==='string'&&byteLength(q.data)<=64&&!q.inline_message_id&&!q.widget_id&&q.type?.type==='data')return {kind:'widget',who,q};}
  return null; // Group, inline/shared widget, bots, unsupported events: don't touch storage.
}
async function bridge(env,method,input){
  if(!env.LESSON||typeof env.LESSON[method]!=='function')return fail();
  try{return await env.LESSON[method](input);}catch{return fail();}
}
function assignmentRows(cabinet){return (Array.isArray(cabinet?.assignments)?cabinet.assignments:[]).filter(a=>opaqueId(a?.id)).slice(0,100).map(a=>({id:a.id,title:text(a.title,120)||'Урок',level:text(a.level,16),status:a.status==='submitted'?'submitted':a.status==='unavailable'?'unavailable':'assigned'}));}
function collectionRows(cabinet){return (Array.isArray(cabinet?.collections)?cabinet.collections:[]).filter(p=>opaqueId(p?.id)).slice(0,100).map(p=>({id:p.id,title:text(p.title,120)||'Набор слов',level:text(p.level,16),word_count:count(p.word_count,40),created_at:count(p.created_at,9999999999),status:['assigned','in_progress','completed'].includes(p.status)?p.status:'assigned',progress:{correct:count(p.progress?.correct),incorrect:count(p.progress?.incorrect),skipped:count(p.progress?.skipped),mistakes:count(p.progress?.mistakes),answered:count(p.progress?.answered),firstTryAccuracy:typeof p.progress?.firstTryAccuracy==='number'&&Number.isFinite(p.progress.firstTryAccuracy)?Math.max(0,Math.min(1,p.progress.firstTryAccuracy)):null}}));}
// The scheduling projection is read-only and carries no teacher/student IDs.
function bookingPublic(raw){
  if(!raw||typeof raw!=='object')return null;const t=raw.nextLesson;
  const valid=t&&Number.isSafeInteger(t.startsAt)&&Number.isSafeInteger(t.endsAt)&&t.startsAt>0&&t.endsAt>t.startsAt&&t.endsAt<=4102444800;
  return {nextLesson:valid?{startsAt:t.startsAt,endsAt:t.endsAt}:null,pending:raw.pending===true};
}
function cabinetPublic(c){return {success:true,linked:c?.linked===true,pending:c?.pending===true,name:c?.linked?text(c.name,80):'',assignments:c?.linked?assignmentRows(c):[],collections:c?.linked?collectionRows(c):[],...(c?.linked&&c.booking?{booking:bookingPublic(c.booking)}:{}),stats:{assigned:c?.linked?count(c.stats?.assigned):0,submitted:c?.linked?count(c.stats?.submitted):0}};}
function stateFor(c,screen='home',card){
  const rows=assignmentRows(c),packs=collectionRows(c);
  const state={s:['home','assign','words','card'].includes(screen)?screen:'home',name:text(c.name,28),due:rows.filter(a=>a.status==='assigned').length,sets:packs.length,site:HOME_URL,mini:MINI_LINK};
  if(screen==='assign')state.items=rows.slice(0,3).map(a=>({k:a.id,t:text(a.title,36),l:a.level,done:a.status==='submitted',unavailable:a.status==='unavailable'}));
  if(screen==='words')state.packs=packs.slice(0,3).map(p=>({k:p.id,t:text(p.title,36),n:p.word_count,a:p.progress.answered,...(p.status==='completed'?{p:100}:{})}));
  if(screen==='card'&&card)state.card=card;
  return state;
}
export function stateData(state){
  const copy=JSON.parse(JSON.stringify(state));let value=JSON.stringify(copy);
  // UTF-8 byte limit, not codepoint count. Drop lower-priority visual rows;
  // never truncate the JSON or identifiers. Full lists are in Mini App.
  while(byteLength(value)>1024&&(copy.items?.length||copy.packs?.length)){(copy.items?.length?copy.items:copy.packs).pop();value=JSON.stringify(copy);}
  if(byteLength(value)>1024&&copy.card){copy.card={k:copy.card.k,title:'Word Lab',word:'Продолжить тренировку',miniOnly:true};value=JSON.stringify(copy);}
  if(byteLength(value)>1024)value=JSON.stringify({s:'home',due:0,sets:0,site:HOME_URL,mini:MINI_LINK});
  return value;
}
const menuMarkup={inline_keyboard:[[{text:'Открыть кабинет',style:'success',web_app:{url:MINI_URL}}],[{text:'Обновить',style:'primary',callback_data:'nav:home'}]]};
function fallbackText(c,screen,media=false){
  const name=text(c.name,48).trim(),greeting=name?'Привет, '+name+'!':'Привет!';
  const base=media?greeting:'Lesson Engine · личный кабинет\n'+greeting;
  const assignments=assignmentRows(c),collections=collectionRows(c);
  if(screen==='assign')return base+'\n\nТвои задания\n'+(assignments.slice(0,5).map(a=>(a.status==='submitted'?'Сдано: ':a.status==='unavailable'?'Недоступно: ':'- ')+text(a.title,50)).join('\n')||'Пока нет заданий. Преподаватель назначит урок.');
  if(screen==='words')return base+'\n\nКоллекции для тренировки\n'+(collections.slice(0,5).map(p=>'- '+text(p.title,50)+' · '+p.word_count+' слов').join('\n')||'Пока нет коллекций. Попроси преподавателя назначить первый набор.');
  const due=assignments.filter(a=>a.status==='assigned').length,sets=collections.length;
  return `${base}\n\nТвои задания: ${due}${due?'':' — преподаватель ещё не назначил новое задание.'}\nКоллекции для тренировки: ${sets}${sets?'':' — попроси преподавателя назначить первый набор.'}`;
}
const fallbackMarkup=screen=>({inline_keyboard:[[{text:'Задания',style:'primary',web_app:{url:MINI_URL+'?section=assign'}},{text:'Тренажёр слов',style:'primary',web_app:{url:MINI_URL+'?section=words'}}],[{text:'Открыть кабинет',style:'success',web_app:{url:MINI_URL}}],...(screen==='home'?[]:[[{text:'Главная',style:'primary',callback_data:'nav:home'}]])]});
let cachedBanner;
const bannerBytes=()=>{if(!cachedBanner){const raw=atob(bannerBase64),bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);cachedBanner=bytes;}return cachedBanner;};
const photoSend=(env,who,cabinet,screen,fetcher)=>{
  const form=new FormData();form.append('chat_id',who.chatId);form.append('photo',new Blob([bannerBytes()],{type:'image/jpeg'}),'lesson-engine.jpg');
  form.append('caption',fallbackText(cabinet,screen,true));form.append('reply_markup',JSON.stringify(fallbackMarkup(screen)));form.append('disable_notification','true');form.append('protect_content','true');
  return telegramCall(env,'sendPhoto',form,fetcher);
};
async function reserve(env,who,expectedLinkId){return bridge(env,'reserveHub',{...who,expectedLinkId});}
function leaseArgs(who,lease,hub){return {...who,lease,expectedMessageId:hub?.message_id??null,expectedRevision:hub?.revision??0};}
async function release(env,args){await bridge(env,'recordHub',{...args,release:true});}
async function sendNew(env,who,cabinet,screen,state,fetcher){
  let sent=await telegramCall(env,'sendWidget',{chat_id:who.chatId,html:widgetHtml,chat_data:stateData(state),allow_queries:true,is_shared:false,caption:'Lesson Engine · личный кабинет',reply_markup:menuMarkup,disable_notification:true,protect_content:true},fetcher);
  if(sent.ok)return {sent,kind:'widget'};
  // Explicit Telegram rejection means no message was created. Fall back only
  // on a definite bad-request/method rejection, never timeout/429/5xx/network.
  if(sent.definite&&[400,404].includes(sent.code)){
    // Operational diagnostic only, accessible to the Worker owner. No raw
    // provider text, IDs, title, URL, credentials or body is logged.
    console.info(JSON.stringify({event:'telegram_widget_fallback',code:sent.code,reason:sent.widgetReason||'generic_rejected'}));
    // Bot-first release: an older website bridge only knows widget/text.
    // Wait for the private capability before sending or recording a photo.
    if(cabinet.mediaPanels!==true){
      sent=await telegramCall(env,'sendMessage',{chat_id:who.chatId,text:fallbackText(cabinet,screen),reply_markup:fallbackMarkup(screen),disable_notification:true,protect_content:true},fetcher);
      return {sent,kind:'text'};
    }
    sent=await photoSend(env,who,cabinet,screen,fetcher);
    if(sent.ok||!sent.definite||![400,404].includes(sent.code))return {sent,kind:'photo'};
    sent=await telegramCall(env,'sendMessage',{chat_id:who.chatId,text:fallbackText(cabinet,screen),reply_markup:fallbackMarkup(screen),disable_notification:true,protect_content:true},fetcher);
    return {sent,kind:'text_fallback'};
  }
  return {sent,kind:'widget'};
}
// All sends and edits are serialized by a D1 lease owned by the private bridge.
// A missing-message replacement uses the same lease and CAS record. A timeout
// is not proof of failure; never blindly create another message on that attempt.
async function renderHub(env,who,cabinet,screen='home',card,fetcher=globalThis.fetch,preferredMessageId=null,migrateText=false){
  if(cabinet?.linked!==true)return fail(403,NOT_LINKED);
  const reserved=await reserve(env,who,cabinet.linkId);if(!isOk(reserved)||reserved.data?.reserved!==true||typeof reserved.data.lease!=='string')return fail(409,'Кабинет обновляется. Повторите через мгновение.');
  const hub=reserved.data.hub,args=leaseArgs(who,reserved.data.lease,hub),state=stateFor(cabinet,screen,card),currentId=msgId(hub?.message_id);
  if(preferredMessageId!==null&&!sameId(currentId,preferredMessageId)){await release(env,args);return fail(409,'Это сообщение уже устарело. Откройте /menu.');}
  let kind=['text','text_fallback','photo'].includes(hub?.kind)?hub.kind:'widget',newId=currentId,newlySent=false,replacedText=false;
  if(cabinet.mediaPanels!==true&&['photo','text_fallback'].includes(kind)){await release(env,args);return fail(503);}
  if(currentId&&kind==='text'&&migrateText&&cabinet.mediaPanels===true){
    const sent=await photoSend(env,who,cabinet,screen,fetcher);
    if(sent.ok&&msgId(sent.result?.message_id)){newId=sent.result.message_id;kind='photo';newlySent=true;replacedText=true;}
    else if(!sent.definite||sent.ok)return fail(503); // ambiguous, retain lease and old message
    else if([400,404].includes(sent.code))kind='text_fallback';
    // Definite rejection: keep the current text panel, not another send.
  }
  if(currentId&&!replacedText){
    const edit=kind==='widget'?await telegramCall(env,'editMessageWidgetData',{chat_id:who.chatId,message_id:currentId,chat_data:stateData(state)},fetcher):kind==='photo'?await telegramCall(env,'editMessageCaption',{chat_id:who.chatId,message_id:currentId,caption:fallbackText(cabinet,screen,true),reply_markup:fallbackMarkup(screen)},fetcher):await telegramCall(env,'editMessageText',{chat_id:who.chatId,message_id:currentId,text:fallbackText(cabinet,screen),reply_markup:fallbackMarkup(screen)},fetcher);
    if(!edit.ok&&edit.kind!=='unchanged'&&edit.kind!=='missing'){await release(env,args);return fail(503);}
    if(edit.kind==='missing')newId=null;
  }
  if(!newId){
    const {sent,kind:sentKind}=await sendNew(env,who,cabinet,screen,state,fetcher);
    if(!sent.ok||!msgId(sent.result?.message_id)){
      // Preserve the lease on an ambiguous send; it expires. Do not retry
      // creation automatically. A later explicit /menu can re-open it.
      if(sent.definite)await release(env,args);
      return fail(503);
    }
    newId=sent.result.message_id;kind=sentKind;newlySent=true;
  }
  const recorded=await bridge(env,'recordHub',{...args,messageId:newId,kind,screen});
  if(!isOk(recorded)){
    let recordedDespiteFailure=false;
    if(newlySent){
      const fresh=await getCabinet(env,who);
      if(isOk(fresh)){
        recordedDespiteFailure=fresh.data.linked===true&&fresh.data.linkId===cabinet.linkId&&sameId(fresh.data.hub?.message_id,newId)&&fresh.data.hub?.kind===kind;
        // A definitely delivered but unrecorded new panel is an orphan;
        // clear it, even if its owner still has the old panel active.
        if(!recordedDespiteFailure)await revokeHub(env,{...who,messageId:newId,kind},fetcher);
      }
    }
    if(!recordedDespiteFailure)return fail(409,'Кабинет обновится при следующем открытии.');
  }
  if(newlySent)await telegramCall(env,'pinChatMessage',{chat_id:who.chatId,message_id:newId,disable_notification:true},fetcher);
  if(replacedText){await revokeHub(env,{...who,messageId:currentId,kind:'text'},fetcher);await telegramCall(env,'unpinChatMessage',{chat_id:who.chatId,message_id:currentId},fetcher);}
  return ok({state:JSON.parse(stateData(state))});
}
async function getCabinet(env,who){const data=await bridge(env,'getCabinet',who);return isOk(data)&&data?.data&&typeof data.data==='object'?data:fail();}
function handoffUrl(data){try{const u=new URL(data?.url);return u.origin===SITE_ORIGIN&&u.pathname==='/'&&!u.search&&!u.username&&!u.password&&/^#telegram-access=[A-Za-z0-9_-]{43}$/.test(u.hash)&&byteLength(u.href)<=512?u.href:null;}catch{return null;}}
async function createHandoff(env,who,assignmentId){const r=await bridge(env,'createWebHandoff',{telegramUserId:who.telegramUserId,...(assignmentId?{assignmentId}:{})});const url=isOk(r)?handoffUrl(r.data):null;return url?ok({url}):fail(403,'Не удалось подготовить безопасную ссылку.');}
const telegramProfile=from=>({displayName:text([from?.first_name,from?.last_name].filter(x=>typeof x==='string').join(' '),80).trim()});
const pairingPrompt='Подключите личный кабинет Lesson Engine добровольно, если вам разрешено пользоваться Telegram (в ЕС — с 18 лет); отключить связь можно командой /unlink или на сайте.';
const legacyPairingPrompt='Подключение по прежнему приглашению требует дополнительного кода преподавателю; нажмите «Подключить», если согласны.';
const privacyButton={text:'Конфиденциальность',url:PRIVACY_URL};
const privacyMarkup={inline_keyboard:[[privacyButton]]};
const pairingKeyboard=pairId=>({inline_keyboard:[[{text:'Подключить',style:'success',callback_data:'pair:'+pairId}],[privacyButton]]});
async function sendPrivateText(env,who,message,markup,fetcher){return telegramCall(env,'sendMessage',{chat_id:who.chatId,text:message,protect_content:true,disable_notification:true,...(markup?{reply_markup:markup}:{})},fetcher);}
async function handleMessage(env,ctx,fetcher){
  const {who,m}=ctx,command=m.text.trim();
  if(!/^\/(?:start|menu|unlink|help|privacy)(?:@lessonenginebot)?(?:\s|$)/i.test(command))return;
  const start=command.match(/^\/start(?:@lessonenginebot)?\s+([A-Za-z0-9_-]{20,64})$/i);
  if(start){
    const result=await bridge(env,'claimPairing',{...who,token:start[1],approvalMode:'auto',...telegramProfile(m.from)});
    const pairId=isOk(result)?opaqueId(result.data?.pairId):null;
    if(pairId){await sendPrivateText(env,who,result.data.approvalMode==='auto'?pairingPrompt:legacyPairingPrompt,pairingKeyboard(pairId),fetcher);return;}
    await sendPrivateText(env,who,'Приглашение недействительно или уже использовано. Попросите преподавателя выдать новое.',null,fetcher);return;
  }
  if(command.split(/\s/).length!==1)return;
  if(/^\/help(?:@lessonenginebot)?$/i.test(command)){await sendPrivateText(env,who,'Lesson Engine • помощь\n\n/start — открыть кабинет или принять приглашение преподавателя.\n/menu — обновить личный кабинет.\n/unlink — отключить Telegram (учебный кабинет останется на сайте).\n/privacy — данные и конфиденциальность.\n\nДля входа нужна персональная ссылка преподавателя, ваше согласие. Telegram необязателен: можно продолжать обучение на сайте.',privacyMarkup,fetcher);return;}
  if(/^\/privacy(?:@lessonenginebot)?$/i.test(command)){await sendPrivateText(env,who,'Telegram подключается добровольно и используется только для привязки аккаунта, ссылок и статуса заданий, личной тренировки слов. Подробнее о данных, сроках хранения и отключении — по кнопке ниже.',privacyMarkup,fetcher);return;}
  const result=await getCabinet(env,who);if(!isOk(result))return;
  if(/^\/unlink(?:@lessonenginebot)?$/i.test(command)){if(!result.data.linked&&result.data.pending){const cancelled=await bridge(env,'unlinkTelegram',who);await sendPrivateText(env,who,isOk(cancelled)?'Приглашение отменено. Для подключения попросите преподавателя выдать новое.':'Не удалось отменить приглашение. Повторите /unlink.',null,fetcher);return;}const current=result.data.hub;if(result.data.linked&&msgId(current?.message_id)&&Number.isSafeInteger(current.revision)){await sendPrivateText(env,who,'Отключить Telegram от личного кабинета?',{inline_keyboard:[[{text:'Отключить',callback_data:'unlink:'+current.message_id+':'+current.revision}]]},fetcher);}else await sendPrivateText(env,who,'Отключить связь можно в кабинете Lesson Engine.',null,fetcher);return;}
  if(!result.data.linked){const pendingPair=result.data.pending&&!result.data.consented?opaqueId(result.data.pairId):null;await sendPrivateText(env,who,pendingPair?(result.data.approvalMode==='auto'?pairingPrompt:legacyPairingPrompt):result.data.pending?PENDING:NOT_LINKED,pendingPair?pairingKeyboard(pendingPair):null,fetcher);return;}
  await renderHub(env,who,result.data,'home',null,fetcher,null,true);
}
async function handleCallback(env,ctx,fetcher){
  const {who,q}=ctx;
  // Acknowledge immediately; every following operation is private and checked.
  await telegramCall(env,'answerCallbackQuery',{callback_query_id:q.id},fetcher);
  const pairing=q.data.match(/^pair:([A-Za-z0-9_-]{1,48})$/);
  if(pairing){
    const r=await bridge(env,'consentPairing',{...who,pairId:pairing[1],approvalMode:'auto'});const linked=isOk(r)&&r.data?.linked===true;const code=!linked&&isOk(r)&&/^\d{6}$/.test(String(r.data?.code||''))?String(r.data.code):null;
    if(linked){
      const fresh=await getCabinet(env,who);
      const active=isOk(fresh)&&fresh.data.linked===true&&typeof r.data.linkId==='string'&&fresh.data.linkId===r.data.linkId;
      await telegramCall(env,'editMessageText',{chat_id:who.chatId,message_id:q.message.message_id,text:active?'Telegram подключён! Ваш личный кабинет готов.':'Не удалось открыть кабинет. Проверьте привязку на сайте или нажмите /menu.',reply_markup:{inline_keyboard:[]}},fetcher);
      if(active)await renderHub(env,who,fresh.data,'home',null,fetcher);
      return;
    }
    await telegramCall(env,'editMessageText',{chat_id:who.chatId,message_id:q.message.message_id,text:code?`Согласие подтверждено. Код: ${code}\n\nСообщите этот код своему преподавателю. После подтверждения нажмите /menu.`:'Приглашение недействительно или уже обработано. Попросите преподавателя проверить его.',reply_markup:{inline_keyboard:[]}},fetcher);return;
  }
  const unlink=q.data.match(/^unlink:([0-9]{1,16}):([0-9]{1,16})$/);
  if(unlink){
    const prior=await getCabinet(env,who);if(!isOk(prior)||!prior.data.linked||!sameId(prior.data.hub?.message_id,unlink[1])||!sameId(prior.data.hub?.revision,unlink[2]))return;
    const r=await bridge(env,'unlinkTelegram',who);if(!isOk(r))return;
    const old=prior.data.hub;if(msgId(old?.message_id))await revokeHub(env,{...who,messageId:old.message_id,kind:old.kind},fetcher);
    await telegramCall(env,'editMessageText',{chat_id:who.chatId,message_id:q.message.message_id,text:'Telegram отключён. Кабинет Lesson Engine сохранён.',reply_markup:{inline_keyboard:[]}},fetcher);return;
  }
  const nav=q.data.match(/^nav:(home|assign|words)$/);if(!nav)return;
  const c=await getCabinet(env,who);if(!isOk(c)||!c.data.linked||!sameId(c.data.hub?.message_id,q.message.message_id))return;
  await renderHub(env,who,c.data,nav[1],null,fetcher,q.message.message_id);
}
function questionShape(r){return r?.data?.session?.question&&r.data.session.question.id?r.data.session.question:null;}
async function cardKey(collectionId,session){return collectionId+'.'+await shortDigest(JSON.stringify([session?.id,session?.revision,session?.question?.id||'end']));}
async function buildCard(collectionId,r){
  const s=r?.data?.session,c=r?.data?.collection,q=questionShape(r);if(!isOk(r)||!s||!c)return null;
  const k=await cardKey(collectionId,s),title=text(c.title,32),i=count(s.summary?.answered)+1,total=Math.max(i,count(s.summary?.total));
  if(!q)return s.canAdvance?{k,title,i,total,reveal:true,word:'Раунд завершён',meaning:'Можно начать следующий раунд.'}:{k,title,i,total,finished:true,word:'Готово!'};
  const choices=Array.isArray(q.options)?q.options.slice(0,6):[];
  // Widget's runtime has no typing or audio. Do not reveal or falsely
  // advance such tasks — resume the same revision in Mini App instead.
  if(q.mode!=='recognize'||!choices.length||choices.some(o=>typeof o.label!=='string'||Array.from(o.label).length>55)||Array.from(q.prompt||'').length>70)return {k,title,i,total,word:'Продолжить тренировку',hint:'Здесь нужен полнофункциональный режим.',miniOnly:true};
  return {k,title,i,total,word:text(q.prompt,70)||'Выберите ответ',hint:'Выберите правильный вариант',options:choices.map(x=>text(x.label,55))};
}
async function widgetAction(env,who,cabinet,action){
  const nav=action.match(/^nav:(home|assign|words)$/);if(nav)return {screen:nav[1]};
  if(action==='open:home'){const r=await createHandoff(env,who);return isOk(r)?{link:r.data.url}:{error:r.data.error};}
  if(action==='refresh')return {screen:['home','assign','words'].includes(cabinet.hub?.screen)?cabinet.hub.screen:'home'};
  const open=action.match(/^open:([A-Za-z0-9_-]{1,48})$/);
  if(open){const assignment=assignmentRows(cabinet).find(a=>a.id===open[1]&&a.status==='assigned');if(!assignment)return {error:'Задание недоступно.'};const r=await createHandoff(env,who,assignment.id);return isOk(r)?{link:r.data.url}:{error:r.data.error};}
  const first=action.match(/^card:([A-Za-z0-9_-]{1,48})$/),step=action.match(/^(ans|next|flip):([A-Za-z0-9_-]{1,48})\.([0-9a-f]{10})(?::([0-5]))?$/);
  const cid=first?.[1]||step?.[2];if(!cid||!collectionRows(cabinet).some(p=>p.id===cid))return {error:'Набор недоступен.'};
  let started=await bridge(env,'getOrStartVocab',{telegramUserId:who.telegramUserId,collectionId:cid});
  let card=await buildCard(cid,started);if(!card)return {error:'Тренировка недоступна.'};
  if(first)return {screen:'card',card};
  if(card.k!==`${cid}.${step[3]}`)return {screen:'card',card}; // stale tap: show current question, never credit it
  const s=started.data.session,q=s.question;
  if(step[1]==='ans'){
    const option=q?.options?.[Number(step[4])];if(!option||typeof option.id!=='string'||q.mode!=='recognize'||card.miniOnly)return {error:'Откройте Mini App для этого упражнения.'};
    const r=await bridge(env,'answerVocab',{telegramUserId:who.telegramUserId,collectionId:cid,sessionId:s.id,questionId:q.id,revision:s.revision,answer:option.id});
    if(!isOk(r))return {error:'Ответ уже обработан. Обновите карточку.'};
    const f=r.data?.feedback||{},next=r.data?.session;
    // Show requested answer feedback, bind the next control to the *new* revision.
    return {screen:'card',card:{k:await cardKey(cid,next),title:card.title,word:text(f.word,60)||'Ответ принят',meaning:text(f.translation||f.expected?.join(' / '),72),reveal:true,result:f.correct===true?'ВЕРНО':'ПОВТОРИТЬ',i:card.i,total:card.total}};
  }
  if(step[1]==='next'){
    if(!q&&s.canAdvance){started=await bridge(env,'advanceVocab',{telegramUserId:who.telegramUserId,collectionId:cid,sessionId:s.id,revision:s.revision,kind:'next'});card=await buildCard(cid,started);}
    return card?{screen:'card',card}:{error:'Обновите тренировку в Mini App.'};
  }
  return {error:'Продолжите в Mini App.'};
}
async function handleWidget(env,ctx,fetcher){
  const {who,q}=ctx;let answered=false;
  const answer=async data=>{if(answered)return;answered=true;const body=JSON.stringify(data);await telegramCall(env,'answerWidgetQuery',{widget_query_id:q.id,data:byteLength(body)<=1024?body:JSON.stringify({error:'Откройте Mini App.'})},fetcher);};
  try{
    const c=await getCabinet(env,who);
    if(!isOk(c)||!c.data.linked||!sameId(c.data.hub?.message_id,q.message_id)||c.data.hub?.kind!=='widget'){await answer({error:'Кабинет недоступен. Нажмите /menu.'});return;}
    const action=await widgetAction(env,who,c.data,q.data);
    if(action.error||action.link){await answer(action);return;}
    // Answer the Widget before the edit path (API 15-second deadline).
    await answer(JSON.parse(stateData(stateFor(c.data,action.screen,action.card))));
    await renderHub(env,who,c.data,action.screen,action.card,fetcher,q.message_id);
  }catch{await answer({error:GENERIC});}
}
async function webhook(request,env,fetcher){
  if(!safeConfig(env)||!timingEqual(request.headers.get('X-Telegram-Bot-Api-Secret-Token'),env.TELEGRAM_WEBHOOK_SECRET))return reply(403,{success:false,error:'Forbidden'});
  let update;try{update=await boundedJson(request,131072);}catch(e){return reply(e.status||400,{success:false,error:'Invalid update'});}
  const updateId=Number.isSafeInteger(update.update_id)&&update.update_id>=0?String(update.update_id):null;if(!updateId)return reply(400,{success:false,error:'Invalid update'});
  const ctx=messageContext(update);if(!ctx)return reply(200,{ok:true});
  const claim=await bridge(env,'claimUpdate',{updateId});
  if(claim?.status==='done')return reply(200,{ok:true});
  if(claim?.status==='busy')return reply(503,{ok:false});
  if(claim?.status!=='acquired'||typeof claim.lease!=='string')return reply(503,{ok:false});
  let success=false;
  try{if(ctx.kind==='message')await handleMessage(env,ctx,fetcher);else if(ctx.kind==='callback')await handleCallback(env,ctx,fetcher);else await handleWidget(env,ctx,fetcher);success=true;}
  catch{/* No PII or provider response to logs. */}
  await bridge(env,'finishUpdate',{updateId,lease:claim.lease,success});
  return reply(success?200:503,{ok:success});
}
function miniPayload(r){
  if(!isOk(r))return fail([400,401,403,404,409,410,429].includes(r?.status)?r.status:503,'Тренировка недоступна. Обновите кабинет.');
  const d=r.data,s=d?.session,c=d?.collection;if(!s||!c||!opaqueId(c.id)||!opaqueId(s.id)||!Number.isSafeInteger(s.revision))return fail();
  // Whitelist public session fields. Do not forward DB state/expected answer,
  // student ID, session seed, queue, or any secret from the bridge response.
  const q=s.question?{id:text(s.question.id,100),wordId:text(s.question.wordId,80),mode:text(s.question.mode,20),retry:s.question.retry===true,prompt:text(s.question.prompt,1000),...(Array.isArray(s.question.options)?{options:s.question.options.slice(0,10).map(o=>({id:text(o.id,100),label:text(o.label,600)}))}:{}),...(typeof s.question.audioText==='string'?{audioText:text(s.question.audioText,500)}:{}),...(s.question.context?{context:{before:text(s.question.context.before,1000),after:text(s.question.context.after,1000)}}:{})}:null;
  const summary={};for(const key of ['roundNumber','roundCount','answered','total','packWords','packCorrect','packIncorrect','packSkipped','mistakes','correct','incorrect','skipped','retries','pending'])if(Number.isFinite(s.summary?.[key]))summary[key]=count(s.summary[key]);
  if(s.summary?.isReview===true)summary.isReview=true;
  const collection=collectionRows({collections:[c]})[0];if(!collection)return fail();
  const result={success:true,collection,session:{id:s.id,revision:s.revision,question:q,summary,finished:s.finished===true,canAdvance:s.canAdvance===true,canReview:s.canReview===true}};
  if(d.feedback){const f=d.feedback;result.feedback={correct:typeof f.correct==='boolean'?f.correct:null,expected:Array.isArray(f.expected)?f.expected.slice(0,10).map(x=>text(x,500)):[],word:text(f.word,500),translation:text(f.translation,500),example:text(f.example,1000),mode:text(f.mode,20),retry:f.retry===true,willRetry:f.willRetry===true,skipped:f.skipped===true,revealed:f.revealed===true};}
  return {status:200,data:result};
}
async function miniApi(request,env,path){
  if(!safeConfig(env))return reply(503,fail().data);
  const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)return reply(403,fail(403,'Forbidden').data);
  let p;try{p=await boundedJson(request,16384);}catch(e){return reply(e.status||400,fail(400,'Некорректный запрос.').data);}
  const who=await verifyInitData(p.initData,env.TELEGRAM_BOT_TOKEN);if(!who)return reply(401,fail(401,'Откройте Mini App заново из Telegram.').data);
  const result=await getCabinet(env,who);if(!isOk(result))return reply(503,fail().data);
  const c=result.data;if(path==='/api/mini/cabinet')return reply(200,cabinetPublic(c));
  if(c.linked!==true)return reply(403,fail(403,NOT_LINKED).data);
  if(path==='/api/mini/handoff'){
    if(p.assignmentId!==undefined&&(!opaqueId(p.assignmentId)||!assignmentRows(c).some(a=>a.id===p.assignmentId&&a.status==='assigned')))return reply(404,fail(404,'Задание недоступно.').data);
    const r=await createHandoff(env,who,p.assignmentId);return reply(r.status,r.data);
  }
  const collectionId=opaqueId(p.collectionId);if(!collectionId||!collectionRows(c).some(x=>x.id===collectionId))return reply(404,fail(404,'Набор недоступен.').data);
  let r;const common={telegramUserId:who.telegramUserId,collectionId};
  if(path==='/api/mini/vocab/start')r=await bridge(env,'getOrStartVocab',common);
  else{
    if(!opaqueId(p.sessionId)||!Number.isSafeInteger(p.revision)||p.revision<0)return reply(400,fail(400,'Некорректный ответ.').data);
    const args={...common,sessionId:p.sessionId,revision:p.revision};
    if(path==='/api/mini/vocab/answer'){
      if(typeof p.questionId!=='string'||p.questionId.length<1||p.questionId.length>100||p.answer!==undefined&&(typeof p.answer!=='string'||byteLength(p.answer)>1000)||p.revealed!==undefined&&typeof p.revealed!=='boolean'||p.skipped!==undefined&&typeof p.skipped!=='boolean')return reply(400,fail(400,'Некорректный ответ.').data);
      r=await bridge(env,'answerVocab',{...args,questionId:p.questionId,...(p.answer===undefined?{}:{answer:p.answer}),revealed:p.revealed===true,skipped:p.skipped===true});
    }else if(path==='/api/mini/vocab/advance'){
      if(!['next','review'].includes(p.kind))return reply(400,fail(400,'Некорректное действие.').data);
      r=await bridge(env,'advanceVocab',{...args,kind:p.kind});
    }else return reply(404,fail(404,'Not found').data);
  }
  const safe=miniPayload(r);return reply(safe.status,safe.data);
}
const MINI_HEADERS={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline' https://telegram.org; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors https://web.telegram.org https://*.telegram.org; base-uri 'none'; form-action 'none'",'Permissions-Policy':'camera=(), microphone=(), geolocation=()'};
const privacyHtml=`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lesson Engine · Конфиденциальность Telegram</title><style>:root{color-scheme:light;--ink:#252d31;--paper:#fbf8ef;--accent:#29665b}*{box-sizing:border-box}body{margin:0;background:#eee8db;font:16px/1.6 system-ui,sans-serif;color:var(--ink)}main{max-width:720px;margin:24px auto;padding:clamp(20px,5vw,44px);background:var(--paper);border:1px solid #ddd7ca;border-radius:20px;box-shadow:0 6px 24px #423b2a12}h1{font-size:clamp(24px,6vw,36px);line-height:1.15;letter-spacing:-.03em}h2{font-size:1.08rem;margin-top:1.6em}small{color:var(--accent);font-weight:700;letter-spacing:.08em}p{margin:.5em 0;overflow-wrap:anywhere}a{color:var(--accent)}@media(max-width:740px){main{margin:12px}}</style></head><body><main><small>LESSON ENGINE · TELEGRAM</small><h1>Конфиденциальность</h1><p>Telegram — добровольное дополнение к личному кабинету Lesson Engine. Пользоваться ботом могут только те, кому разрешено использовать Telegram (в ЕС — с 18 лет). Обучаться на сайте можно без Telegram.</p><h2>Какие данные используются</h2><p>Идентификаторы Telegram-пользователя и личного чата, отображаемое имя при привязке, доступное преподавателю; связь с существующей учебной учётной записью; назначенные вам ссылки на задания и их статус; личные наборы слов и результаты тренировки; дата и время подтверждённого урока и наличие ожидающего запроса на урок. Технические идентификаторы сообщения и обновлений нужны для работы и защиты от повторов. Пароли и выполненные на сайте уроки через бота не передаются. Бот не запрашивает контакты или местоположение, не продаёт данные и не отправляет их в AI-сервисы.</p><h2>Сроки и доступ</h2><p>Приглашение для привязки действует 15 минут; одноразовая ссылка входа на сайт — 2 минуты. Техническая запись о повторных обновлениях действительна 7 дней и очищается по мере работы сервиса. Привязка и данные виджета остаются до отключения; учебные записи хранятся на сайте как часть кабинета.</p><h2>Отключение и ваши данные</h2><p>Команда /unlink или отключение на сайте разрывают связь и удаляют данные привязки, неиспользованные ссылки и запись текущего виджета. Бот по возможности очищает старый виджет. История уже доставленных сообщений может остаться в Telegram — её можно удалить самостоятельно. Учебные записи, прогресс и история согласования уроков остаются на сайте.</p><p>Чтобы уточнить, исправить или удалить данные, обратитесь к преподавателю или владельцу Lesson Engine через сайт или к человеку, который прислал приглашение.</p><p><a href="${SITE_ORIGIN}">Открыть Lesson Engine</a></p></main></body></html>`;
const PRIVACY_HEADERS={...MINI_HEADERS,'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
export function createTransport(fetcher=globalThis.fetch){return {async fetch(request,env){
  try{const path=new URL(request.url).pathname;if(path==='/webhook'&&request.method==='POST')return await webhook(request,env,fetcher);
    if(path==='/mini'&&request.method==='GET')return new Response(miniHtml,{headers:MINI_HEADERS});
    if(path==='/banner.jpg'&&request.method==='GET')return new Response(bannerBytes(),{headers:{'Content-Type':'image/jpeg','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'}});
    if(path==='/privacy'&&request.method==='GET')return new Response(privacyHtml,{headers:PRIVACY_HEADERS});
    if(['/api/mini/cabinet','/api/mini/handoff','/api/mini/vocab/start','/api/mini/vocab/answer','/api/mini/vocab/advance'].includes(path)&&request.method==='POST')return await miniApi(request,env,path);
    return reply(404,{success:false,error:'Not found'});
  }catch{return reply(503,fail().data);}
}};}
// Private Cloudflare service binding only. The public fetch router has no setup
// or teacher-refresh route. The Lesson platform verifies owner/teacher first.
export async function refreshStudent(env,ids,fetcher=globalThis.fetch){
  if(!safeConfig(env)||!privateIds(ids))return fail(400);
  const c=await getCabinet(env,ids);if(!isOk(c)||!c.data.linked)return fail(403,NOT_LINKED);
  const r=await renderHub(env,ids,c.data,'home',null,fetcher);return isOk(r)?ok({refreshed:true}):fail(r.status,'Не удалось обновить Telegram. Назначение сохранено на сайте.');
}
// Best-effort clearing of an already delivered message, never creates a message.
export async function revokeHub(env,ids,fetcher=globalThis.fetch){
  if(!safeConfig(env)||!privateIds(ids)||!msgId(ids.messageId)||!['widget','text','text_fallback','photo'].includes(ids.kind))return fail(400);
  const r=ids.kind==='widget'?await telegramCall(env,'editMessageWidgetData',{chat_id:ids.chatId,message_id:ids.messageId,chat_data:JSON.stringify({s:'unlinked'})},fetcher):ids.kind==='photo'?await telegramCall(env,'editMessageCaption',{chat_id:ids.chatId,message_id:ids.messageId,caption:'Кабинет отключён.',reply_markup:{inline_keyboard:[]}},fetcher):await telegramCall(env,'editMessageText',{chat_id:ids.chatId,message_id:ids.messageId,text:'Кабинет отключён.',reply_markup:{inline_keyboard:[]}},fetcher);
  return r.ok||r.kind==='unchanged'||r.kind==='missing'?ok({revoked:true}):fail(503,'Не удалось очистить старое сообщение Telegram.');
}
export async function configureWebhook(env,fetcher=globalThis.fetch){
  if(!safeConfig(env))return fail(503,'Секреты Telegram не настроены.');
  const me=await telegramCall(env,'getMe',{},fetcher);
  if(!me.ok||!me.result?.is_bot||String(me.result.username||'').toLowerCase()!==BOT||String(me.result.id)!==env.TELEGRAM_BOT_TOKEN.split(':')[0])return fail(403,'Токен не принадлежит нужному боту.');
  const url=APP_ORIGIN+'/webhook';
  const before=await telegramCall(env,'getWebhookInfo',{},fetcher);
  if(!before.ok||typeof before.result?.url!=='string'||typeof before.result?.has_custom_certificate!=='boolean')return fail(503,'Не удалось проверить существующий webhook.');
  if((before.result.url&&before.result.url!==url)||before.result.has_custom_certificate)return fail(409,'У бота уже настроен другой webhook или собственный сертификат. Изменения не внесены.');
  const set=await telegramCall(env,'setWebhook',{url,secret_token:env.TELEGRAM_WEBHOOK_SECRET,allowed_updates:allowedUpdates,max_connections:1,drop_pending_updates:false},fetcher);
  const info=await telegramCall(env,'getWebhookInfo',{},fetcher);
  if(!set.ok||set.result!==true||!info.ok||info.result?.url!==url||info.result?.has_custom_certificate!==false||info.result?.max_connections!==1||!Array.isArray(info.result?.allowed_updates)||info.result.allowed_updates.length!==allowedUpdates.length||!allowedUpdates.every(x=>info.result.allowed_updates.includes(x)))return fail(503,'Не удалось подтвердить webhook.');
  const menu=await telegramCall(env,'setChatMenuButton',{menu_button:{type:'web_app',text:'Кабинет',web_app:{url:MINI_URL}}},fetcher);
  if(!menu.ok||menu.result!==true)return fail(503,'Webhook подтверждён, но меню не настроено.');
  return ok({configured:true,username:BOT,webhook:url,pending:count(info.result.pending_update_count)});
}
