import {bookingStudentSummary} from './lessonBooking.js';
import {checkRateLimit,getJwtSecret,getTelegramBrowserJwtSecret,signJWT,timingSafeEqual,telegramAccessGuard} from './auth.js';
import {getStudentAssignment,getStudentAssignments} from './managedStudents.js';
import {assignTelegramVocab,listTelegramVocabCollections,getOrStartTelegramVocab,answerTelegramVocab,advanceTelegramVocab} from './telegramVocab.js';

const BOT='lessonenginebot';
const SITE='https://lessons.smyaglikovs.workers.dev';
const PAIR_TTL=15*60,HANDOFF_TTL=120,SESSION_TTL=30*86400,LEASE_TTL=40;
const now=()=>Math.floor(Date.now()/1000);
const changed=r=>Number(r?.meta?.changes??r?.changes??0);
const success=data=>({status:200,data:{success:true,...data}});
const fail=(status,error,code)=>({status,data:{success:false,error,...(code?{code}:{})}});
const missing=()=>fail(404,'Не найдено или нет доступа.','not_found');
const unlinked=()=>fail(401,'Сначала свяжите Telegram с личным кабинетом.','not_linked');
const conflict=()=>fail(409,'Состояние уже изменилось. Обновите кабинет.','conflict');
const studentOk=id=>typeof id==='string'&&/^usr_managed_[a-f0-9-]{36}$/.test(id);
const pairOk=id=>typeof id==='string'&&/^tgp_[a-f0-9-]{36}$/.test(id);
const assignmentOk=id=>typeof id==='string'&&/^asn_[a-f0-9-]{36}$/.test(id);
const collectionOk=id=>typeof id==='string'&&/^tvc_[a-f0-9-]{36}$/.test(id);
const tokenOk=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);
const idText=value=>{
  const id=typeof value==='number'&&Number.isSafeInteger(value)?String(value):value;
  return typeof id==='string'&&/^[1-9][0-9]{0,15}$/.test(id)&&Number.isSafeInteger(Number(id))?id:null;
};
const positiveId=value=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0;
const safeName=v=>typeof v==='string'?Array.from(v.replace(/[\x00-\x1f\x7f-\x9f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,' ').replace(/\s+/gu,' ').trim()).slice(0,120).join(''):'Telegram';
const randomToken=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
const digest=async token=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
const identity=p=>{const user=idText(p?.telegramUserId),chat=idText(p?.chatId??p?.telegramUserId);return user&&chat===user?{user,chat}:null;};
const ownerOf=user=>user?.isMaster||user?.role==='admin'?'master_owner':user?.role==='teacher'&&user.id;
const managed=user=>user?.role==='student'&&user.managedStudent===true&&studentOk(user.id);
const tgGuard=l=>({studentVersion:Number(l.student_version),telegramLinkId:l.id});
const webGuard=u=>({studentVersion:Number(u.sessionVersion),...(u.telegramOrigin?{telegramLinkId:u.telegramLinkId}:{})});
const authGuard=l=>telegramAccessGuard({telegramOrigin:true,telegramLinkId:l.id,id:l.student_id,sessionVersion:Number(l.student_version)});

export async function ensureTelegramBridgeTables(env){
  const db=env.DB;
  for(const sql of [
    `CREATE TABLE IF NOT EXISTS telegram_pairings (
      id TEXT PRIMARY KEY,student_id TEXT NOT NULL UNIQUE,teacher_id TEXT NOT NULL,
      student_version INTEGER NOT NULL,token_hash TEXT UNIQUE,expires_at INTEGER NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('issued','claimed','consented')),
      telegram_user_id TEXT,chat_id TEXT,display_name TEXT,approve_attempts INTEGER NOT NULL DEFAULT 0,
      approval_mode TEXT NOT NULL DEFAULT 'code' CHECK(approval_mode IN ('code','auto'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_telegram_pair_user ON telegram_pairings(telegram_user_id,expires_at)`,
    `CREATE TABLE IF NOT EXISTS telegram_links (
      id TEXT PRIMARY KEY,student_id TEXT NOT NULL UNIQUE,teacher_id TEXT NOT NULL,
      student_version INTEGER NOT NULL,telegram_user_id TEXT NOT NULL UNIQUE,chat_id TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,linked_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS telegram_hubs (
      telegram_user_id TEXT PRIMARY KEY,chat_id TEXT NOT NULL,link_id TEXT NOT NULL,
      message_id INTEGER,kind TEXT,screen TEXT NOT NULL DEFAULT 'home',
      revision INTEGER NOT NULL DEFAULT 0,lease TEXT,lease_until INTEGER,updated_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS telegram_handoffs (
      token_hash TEXT PRIMARY KEY,link_id TEXT NOT NULL,student_id TEXT NOT NULL,student_version INTEGER NOT NULL,
      assignment_id TEXT,expires_at INTEGER NOT NULL,consumed_at INTEGER
    )`,
    `CREATE INDEX IF NOT EXISTS idx_telegram_handoff_link ON telegram_handoffs(link_id,expires_at)`,
    `CREATE TABLE IF NOT EXISTS telegram_updates (
      id TEXT PRIMARY KEY,done INTEGER NOT NULL DEFAULT 0,lease TEXT NOT NULL,lease_until INTEGER NOT NULL,expires_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_telegram_updates_expiry ON telegram_updates(expires_at)`
  ])await db.prepare(sql).run();
  const hasMode=async()=>((await db.prepare('PRAGMA table_info(telegram_pairings)').all()).results||[]).some(c=>c.name==='approval_mode');
  if(!await hasMode()){
    try{await db.prepare("ALTER TABLE telegram_pairings ADD COLUMN approval_mode TEXT NOT NULL DEFAULT 'code' CHECK(approval_mode IN ('code','auto'))").run();}
    catch(error){if(!await hasMode())throw error;}
  }
}

const activeJoin=`FROM telegram_links l JOIN managed_students m
  ON m.id=l.student_id AND m.teacher_id=l.teacher_id AND m.session_version=l.student_version
  WHERE m.archived_at IS NULL`;
async function activeLink(db,who){
  if(!who)return null;
  return db.prepare(`SELECT l.id,l.student_id,l.teacher_id,l.student_version,l.telegram_user_id,l.chat_id,m.name ${activeJoin}
    AND l.telegram_user_id=? AND l.chat_id=?`).bind(who.user,who.chat).first();
}
async function ownerStudent(db,owner,id){
  if(!studentOk(id))return null;
  return db.prepare('SELECT id,name,archived_at,session_version FROM managed_students WHERE id=? AND teacher_id=?').bind(id,owner).first();
}
async function teacherStatus(db,owner,id){
  const m=await ownerStudent(db,owner,id);if(!m)return missing();
  const link=await db.prepare('SELECT display_name,student_version FROM telegram_links WHERE student_id=? AND teacher_id=?').bind(id,owner).first();
  const pending=await db.prepare('SELECT id,state,display_name,expires_at,approve_attempts,approval_mode FROM telegram_pairings WHERE student_id=? AND teacher_id=? AND student_version=? AND expires_at>?').bind(id,owner,m.session_version,now()).first();
  // Never send Telegram numeric IDs, token hashes or consent codes to a
  // teacher view. Legacy pending requests may still use the old code mode.
  if(link)return success({state:m.archived_at||link.student_version!==m.session_version?'revoked':'linked',displayName:safeName(link.display_name)});
  if(m.archived_at)return success({state:'archived'});
  if(pending)return success({state:pending.state,pairId:pending.id,displayName:pending.display_name?safeName(pending.display_name):'',expiresAt:pending.expires_at,locked:pending.approval_mode==='code'&&pending.approve_attempts>=5,...(pending.state==='issued'?{}:{approvalMode:pending.approval_mode})});
  return success({state:'unlinked'});
}
async function issuePairing(env,owner,id){
  if(!getJwtSecret(env))return fail(503,'Вход не настроен.');
  if(!studentOk(id))return missing();
  const db=env.DB,m=await ownerStudent(db,owner,id);
  if(!m||m.archived_at)return missing();
  if(await db.prepare('SELECT id FROM telegram_links WHERE student_id=?').bind(id).first())return fail(409,'Сначала отключите прежнюю привязку Telegram.');
  const token=randomToken(),pairId='tgp_'+crypto.randomUUID(),expiresAt=now()+PAIR_TTL;
  const r=await db.prepare(`INSERT INTO telegram_pairings (id,student_id,teacher_id,student_version,token_hash,expires_at,state,approval_mode)
    SELECT ?,m.id,m.teacher_id,m.session_version,?,?,'issued','auto' FROM managed_students m
    WHERE m.id=? AND m.teacher_id=? AND m.archived_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM telegram_links WHERE student_id=m.id)
    ON CONFLICT(student_id) DO UPDATE SET id=excluded.id,teacher_id=excluded.teacher_id,student_version=excluded.student_version,
      token_hash=excluded.token_hash,expires_at=excluded.expires_at,state='issued',telegram_user_id=NULL,chat_id=NULL,display_name=NULL,approve_attempts=0,approval_mode='auto'`)
    .bind(pairId,await digest(token),expiresAt,id,owner).run();
  if(!changed(r))return conflict();
  return success({url:'https://t.me/'+BOT+'?start='+token,expiresAt});
}

export async function claimPairing(env,p){
  const who=identity(p),mode=p?.approvalMode==='auto'?'auto':'code';
  if(!who||!tokenOk(p?.token)||!getJwtSecret(env))return fail(400,'Приглашение недействительно.');
  const row=await env.DB.prepare(`UPDATE telegram_pairings
    SET state='claimed',token_hash=NULL,telegram_user_id=?,chat_id=?,display_name=?,approval_mode=CASE WHEN approval_mode='auto' AND ?='auto' THEN 'auto' ELSE 'code' END
    WHERE token_hash=? AND state='issued' AND expires_at>?
      AND EXISTS(SELECT 1 FROM managed_students m WHERE m.id=student_id AND m.teacher_id=telegram_pairings.teacher_id AND m.session_version=student_version AND m.archived_at IS NULL)
      AND NOT EXISTS(SELECT 1 FROM telegram_links WHERE telegram_user_id=? OR student_id=telegram_pairings.student_id)
    RETURNING id,approval_mode`).bind(who.user,who.chat,safeName(p.displayName)||'Telegram',mode,await digest(p.token),now(),who.user).first();
  return row?success({pairId:row.id,approvalMode:row.approval_mode,message:row.approval_mode==='auto'?'Подключите личный кабинет.':'Подтвердите привязку Telegram к личному кабинету. Учитель проверит ваш код.'}):fail(409,'Приглашение истекло, уже использовано или аккаунт связан. Попросите новое.');
}
async function consentCode(env,pair){
  const secret=getJwtSecret(env);if(!secret)return null;
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('lesson-engine/telegram-pair-code/v1:'+pair.id+':'+pair.telegram_user_id));
  return String(new DataView(sig).getUint32(0)%1000000).padStart(6,'0');
}
// Automatic binding ONLY for invitations claimed by the new transport and
// presented with its explicit auto-consent prompt. Legacy claimed requests
// retain their code requirement, including during a staged rollout.
async function autoConsent(env,p,who){
  const db=env.DB;
  // A pair ID is a random UUID, never an auth credential. Its deterministic
  // link ID makes exact consent retries idempotent without extra stored data;
  // a stale callback cannot accidentally confirm a different active link.
  const linkId='tgl_'+p.pairId.slice(4),stamp=now();
  const results=await db.batch([
    db.prepare(`INSERT INTO telegram_links (id,student_id,teacher_id,student_version,telegram_user_id,chat_id,display_name,linked_at)
      SELECT ?,p.student_id,p.teacher_id,p.student_version,p.telegram_user_id,p.chat_id,COALESCE(p.display_name,'Telegram'),?
      FROM telegram_pairings p JOIN managed_students m ON m.id=p.student_id AND m.teacher_id=p.teacher_id AND m.session_version=p.student_version
      WHERE p.id=? AND p.telegram_user_id=? AND p.chat_id=? AND p.approval_mode='auto' AND p.state='claimed'
        AND p.expires_at>? AND m.archived_at IS NULL
      ON CONFLICT DO NOTHING`).bind(linkId,stamp,p.pairId,who.user,who.chat,stamp),
    db.prepare('DELETE FROM telegram_pairings WHERE id=? AND telegram_user_id=? AND chat_id=? AND EXISTS(SELECT 1 FROM telegram_links WHERE id=?)')
      .bind(p.pairId,who.user,who.chat,linkId)
  ]);
  if(changed(results[0]))return success({linked:true,linkId});
  // Only an exact, currently active record of THIS consent is a success.
  const l=await activeLink(db,who);
  return l?.id===linkId?success({linked:true,linkId}):conflict();
}
export async function consentPairing(env,p){
  const who=identity(p);if(!who||!pairOk(p?.pairId)||!getJwtSecret(env))return missing();
  const db=env.DB;
  const pending=await db.prepare('SELECT approval_mode FROM telegram_pairings WHERE id=? AND telegram_user_id=? AND chat_id=?').bind(p.pairId,who.user,who.chat).first();
  if(pending?.approval_mode==='auto'||!pending&&p?.approvalMode==='auto'){
    if(p?.approvalMode!=='auto')return conflict();
    return autoConsent(env,p,who);
  }
  // Existing code participants remain compatible; a newer client opening an
  // OLD code prompt still receives the old code, never silently auto-links.
  const r=await db.prepare(`UPDATE telegram_pairings SET state='consented'
    WHERE id=? AND telegram_user_id=? AND chat_id=? AND approval_mode='code' AND state IN ('claimed','consented') AND expires_at>?
      AND EXISTS(SELECT 1 FROM managed_students m WHERE m.id=student_id AND m.teacher_id=telegram_pairings.teacher_id AND m.session_version=student_version AND m.archived_at IS NULL)
      AND NOT EXISTS(SELECT 1 FROM telegram_links WHERE telegram_user_id=? OR student_id=telegram_pairings.student_id)
    RETURNING id,telegram_user_id`).bind(p.pairId,who.user,who.chat,now(),who.user).first();
  return r?success({code:await consentCode(env,r),message:'Сообщите этот код преподавателю лично. После подтверждения откройте /menu.'}):conflict();
}
async function rejectPairing(env,owner,p){
  if(!pairOk(p?.pairId)||!studentOk(p?.studentId))return fail(400,'Приглашение недействительно.');
  const result=await env.DB.prepare(`DELETE FROM telegram_pairings WHERE id=? AND student_id=? AND teacher_id=?
    AND EXISTS(SELECT 1 FROM managed_students m WHERE m.id=student_id AND m.teacher_id=telegram_pairings.teacher_id AND m.session_version=student_version AND m.archived_at IS NULL)`)
    .bind(p.pairId,p.studentId,owner).run();
  return changed(result)?success({revoked:true}):conflict();
}
async function approvePairing(env,owner,p){
  if(!pairOk(p?.pairId)||typeof p?.code!=='string'||!/^\d{6}$/.test(p.code)||!getJwtSecret(env))return fail(400,'Введите 6-значный код от ученика.');
  const db=env.DB;
  // Persist the attempt budget, independent of edge isolate or IP.
  const row=await db.prepare(`UPDATE telegram_pairings SET approve_attempts=approve_attempts+1
    WHERE id=? AND teacher_id=? AND approval_mode='code' AND state='consented' AND expires_at>? AND approve_attempts<5
      AND EXISTS(SELECT 1 FROM managed_students m WHERE m.id=student_id AND m.teacher_id=telegram_pairings.teacher_id AND m.session_version=student_version AND m.archived_at IS NULL)
    RETURNING id,student_id,telegram_user_id,chat_id`).bind(p.pairId,owner,now()).first();
  if(!row)return conflict();
  if(!timingSafeEqual(await consentCode(env,row),p.code))return fail(400,'Неверный код. Уточните его у ученика.');
  const linkId='tgl_'+crypto.randomUUID();
  const results=await db.batch([
    db.prepare(`INSERT INTO telegram_links (id,student_id,teacher_id,student_version,telegram_user_id,chat_id,display_name,linked_at)
      SELECT ?,p.student_id,p.teacher_id,p.student_version,p.telegram_user_id,p.chat_id,COALESCE(p.display_name,'Telegram'),?
      FROM telegram_pairings p JOIN managed_students m ON m.id=p.student_id AND m.teacher_id=p.teacher_id AND m.session_version=p.student_version
      WHERE p.id=? AND p.teacher_id=? AND p.approval_mode='code' AND p.state='consented' AND p.expires_at>? AND m.archived_at IS NULL
      ON CONFLICT DO NOTHING`).bind(linkId,now(),p.pairId,owner,now()),
    db.prepare('DELETE FROM telegram_pairings WHERE id=? AND EXISTS(SELECT 1 FROM telegram_links WHERE id=?)').bind(p.pairId,linkId)
  ]);
  if(!changed(results[0]))return fail(409,'Это приглашение или Telegram уже связано. Обновите карточку.');
  // Consent was explicit and the teacher verified the code. Refresh is best
  // effort and never rolls back the durable link.
  const delivery=await refreshLinked(env,row);
  return success({linked:true,delivered:delivery.status===200,message:delivery.status===200?'Telegram подключён. Кабинет обновлён.':'Telegram подключён. Ученик может открыть /menu.'});
}
async function clearRemoteHub(env,hub){
  if(!env.TELEGRAM||!hub?.message_id)return;
  try{await env.TELEGRAM.revokeHub({telegramUserId:hub.telegram_user_id,chatId:hub.chat_id,messageId:hub.message_id,kind:hub.kind});}catch{/* Revocation is already durable in D1. */}
}
export async function revokeStaleTelegramHub(env,studentId){
  if(env.TELEGRAM_ENABLED!=='true'||!env.TELEGRAM||!studentOk(studentId))return;
  const db=env.DB;
  try{
    const row=await db.prepare(`SELECT l.id,h.telegram_user_id,h.chat_id,h.message_id,h.kind FROM telegram_links l
      JOIN managed_students m ON m.id=l.student_id LEFT JOIN telegram_hubs h ON h.link_id=l.id
      WHERE l.student_id=? AND (m.archived_at IS NOT NULL OR m.session_version<>l.student_version)`).bind(studentId).first();
    if(!row)return;
    await db.batch([db.prepare('DELETE FROM telegram_handoffs WHERE link_id=?').bind(row.id),db.prepare('DELETE FROM telegram_hubs WHERE link_id=?').bind(row.id)]);
    await clearRemoteHub(env,row);
  }catch{/* Existing V2 action remains successful. */}
}
async function unlink(env,{studentId,owner,who,expectedLinkId}){
  const db=env.DB;
  let row=null;
  if(who)row=await db.prepare('SELECT id,student_id,telegram_user_id FROM telegram_links WHERE telegram_user_id=? AND chat_id=?').bind(who.user,who.chat).first();
  else if(owner){if(!await ownerStudent(db,owner,studentId))return missing();row=await db.prepare('SELECT id,student_id,telegram_user_id FROM telegram_links WHERE student_id=? AND teacher_id=?').bind(studentId,owner).first();}
  else row=await db.prepare('SELECT id,student_id,telegram_user_id FROM telegram_links WHERE student_id=?').bind(studentId).first();
  if(expectedLinkId&&row?.id!==expectedLinkId)return unlinked();
  if(who&&!row){
    // If consent races cancellation, either this removes the pending row
    // before auto-bind, or the second read sees and revokes the fresh link.
    await db.prepare("DELETE FROM telegram_pairings WHERE telegram_user_id=? AND chat_id=? AND state IN ('claimed','consented')").bind(who.user,who.chat).run();
    row=await db.prepare('SELECT id,student_id,telegram_user_id FROM telegram_links WHERE telegram_user_id=? AND chat_id=?').bind(who.user,who.chat).first();
  }
  if(!row){
    // Owner/student can cancel their outstanding pairing even before linking.
    if(studentOk(studentId))await db.prepare('DELETE FROM telegram_pairings WHERE student_id=?').bind(studentId).run();
    return success({unlinked:true});
  }
  const hub=await db.prepare('SELECT telegram_user_id,chat_id,message_id,kind FROM telegram_hubs WHERE link_id=?').bind(row.id).first();
  await db.batch([
    db.prepare('DELETE FROM telegram_handoffs WHERE link_id=?').bind(row.id),
    db.prepare('DELETE FROM telegram_hubs WHERE link_id=?').bind(row.id),
    db.prepare('DELETE FROM telegram_links WHERE id=?').bind(row.id),
    db.prepare('DELETE FROM telegram_pairings WHERE student_id=?').bind(row.student_id)
  ]);
  await clearRemoteHub(env,hub);
  return success({unlinked:true});
}
export async function unlinkTelegram(env,p){const who=identity(p);return who?unlink(env,{who}):missing();}

