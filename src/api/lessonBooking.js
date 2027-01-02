import { checkRateLimit, telegramAccessGuard } from './auth.js';
import {bookingZone,validBookingSlot,MAX_BOOKING_DAYS,MAX_BOOKING_SLOTS} from '../bookingGridTime.js';

const now=()=>Math.floor(Date.now()/1000),DAY=86400,MAX_DAYS=MAX_BOOKING_DAYS;
const idOK=(id,prefix)=>typeof id==='string'&&new RegExp('^'+prefix+'_[a-f0-9-]{36}$').test(id);
const teacherOf=u=>u?.isMaster||u?.role==='admin'?'master_owner':u?.role==='teacher'&&u.id;
const managed=u=>u?.role==='student'&&u.managedStudent===true&&typeof u.id==='string'&&/^usr_managed_[a-f0-9-]{36}$/.test(u.id)&&Number.isSafeInteger(u.sessionVersion);
const result=(status,data)=>({status,data});
const ok=data=>result(200,{success:true,...data});
const fail=(status,error)=>result(status,{success:false,error});
const conflict=(message='Расписание изменилось. Обновите список и попробуйте ещё раз.')=>fail(409,message);
const changed=r=>Number(r?.meta?.changes??r?.changes??0);
const missing=()=>fail(404,'Не найдено или нет доступа.');
const queries=[
 `CREATE TABLE IF NOT EXISTS lesson_booking_preferences(teacher_id TEXT PRIMARY KEY,time_zone TEXT NOT NULL,created_at INTEGER NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS lesson_booking_slots(
  id TEXT PRIMARY KEY,teacher_id TEXT NOT NULL,starts_at INTEGER NOT NULL,ends_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,closed_at INTEGER,CHECK(ends_at>starts_at))`,
 `CREATE INDEX IF NOT EXISTS idx_lbs_owner_time ON lesson_booking_slots(teacher_id,starts_at,ends_at)`,
 `CREATE TABLE IF NOT EXISTS lesson_booking_requests(
  id TEXT PRIMARY KEY,teacher_id TEXT NOT NULL,student_id TEXT NOT NULL,client_key TEXT NOT NULL,
  candidate_ids TEXT NOT NULL CHECK(json_valid(candidate_ids)),
  status TEXT NOT NULL CHECK(status IN('pending','confirmed','declined','withdrawn','cancelled')),
  confirmed_slot_id TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
  UNIQUE(student_id,client_key),CHECK(status NOT IN('confirmed','cancelled') OR confirmed_slot_id IS NOT NULL))`,
 `CREATE UNIQUE INDEX IF NOT EXISTS idx_lbr_one_pending ON lesson_booking_requests(student_id) WHERE status='pending'`,
 `CREATE UNIQUE INDEX IF NOT EXISTS idx_lbr_one_booking ON lesson_booking_requests(confirmed_slot_id) WHERE status='confirmed'`,
 `CREATE INDEX IF NOT EXISTS idx_lbr_owner_status ON lesson_booking_requests(teacher_id,status,created_at)`,
 `CREATE INDEX IF NOT EXISTS idx_lbr_student_time ON lesson_booking_requests(student_id,updated_at)`
];
export async function ensureLessonBookingTables(env){await env.DB.batch(queries.map(sql=>env.DB.prepare(sql)));}