export async function claimUpdate(env,p){
  const id=idText(p?.updateId);if(!id)return {status:'done'};
  const stamp=now(),db=env.DB,lease=randomToken();
  // A bounded periodic cleanup, avoiding unbounded history on Free D1.
  if(Number(id)%64===0)await db.prepare('DELETE FROM telegram_updates WHERE id IN (SELECT id FROM telegram_updates WHERE expires_at<? LIMIT 128)').bind(stamp).run();
  const r=await db.prepare(`INSERT INTO telegram_updates (id,done,lease,lease_until,expires_at) VALUES (?,0,?,?,?)
    ON CONFLICT(id) DO UPDATE SET lease=excluded.lease,lease_until=excluded.lease_until,expires_at=excluded.expires_at
    WHERE telegram_updates.done=0 AND telegram_updates.lease_until<=?
    RETURNING id`).bind(id,lease,stamp+60,stamp+7*86400,stamp).first();
  if(r)return {status:'acquired',lease};
  const existing=await db.prepare('SELECT done FROM telegram_updates WHERE id=?').bind(id).first();
  return {status:existing?.done?'done':'busy'};
}
export async function finishUpdate(env,p){
  const id=idText(p?.updateId);if(!id||!tokenOk(p?.lease))return {status:'done'};
  await env.DB.prepare('UPDATE telegram_updates SET done=?,lease_until=0 WHERE id=? AND lease=? AND done=0').bind(p?.success===true?1:0,id,p.lease).run();
  return {status:'done'};
}
const hubView=row=>row?{message_id:row.message_id??null,kind:row.kind||null,screen:row.screen||'home',revision:Number(row.revision)}:null;
export async function getCabinet(env,p){
  const who=identity(p);if(!who)return unlinked();
  const db=env.DB,link=await activeLink(db,who);
  if(!link){
    const pending=await db.prepare(`SELECT p.id,p.state,p.approval_mode FROM telegram_pairings p JOIN managed_students m ON m.id=p.student_id AND m.teacher_id=p.teacher_id AND m.session_version=p.student_version
      WHERE p.telegram_user_id=? AND p.chat_id=? AND p.expires_at>? AND m.archived_at IS NULL`).bind(who.user,who.chat,now()).first();
    return success({linked:false,pending:Boolean(pending),pairId:pending?.id||null,consented:pending?.state==='consented',...(pending?{approvalMode:pending.approval_mode}:{})});
  }
  const [assignments,vocab,hub,stats,booking]=await Promise.all([
    getStudentAssignments(db,link.student_id,authGuard(link)),
    listTelegramVocabCollections(env,link.student_id,tgGuard(link)),
    db.prepare('SELECT message_id,kind,screen,revision FROM telegram_hubs WHERE link_id=? AND telegram_user_id=?').bind(link.id,who.user).first(),
    db.prepare(`SELECT COUNT(*) AS assigned,SUM(CASE WHEN submission_id IS NOT NULL THEN 1 ELSE 0 END) AS submitted
      FROM student_assignments WHERE student_id=?`).bind(link.student_id).first(),
    bookingStudentSummary(env,{id:link.student_id,role:'student',managedStudent:true,sessionVersion:Number(link.student_version),telegramOrigin:true,telegramLinkId:link.id}).catch(()=>null)
  ]);
  if((await activeLink(db,who))?.id!==link.id)return unlinked();
  // Only lesson locators and title/status, never submitted answers, teacher
  // identities or session IDs. Web handoffs are created on explicit action.
  return success({linked:true,linkId:link.id,mediaPanels:true,name:link.name,assignments:assignments.map(a=>({id:a.id,title:a.title,level:a.level,status:a.status})),
    collections:vocab.data?.collections||[],...(booking?.status===200?{booking:{nextLesson:booking.data.nextLesson,pending:booking.data.pending}}:{}),stats:{assigned:Number(stats?.assigned||0),submitted:Number(stats?.submitted||0)},hub:hubView(hub)});
}

export async function reserveHub(env,p){
  const who=identity(p),db=env.DB,link=await activeLink(db,who);if(!link||p?.expectedLinkId!==link.id)return unlinked();
  const stamp=now(),lease=randomToken();
  const row=await db.prepare(`INSERT INTO telegram_hubs (telegram_user_id,chat_id,link_id,screen,revision,lease,lease_until,updated_at)
    SELECT l.telegram_user_id,l.chat_id,l.id,'home',0,?,?,? FROM telegram_links l
    JOIN managed_students m ON m.id=l.student_id AND m.session_version=l.student_version AND m.teacher_id=l.teacher_id
    WHERE l.id=? AND l.telegram_user_id=? AND l.chat_id=? AND m.archived_at IS NULL
    ON CONFLICT(telegram_user_id) DO UPDATE SET
      chat_id=excluded.chat_id,link_id=excluded.link_id,
      message_id=CASE WHEN telegram_hubs.link_id=excluded.link_id THEN telegram_hubs.message_id ELSE NULL END,
      kind=CASE WHEN telegram_hubs.link_id=excluded.link_id THEN telegram_hubs.kind ELSE NULL END,
      screen=CASE WHEN telegram_hubs.link_id=excluded.link_id THEN telegram_hubs.screen ELSE 'home' END,
      revision=CASE WHEN telegram_hubs.link_id=excluded.link_id THEN telegram_hubs.revision ELSE 0 END,
      lease=excluded.lease,lease_until=excluded.lease_until,updated_at=excluded.updated_at
    WHERE telegram_hubs.link_id<>excluded.link_id OR telegram_hubs.lease IS NULL OR telegram_hubs.lease_until<=?
    RETURNING message_id,kind,screen,revision`).bind(lease,stamp+LEASE_TTL,stamp,link.id,who.user,who.chat,stamp).first();
  if(row)return success({reserved:true,lease,hub:hubView(row)});
  const hub=await db.prepare('SELECT message_id,kind,screen,revision FROM telegram_hubs WHERE telegram_user_id=? AND link_id=?').bind(who.user,link.id).first();
  return success({reserved:false,hub:hubView(hub)});
}
export async function recordHub(env,p){
  const who=identity(p),db=env.DB,link=await activeLink(db,who);
  if(!link||!tokenOk(p?.lease))return unlinked();
  if(p.release===true){
    await db.prepare('UPDATE telegram_hubs SET lease=NULL,lease_until=NULL WHERE telegram_user_id=? AND link_id=? AND lease=?')
      .bind(who.user,link.id,p.lease).run();
    return success({});
  }
  if(!positiveId(p.messageId)||!['widget','text','photo','text_fallback'].includes(p.kind)||typeof p.screen!=='string'||p.screen.length>160||
     !Number.isSafeInteger(p.expectedRevision)||p.expectedRevision<0||
     !(p.expectedMessageId===null||positiveId(p.expectedMessageId)))return fail(400,'Некорректное состояние панели.');
  const row=await db.prepare(`UPDATE telegram_hubs SET message_id=?,kind=?,screen=?,revision=revision+1,lease=NULL,lease_until=NULL,updated_at=?
    WHERE telegram_user_id=? AND link_id=? AND lease=? AND lease_until>? AND revision=? AND message_id IS ?
      AND EXISTS(SELECT 1 FROM telegram_links l JOIN managed_students m ON m.id=l.student_id AND m.session_version=l.student_version AND m.teacher_id=l.teacher_id WHERE l.id=link_id AND m.archived_at IS NULL)
    RETURNING message_id,kind,screen,revision`).bind(p.messageId,p.kind,p.screen,now(),who.user,link.id,p.lease,now(),p.expectedRevision,p.expectedMessageId).first();
  return row?success({hub:hubView(row)}):conflict();
}