const occupied=(slot='s')=>`EXISTS(SELECT 1 FROM lesson_booking_requests rb WHERE rb.confirmed_slot_id=${slot}.id AND rb.status='confirmed')`;
const openSlot=(slot='s')=>`${slot}.closed_at IS NULL AND ${slot}.starts_at>? AND NOT ${occupied(slot)}`;
const overlapping=(s='s',r='r')=>`EXISTS(SELECT 1 FROM lesson_booking_requests own JOIN lesson_booking_slots os ON os.id=own.confirmed_slot_id AND os.teacher_id=own.teacher_id WHERE own.student_id=${r}.student_id AND own.status='confirmed' AND os.starts_at<${s}.ends_at AND os.ends_at>${s}.starts_at)`;
const authClause=u=>{const guard=telegramAccessGuard(u);return {sql:`m.id=? AND m.session_version=? AND m.archived_at IS NULL${guard?' AND '+guard.sql:''}`,params:[u.id,u.sessionVersion,...(guard?.params||[])]};};
async function activeStudent(db,user){if(!managed(user))return null;const auth=authClause(user);return db.prepare(`SELECT m.id,m.teacher_id FROM managed_students m WHERE ${auth.sql}`).bind(...auth.params).first();}
const timeView=s=>({id:s.id,startsAt:Number(s.starts_at),endsAt:Number(s.ends_at)});
const slotView=s=>({...timeView(s),available:Boolean(s.available),closed:Boolean(s.closed_at)});
const nextFields='s.id,s.starts_at,s.ends_at';
async function teacherZone(db,owner){const row=await db.prepare('SELECT time_zone FROM lesson_booking_preferences WHERE teacher_id=?').bind(owner).first();return bookingZone(row?.time_zone);}
async function establishZone(db,owner,zone){await db.prepare('INSERT OR IGNORE INTO lesson_booking_preferences(teacher_id,time_zone,created_at) VALUES(?,?,?)').bind(owner,zone,now()).run();return await teacherZone(db,owner)===zone;}
const validFutureSlot=(s,e,z,stamp=now())=>s>stamp&&e<=stamp+MAX_DAYS*DAY&&validBookingSlot(s,e,z);
async function nextFor(db,user){const auth=authClause(user);const found=await db.prepare(`SELECT ${nextFields} FROM lesson_booking_requests r JOIN managed_students m ON m.id=r.student_id AND m.teacher_id=r.teacher_id JOIN lesson_booking_slots s ON s.id=r.confirmed_slot_id AND s.teacher_id=r.teacher_id WHERE ${auth.sql} AND r.status='confirmed' AND s.ends_at>? ORDER BY s.starts_at,s.id LIMIT 1`).bind(...auth.params,now()).first();return found?timeView(found):null;}
const requestView=(r,choices)=>({id:r.id,status:r.status,createdAt:Number(r.created_at),updatedAt:Number(r.updated_at),choices:choices.get(r.id)||[],confirmedSlotId:r.confirmed_slot_id||null});
// One bounded D1 read for all offered alternatives; avoid a per-request fanout
// that could hit the Free Worker subrequest limit with a busy teacher queue.
async function choicesFor(db,where,order,limit,params){
  const rows=(await db.prepare(`WITH wanted AS (SELECT id,teacher_id,candidate_ids FROM lesson_booking_requests WHERE ${where} ORDER BY ${order} LIMIT ${limit})
    SELECT w.id AS request_id,s.id,s.starts_at,s.ends_at,s.closed_at,(${openSlot()}) AS available FROM wanted w JOIN json_each(w.candidate_ids) j JOIN lesson_booking_slots s ON s.id=j.value AND s.teacher_id=w.teacher_id ORDER BY s.starts_at,s.id`).bind(...params,now()).all()).results||[];
  const map=new Map();for(const r of rows){if(!map.has(r.request_id))map.set(r.request_id,[]);map.get(r.request_id).push(slotView(r));}return map;
}
export async function bookingStudentSummary(env,user){
  if(!managed(user))return fail(401,'Войдите в личный кабинет ученика.');
  const db=env.DB,auth=authClause(user),stamp=now();
  const row=await db.prepare(`SELECT EXISTS(SELECT 1 FROM lesson_booking_requests r WHERE r.student_id=m.id AND r.teacher_id=m.teacher_id AND r.status='pending') AS pending,
   (SELECT json_object('id',s.id,'startsAt',s.starts_at,'endsAt',s.ends_at) FROM lesson_booking_requests r JOIN lesson_booking_slots s ON s.id=r.confirmed_slot_id AND s.teacher_id=r.teacher_id WHERE r.student_id=m.id AND r.teacher_id=m.teacher_id AND r.status='confirmed' AND s.ends_at>? ORDER BY s.starts_at,s.id LIMIT 1) AS next_lesson
   FROM managed_students m WHERE ${auth.sql}`).bind(stamp,...auth.params).first();
  return row?ok({nextLesson:row.next_lesson?JSON.parse(row.next_lesson):null,pending:Boolean(row.pending)}):fail(401,'Войдите в личный кабинет ученика.');
}
export async function studentBooking(env,user){
  const db=env.DB,student=await activeStudent(db,user);if(!student)return fail(401,'Войдите в личный кабинет ученика.');
  const [slots,rows,nextLesson,choices,timeZone]=await Promise.all([
    db.prepare(`SELECT s.id,s.starts_at,s.ends_at FROM lesson_booking_slots s WHERE s.teacher_id=? AND ${openSlot()} AND NOT EXISTS(SELECT 1 FROM lesson_booking_requests r JOIN lesson_booking_slots os ON os.id=r.confirmed_slot_id AND os.teacher_id=r.teacher_id WHERE r.student_id=? AND r.status='confirmed' AND os.starts_at<s.ends_at AND os.ends_at>s.starts_at) ORDER BY starts_at,id LIMIT ${MAX_BOOKING_SLOTS}`).bind(student.teacher_id,now(),student.id).all(),
    db.prepare('SELECT id,teacher_id,candidate_ids,status,confirmed_slot_id,created_at,updated_at FROM lesson_booking_requests WHERE student_id=? AND teacher_id=? ORDER BY status=\'pending\' DESC,updated_at DESC,id LIMIT 20').bind(student.id,student.teacher_id).all(),nextFor(db,user),
    choicesFor(db,"student_id=? AND teacher_id=?","status='pending' DESC,updated_at DESC,id",20,[student.id,student.teacher_id]),teacherZone(db,student.teacher_id)
  ]);
  const requests=(rows.results||[]).map(r=>requestView(r,choices));
  if(!await activeStudent(db,user))return fail(401,'Войдите в личный кабинет ученика.');
  return ok({slots:(slots.results||[]).map(timeView),requests,nextLesson,timeZone});
}
// One conditional D1 statement per cell; batch executes in order atomically.
function publishCell(db,owner,start,end,stamp,id){
 return db.prepare(`INSERT INTO lesson_booking_slots(id,teacher_id,starts_at,ends_at,created_at)
   SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM lesson_booking_slots WHERE teacher_id=? AND closed_at IS NULL AND starts_at<? AND ends_at>?) AND (SELECT COUNT(*) FROM lesson_booking_slots WHERE teacher_id=? AND closed_at IS NULL AND starts_at>?)<${MAX_BOOKING_SLOTS}`).bind(id,owner,start,end,stamp,owner,end,start,owner,stamp);
}
function closeCell(db,owner,id,stamp){
 return db.prepare(`UPDATE lesson_booking_slots AS s SET closed_at=? WHERE id=? AND teacher_id=? AND closed_at IS NULL AND starts_at>? AND NOT ${occupied()}`).bind(stamp,id,owner,stamp);
}
const gridInvalid=()=>fail(400,'Выберите будущие окна Пн–Сб, с 08:00 до 20:00, по 50 минут, в пределах 90 дней.');
async function publish(env,owner,p){
 const db=env.DB,stamp=now(),start=p?.startsAt,end=p?.endsAt,existingZone=await teacherZone(db,owner),zone=p?.timeZone===undefined?existingZone:bookingZone(p.timeZone);
 if(!zone||!validFutureSlot(start,end,zone,stamp))return gridInvalid();
 if(existingZone&&existingZone!==zone||!await establishZone(db,owner,zone))return conflict('Часовой пояс расписания изменился. Обновите страницу.');
 const id='bks_'+crypto.randomUUID(),r=await publishCell(db,owner,start,end,stamp,id).run();
 if(changed(r))return ok({id,reused:false});
 const exact=await db.prepare('SELECT id FROM lesson_booking_slots WHERE teacher_id=? AND starts_at=? AND ends_at=? AND closed_at IS NULL').bind(owner,start,end).first();
 return exact?ok({id:exact.id,reused:true}):conflict('Это время пересекается с опубликованным окном или достигнут лимит расписания.');
}
async function setAvailability(env,owner,p){
 const db=env.DB,stamp=now(),zone=bookingZone(p?.timeZone),open=p?.open,close=p?.close;
 if(!zone||!Array.isArray(open)||!Array.isArray(close)||open.length+close.length<1||open.length+close.length>78||!open.every(x=>x&&validFutureSlot(x.startsAt,x.endsAt,zone,stamp))||new Set(open.map(x=>x.startsAt)).size!==open.length||!close.every(id=>idOK(id,'bks'))||new Set(close).size!==close.length)return gridInvalid();
 const savedZone=await teacherZone(db,owner);if(savedZone&&savedZone!==zone||!await establishZone(db,owner,zone))return conflict('Часовой пояс расписания изменился. Обновите страницу.');
 // Expected slot IDs make closes safe against a concurrently reopened window;
 // a confirmed lesson is never closed. Ignore already-applied actions on retry.
 const additions=open.map(x=>({...x,id:'bks_'+crypto.randomUUID()}));
 const ops=[...close.map(id=>closeCell(db,owner,id,stamp)),...additions.map(x=>publishCell(db,owner,x.startsAt,x.endsAt,stamp,x.id))];
 const result=await db.batch(ops),closed=[],opened=[],conflicts=[];
 // One read, only of teacher-owned rows, for already-applied repeated saves.
 const done=(await db.prepare(`SELECT id,starts_at,ends_at,closed_at FROM lesson_booking_slots WHERE teacher_id=? AND (id IN (SELECT value FROM json_each(?)) OR (closed_at IS NULL AND starts_at IN (SELECT value FROM json_each(?))))`).bind(owner,JSON.stringify(close),JSON.stringify(additions.map(x=>x.startsAt))).all()).results||[];
 for(let i=0;i<close.length;i++){const id=close[i];if(changed(result[i])||done.some(x=>x.id===id&&x.closed_at!==null))closed.push(id);else conflicts.push({action:'close',id});}
 for(let i=0;i<additions.length;i++){const x=additions[i],same=done.find(row=>row.starts_at===x.startsAt&&row.ends_at===x.endsAt&&row.closed_at===null);if(changed(result[close.length+i])||same)opened.push({id:same?.id||x.id,startsAt:x.startsAt});else conflicts.push({action:'open',startsAt:x.startsAt});}
 return ok({timeZone:zone,opened,closed,conflicts});
}
async function closeSlot(env,owner,id){
  if(!idOK(id,'bks'))return missing();const db=env.DB;
  const r=await db.prepare(`UPDATE lesson_booking_slots AS s SET closed_at=? WHERE id=? AND teacher_id=? AND closed_at IS NULL AND starts_at>? AND NOT ${occupied()}`).bind(now(),id,owner,now()).run();
  if(changed(r))return ok({id});
  const row=await db.prepare('SELECT closed_at FROM lesson_booking_slots WHERE id=? AND teacher_id=?').bind(id,owner).first();
  return !row?missing():row.closed_at?ok({id}):conflict('Окно уже прошло или в нём подтверждён урок. Сначала отмените урок.');
}
async function createRequest(env,user,p){
  const db=env.DB,student=await activeStudent(db,user);if(!student)return fail(401,'Войдите в личный кабинет ученика.');
  const key=p?.clientKey,ids=p?.slotIds;
  if(!idOK(key,'bkr')||!Array.isArray(ids)||ids.length<1||ids.length>8||!ids.every(id=>idOK(id,'bks'))||new Set(ids).size!==ids.length)return fail(400,'Выберите от одного до восьми разных окон.');
  const canonical=JSON.stringify([...ids].sort()),id='bkq_'+crypto.randomUUID(),stamp=now(),auth=authClause(user);
  const r=await db.prepare(`INSERT INTO lesson_booking_requests(id,teacher_id,student_id,client_key,candidate_ids,status,created_at,updated_at)
    SELECT ?,m.teacher_id,m.id,?,?,'pending',?,? FROM managed_students m WHERE ${auth.sql}
     AND (SELECT COUNT(*) FROM lesson_booking_slots s WHERE s.teacher_id=m.teacher_id AND s.id IN (${ids.map(()=>'?').join(',')}) AND ${openSlot()} AND NOT EXISTS(SELECT 1 FROM lesson_booking_requests own JOIN lesson_booking_slots os ON os.id=own.confirmed_slot_id AND os.teacher_id=own.teacher_id WHERE own.student_id=m.id AND own.status='confirmed' AND os.starts_at<s.ends_at AND os.ends_at>s.starts_at))=?
    ON CONFLICT DO NOTHING`).bind(id,key,canonical,stamp,stamp,...auth.params,...ids,stamp,ids.length).run();
  if(changed(r))return ok({id,reused:false});
  if(!await activeStudent(db,user))return fail(401,'Войдите в личный кабинет ученика.');
  const existing=await db.prepare('SELECT id,candidate_ids,status FROM lesson_booking_requests WHERE student_id=? AND teacher_id=? AND client_key=?').bind(student.id,student.teacher_id,key).first();
  if(existing)return existing.candidate_ids===canonical?ok({id:existing.id,status:existing.status,reused:true}):conflict('Запрос с таким ключом уже был отправлен с другими окнами.');
  return conflict('Некоторые окна уже недоступны или у вас есть ожидающий запрос. Обновите расписание.');
}
async function withdraw(env,user,id){
  if(!idOK(id,'bkq'))return missing();const auth=authClause(user),db=env.DB;
  const r=await db.prepare(`UPDATE lesson_booking_requests AS r SET status='withdrawn',updated_at=? WHERE r.id=? AND r.status='pending' AND EXISTS(SELECT 1 FROM managed_students m WHERE m.id=r.student_id AND m.teacher_id=r.teacher_id AND ${auth.sql})`).bind(now(),id,...auth.params).run();
  if(changed(r))return ok({id});
  const own=await db.prepare(`SELECT r.status FROM lesson_booking_requests r JOIN managed_students m ON m.id=r.student_id AND m.teacher_id=r.teacher_id WHERE r.id=? AND ${auth.sql}`).bind(id,...auth.params).first();
  return !own?missing():own.status==='withdrawn'?ok({id}):conflict('Запрос уже рассмотрен.');
}
async function decide(env,owner,p,action){
  const id=p?.requestId,slot=p?.slotId,db=env.DB,stamp=now();if(!idOK(id,'bkq')||(action==='confirm'&&!idOK(slot,'bks')))return missing();
  let r;
  if(action==='confirm'){
    r=await db.prepare(`UPDATE lesson_booking_requests AS r SET status='confirmed',confirmed_slot_id=?,updated_at=? WHERE r.id=? AND r.teacher_id=? AND r.status='pending'
      AND EXISTS(SELECT 1 FROM managed_students m WHERE m.id=r.student_id AND m.teacher_id=r.teacher_id AND m.archived_at IS NULL)
      AND EXISTS(SELECT 1 FROM lesson_booking_slots s JOIN json_each(r.candidate_ids) j ON j.value=s.id WHERE s.id=? AND s.teacher_id=r.teacher_id AND ${openSlot()} AND NOT ${overlapping()})`).bind(slot,stamp,id,owner,slot,stamp).run();
  }else if(action==='decline'){
    r=await db.prepare("UPDATE lesson_booking_requests SET status='declined',updated_at=? WHERE id=? AND teacher_id=? AND status='pending'").bind(stamp,id,owner).run();
  }else{
    r=await db.prepare(`UPDATE lesson_booking_requests AS r SET status='cancelled',updated_at=? WHERE r.id=? AND r.teacher_id=? AND r.status='confirmed' AND EXISTS(SELECT 1 FROM lesson_booking_slots s WHERE s.id=r.confirmed_slot_id AND s.teacher_id=r.teacher_id AND s.starts_at>?)`).bind(stamp,id,owner,stamp).run();
  }
  if(changed(r))return ok({id});
  const row=await db.prepare('SELECT status,confirmed_slot_id FROM lesson_booking_requests WHERE id=? AND teacher_id=?').bind(id,owner).first();
  if(!row)return missing();
  if(action==='confirm'&&row.status==='confirmed'&&row.confirmed_slot_id===slot||action==='decline'&&row.status==='declined'||action==='cancel'&&row.status==='cancelled')return ok({id,reused:true});
  return conflict();
}
async function teacherBooking(env,owner){
  const db=env.DB,stamp=now();
  const [slots,pending,confirmed,choices,timeZone]=await Promise.all([
    db.prepare(`SELECT s.id,s.starts_at,s.ends_at,s.closed_at,(${openSlot()}) AS available FROM lesson_booking_slots s WHERE s.teacher_id=? AND s.ends_at>? AND s.closed_at IS NULL ORDER BY s.starts_at,s.id LIMIT ${MAX_BOOKING_SLOTS}`).bind(stamp,owner,stamp).all(),
    db.prepare(`SELECT r.id,r.teacher_id,r.candidate_ids,r.status,r.confirmed_slot_id,r.created_at,r.updated_at,m.name,m.archived_at FROM lesson_booking_requests r JOIN managed_students m ON m.id=r.student_id AND m.teacher_id=r.teacher_id WHERE r.teacher_id=? AND r.status='pending' ORDER BY r.created_at,r.id LIMIT 200`).bind(owner).all(),
    db.prepare(`SELECT r.id,r.teacher_id,r.candidate_ids,r.status,r.confirmed_slot_id,r.created_at,r.updated_at,m.name,m.archived_at,s.starts_at,s.ends_at FROM lesson_booking_requests r JOIN managed_students m ON m.id=r.student_id AND m.teacher_id=r.teacher_id JOIN lesson_booking_slots s ON s.id=r.confirmed_slot_id AND s.teacher_id=r.teacher_id WHERE r.teacher_id=? AND r.status='confirmed' AND s.ends_at>? ORDER BY s.starts_at,s.id LIMIT ${MAX_BOOKING_SLOTS}`).bind(owner,stamp).all(),
    choicesFor(db,"teacher_id=? AND status='pending'",'created_at,id',200,[owner]),teacherZone(db,owner)
  ]);
  const requests=(pending.results||[]).map(r=>({...requestView(r,choices),studentName:r.name,archived:Boolean(r.archived_at)}));
  return ok({timeZone,slots:(slots.results||[]).map(slotView),requests,confirmed:(confirmed.results||[]).map(r=>({id:r.id,studentName:r.name,archived:Boolean(r.archived_at),startsAt:Number(r.starts_at),endsAt:Number(r.ends_at)}))});
}
export async function lessonBookingRoutes(request,env,path,user,readJson,reply){
  const teacher=path==='/api/teacher/booking'||path.startsWith('/api/teacher/booking/'),student=path==='/api/student/booking'||path.startsWith('/api/student/booking/');if(!teacher&&!student)return null;
  const out=r=>reply(r.data,r.status),method=request.method,owner=teacherOf(user);
  if(teacher&&!owner)return out(fail(403,'Требуется вход преподавателя.'));
  if(student&&!managed(user))return out(fail(401,'Войдите в личный кабинет ученика.'));
  if(method==='GET'&&path==='/api/teacher/booking')return out(await teacherBooking(env,owner));
  if(method==='GET'&&path==='/api/student/booking')return out(await studentBooking(env,user));
  if(method!=='POST')return out(fail(405,'Метод не поддерживается.'));
  if(!checkRateLimit('lesson_booking:'+user.id,30,60000).allowed)return out(fail(429,'Слишком много попыток. Попробуйте позже.'));
  const p=await readJson(request,path==='/api/teacher/booking/availability'?16384:4096);
  if(teacher){
    if(path==='/api/teacher/booking/publish')return out(await publish(env,owner,p));
    if(path==='/api/teacher/booking/availability')return out(await setAvailability(env,owner,p));
    if(path==='/api/teacher/booking/close')return out(await closeSlot(env,owner,p?.slotId));
    for(const action of ['confirm','decline','cancel'])if(path==='/api/teacher/booking/'+action)return out(await decide(env,owner,p,action));
  }else{
    if(path==='/api/student/booking/request')return out(await createRequest(env,user,p));
    if(path==='/api/student/booking/withdraw')return out(await withdraw(env,user,p?.requestId));
  }
  return out(missing());
}