export async function createWebHandoff(env,p){
  const who=identity(p),db=env.DB,link=await activeLink(db,who);
  if(!link||!getJwtSecret(env))return unlinked();
  let assignmentId=null;
  if(p?.assignmentId!=null){
    if(!assignmentOk(p.assignmentId))return missing();
    const a=await getStudentAssignment(db,link.student_id,p.assignmentId,authGuard(link));
    if(!a||a.status==='unavailable')return missing();
    assignmentId=a.id;
  }
  const token=randomToken(),stamp=now();
  // Retire expired and previously unconsumed handoffs of this link. No
  // long-lived authorization secret or stable learner ID is in the URL.
  const results=await db.batch([
    db.prepare('DELETE FROM telegram_handoffs WHERE link_id=? AND (expires_at<=? OR consumed_at IS NULL)').bind(link.id,stamp),
    db.prepare(`INSERT INTO telegram_handoffs (token_hash,link_id,student_id,student_version,assignment_id,expires_at)
      SELECT ?,l.id,l.student_id,l.student_version,?,? FROM telegram_links l JOIN managed_students m
      ON m.id=l.student_id AND m.session_version=l.student_version
      WHERE l.id=? AND m.archived_at IS NULL`).bind(await digest(token),assignmentId,stamp+HANDOFF_TTL,link.id)
  ]);
  if(!changed(results[1]))return unlinked();
  const origin=env.LESSON_ORIGIN||SITE;
  return success({url:origin+'/#telegram-access='+token,expiresAt:stamp+HANDOFF_TTL});
}
async function redeemHandoff(env,token){
  const secret=await getTelegramBrowserJwtSecret(env);
  if(!secret)return fail(503,'Вход не настроен.');
  if(!tokenOk(token))return fail(400,'Ссылка недействительна.');
  const db=env.DB,stamp=now();
  const row=await db.prepare(`UPDATE telegram_handoffs SET consumed_at=?
    WHERE token_hash=? AND expires_at>? AND consumed_at IS NULL
      AND EXISTS(SELECT 1 FROM telegram_links l JOIN managed_students m
        ON m.id=l.student_id AND m.session_version=l.student_version
        WHERE l.id=link_id AND l.student_id=telegram_handoffs.student_id AND l.student_version=telegram_handoffs.student_version AND m.archived_at IS NULL)
    RETURNING student_id,student_version,assignment_id,link_id`).bind(stamp,await digest(token),stamp).first();
  if(!row)return fail(401,'Ссылка истекла или уже использована. Откройте новую в Telegram.');
  const student=await db.prepare(`UPDATE managed_students SET activated_at=COALESCE(activated_at,?)
    WHERE id=? AND session_version=? AND archived_at IS NULL
      AND EXISTS(SELECT 1 FROM telegram_links l WHERE l.id=? AND l.student_id=managed_students.id AND l.student_version=managed_students.session_version)
    RETURNING id,name,session_version`)
    .bind(stamp,row.student_id,row.student_version,row.link_id).first();
  if(!student)return unlinked();
  const user={id:student.id,name:student.name,role:'student',isMaster:false,managedStudent:true,sessionVersion:Number(student.session_version),telegramOrigin:true};
  // Separate Telegram signing domain: unlink revokes these sessions without
  // rotating independently issued direct browser sessions.
  return success({token:await signJWT({...user,telegramLinkId:row.link_id},secret,SESSION_TTL),user,targetPath:row.assignment_id?'/?assignment='+encodeURIComponent(row.assignment_id):'/student'});
}

export async function getOrStartVocab(env,p){const l=await activeLink(env.DB,identity(p));return l?getOrStartTelegramVocab(env,l.student_id,p.collectionId,tgGuard(l)):unlinked();}
export async function answerVocab(env,p){const l=await activeLink(env.DB,identity(p));return l?answerTelegramVocab(env,l.student_id,p.collectionId,p,tgGuard(l)):unlinked();}
export async function advanceVocab(env,p){const l=await activeLink(env.DB,identity(p));return l?advanceTelegramVocab(env,l.student_id,p.collectionId,p,tgGuard(l)):unlinked();}

async function refreshLinked(env,link){
  if(!env.TELEGRAM)return fail(503,'Telegram ещё не настроен.');
  try{
    const r=await env.TELEGRAM.refreshStudent({telegramUserId:link.telegram_user_id,chatId:link.chat_id});
    if(r?.status===200)return success({delivered:true});
    return fail(503,'Назначение сохранено. Telegram не подтвердил обновление панели.');
  }catch{return fail(503,'Назначение сохранено. Telegram не подтвердил обновление панели.');}
}
async function teacherSend(env,owner,id,kind){
  const db=env.DB;
  if(kind==='assignment'&&!assignmentOk(id)||kind==='collection'&&!collectionOk(id))return missing();
  const table=kind==='assignment'?'student_assignments':'telegram_vocab_collections';
  const link=await db.prepare(`SELECT l.telegram_user_id,l.chat_id ${activeJoin}
    AND l.teacher_id=? AND EXISTS(SELECT 1 FROM ${table} a WHERE a.id=? AND a.teacher_id=l.teacher_id AND a.student_id=l.student_id)`).bind(owner,id).first();
  return link?refreshLinked(env,link):fail(404,'Назначение не найдено или Telegram ученика не связан.');
}

// HTTP surface for the existing website only; Telegram transport uses
// the private named WorkerEntrypoint, never these routes as a proxy.
export async function telegramPlatformRoutes(request,env,path,user,readJson,reply,ip){
  const method=request.method,url=new URL(request.url);
  const out=r=>reply(r.data,r.status);
  if(env.TELEGRAM_ENABLED!=='true')return out(fail(503,'Telegram и персональные коллекции ещё не включены.','feature_disabled'));
  if(path==='/api/auth/telegram-handoff'){
    if(method!=='POST')return out(fail(405,'Метод не поддерживается.'));
    if(!checkRateLimit('tg_handoff:'+ip,20,60000).allowed)return out(fail(429,'Слишком много попыток.'));
    return out(await redeemHandoff(env,(await readJson(request,2048))?.token));
  }
  if(path==='/api/owner/telegram/configure'){
    if(method!=='POST'||!user?.isMaster||user.id!=='master_owner')return out(fail(403,'Только владелец.'));
    if((await readJson(request,2048))?.confirm!==true)return out(fail(400,'Подтвердите настройку webhook.'));
    if(!env.TELEGRAM)return out(fail(503,'Worker Telegram не подключён.'));
    try{const r=await env.TELEGRAM.configureWebhook();return out(r?.status===200?success({configured:true}):fail(503,'Telegram не подтвердил настройку.'));}catch{return out(fail(503,'Telegram не подтвердил настройку.'));}
  }
  if(path.startsWith('/api/teacher/telegram/')){
    const owner=ownerOf(user);if(!owner)return out(fail(403,'Требуется вход преподавателя.'));
    const action=path.slice('/api/teacher/telegram/'.length);
    if(action==='status'&&method==='GET')return out(await teacherStatus(env.DB,owner,url.searchParams.get('studentId')));
    if(method!=='POST')return out(fail(405,'Метод не поддерживается.'));
    const p=await readJson(request,4096);
    if(action==='pair')return out(await issuePairing(env,owner,p?.studentId));
    if(action==='approve')return out(await approvePairing(env,owner,p));
    if(action==='reject')return out(await rejectPairing(env,owner,p));
    if(action==='unlink')return out(await unlink(env,{owner,studentId:p?.studentId}));
    if(action==='send')return out(await teacherSend(env,owner,p?.assignmentId,'assignment'));
    if(action==='collections')return out(await assignTelegramVocab(env,owner,p?.studentId,p?.lessonId));
    if(action==='send-collection')return out(await teacherSend(env,owner,p?.collectionId,'collection'));
    return out(missing());
  }
  if(path.startsWith('/api/student/telegram/')||path==='/api/student/vocab-collections'||path.startsWith('/api/student/vocab-collections/')){
    if(!managed(user))return out(fail(401,'Войдите в личный кабинет ученика.'));
    if(path==='/api/student/telegram/status'&&method==='GET'){
      const l=await env.DB.prepare('SELECT display_name,student_version FROM telegram_links WHERE student_id=?').bind(user.id).first();
      return out(success({linked:Boolean(l&&l.student_version===user.sessionVersion),displayName:l?.display_name||''}));
    }
    if(path==='/api/student/telegram/unlink'&&method==='POST')return out(await unlink(env,{studentId:user.id,expectedLinkId:user.telegramOrigin?user.telegramLinkId:null}));
    if(path==='/api/student/vocab-collections'&&method==='GET')return out(await listTelegramVocabCollections(env,user.id,webGuard(user)));
    const match=/^\/api\/student\/vocab-collections\/([^/]+)\/(start|answer|advance)$/.exec(path);
    if(match&&method==='POST'){
      const [,id,action]=match,p=await readJson(request,6000);
      if(action==='start')return out(await getOrStartTelegramVocab(env,user.id,id,webGuard(user)));
      if(action==='answer')return out(await answerTelegramVocab(env,user.id,id,p,webGuard(user)));
      return out(await advanceTelegramVocab(env,user.id,id,p,webGuard(user)));
    }
    return out(missing());
  }
  return null;
}
