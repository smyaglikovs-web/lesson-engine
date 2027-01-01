import {
  MAX_VOCAB_PACK_WORDS,readVocabPracticeLesson,createVocabSession,currentVocabQuestion,
  answerVocabQuestion,vocabSessionSummary,nextVocabRound,reviewVocabMistakes
} from '../frontend/utils/vocabPractice.js';

// The caller must derive owner/student identity from a verified site or Telegram
// session; no endpoint should accept a student ID as proof of authorization.
// These functions also recheck active roster membership in every SQL operation.
const studentIdOk=id=>typeof id==='string'&&/^usr_managed_[a-f0-9-]{36}$/.test(id);
const collectionIdOk=id=>typeof id==='string'&&/^tvc_[a-f0-9-]{36}$/.test(id);
const sessionIdOk=id=>typeof id==='string'&&/^tvs_[a-f0-9-]{36}$/.test(id);
const boundedId=id=>typeof id==='string'&&id.length>0&&id.length<=200;
const now=()=>Math.floor(Date.now()/1000);
const bytes=s=>new TextEncoder().encode(s).length;
const changed=r=>Number(r?.meta?.changes??r?.changes??0);
const ok=data=>({status:200,data:{success:true,...data}});
const error=(status,error,code)=>({status,data:{success:false,error,...(code?{code}:{})}});
const unavailable=()=>error(404,'Коллекция не найдена или нет доступа.','not_found');
const stale=()=>error(409,'Тренировка уже обновилась. Откройте актуальный вопрос.','stale_session');
const invalid=()=>error(400,'Проверьте параметры тренировки.','invalid_request');
const MAX_REVIEWS=12, MAX_ATTEMPTS=1200, MAX_STATE_BYTES=1_000_000;
const emptyProgress=()=>({correct:0,incorrect:0,skipped:0,mistakes:0,answered:0,firstTryAccuracy:null});

export async function ensureTelegramVocabTables(env){
  if(!env?.DB)throw Error('Missing DB binding');
  const db=env.DB;
  await db.prepare(`CREATE TABLE IF NOT EXISTS telegram_vocab_collections (
    id TEXT PRIMARY KEY, teacher_id TEXT NOT NULL, student_id TEXT NOT NULL,
    source_lesson_id TEXT NOT NULL, source_hash TEXT NOT NULL,
    title TEXT NOT NULL, level TEXT NOT NULL, words_json TEXT NOT NULL,
    word_count INTEGER NOT NULL CHECK(word_count BETWEEN 1 AND 40),
    created_at INTEGER NOT NULL,
    UNIQUE(student_id,source_lesson_id,source_hash)
  )`).run();
  await db.prepare(`CREATE INDEX IF NOT EXISTS idx_telegram_vocab_collections_student
    ON telegram_vocab_collections(student_id,created_at)`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS telegram_vocab_sessions (
    id TEXT PRIMARY KEY, collection_id TEXT NOT NULL UNIQUE,
    revision INTEGER NOT NULL DEFAULT 0, review_count INTEGER NOT NULL DEFAULT 0,
    state_json TEXT NOT NULL, progress_json TEXT NOT NULL,
    finished INTEGER NOT NULL DEFAULT 0 CHECK(finished IN (0,1)),
    updated_at INTEGER NOT NULL
  )`).run();
}

const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,'0')).join('');

function readSnapshot(row) {
  let parsed;
  try { parsed=JSON.parse(row.data); } catch { return null; }
  // Existing Word Lab saves one explicitly marked adaptive-v1 flashcard deck.
  // Never infer a vocabulary set from unrelated exercises or accept a deck
  // supplied by the request. Match the original teacher pack bounds.
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return null;
  const pack=readVocabPracticeLesson({...parsed,title:row.title,level:row.level});
  if(!pack||pack.words.length>MAX_VOCAB_PACK_WORDS||pack.words.some(w=>w.word.length>160||w.translation.length>600||w.example.length>1000))return null;
  return {title:pack.title.slice(0,160),level:pack.level.slice(0,24),words:pack.words.map(w=>({word:w.word,translation:w.translation,example:w.example}))};
}

function progressOf(session,summary){
  const {packCorrect,packIncorrect,packSkipped,packFirstTryAccuracy,mistakeWords}=summary;
  return {
    correct:packCorrect,incorrect:packIncorrect,skipped:packSkipped,
    mistakes:mistakeWords.filter(w=>w.needsReview).length,
    answered:session.attempts.filter(a=>!a.retry).length,
    firstTryAccuracy:packFirstTryAccuracy
  };
}

function publicCollection(row,progressOverride,finishedOverride,hasSessionOverride){
  let progress=progressOverride;
  if(!progress){
    try { progress=row.progress_json?JSON.parse(row.progress_json):emptyProgress(); } catch {progress=emptyProgress();}
  }
  const hasSession=hasSessionOverride??Boolean(row.session_id);
  const finished=finishedOverride??Boolean(row.finished);
  return {id:row.id,title:row.title,level:row.level,word_count:Number(row.word_count),
    created_at:Number(row.created_at),status:finished?'completed':hasSession?'in_progress':'assigned',progress};
}

const collectionFields=`c.id,c.title,c.level,c.word_count,c.created_at,
  s.id AS session_id,s.progress_json,s.finished`;
const collectionJoin=`FROM telegram_vocab_collections c
  JOIN managed_students m ON m.id=c.student_id AND m.teacher_id=c.teacher_id
  LEFT JOIN telegram_vocab_sessions s ON s.collection_id=c.id`;

// The private bridge passes its verified roster/session version and, for
// Telegram, the exact link ID. Carry the same guard into the atomic write:
// unlink/reissue/archive between a read and its subsequent mutation must not
// authorize a stale callback. Omitted guards preserve trusted internal uses.
function compileGuard(guard){
  if(guard===undefined)return {sql:'',params:[]};
  if(!guard||typeof guard!=='object'||Array.isArray(guard)||
    !Number.isSafeInteger(guard.studentVersion)||guard.studentVersion<0||
    (guard.telegramLinkId!==undefined&&(typeof guard.telegramLinkId!=='string'||!/^tgl_[a-f0-9-]{36}$/.test(guard.telegramLinkId))))return null;
  let sql=' AND m.session_version=?';
  const params=[guard.studentVersion];
  if(guard.telegramLinkId!==undefined){
    sql+=` AND EXISTS(SELECT 1 FROM telegram_links vguard
      WHERE vguard.id=? AND vguard.student_id=m.id AND vguard.teacher_id=m.teacher_id
        AND vguard.student_version=m.session_version)`;
    params.push(guard.telegramLinkId);
  }
  return {sql,params};
}


export async function assignTelegramVocab(env,ownerId,studentId,lessonId){
  if(!boundedId(ownerId)||!studentIdOk(studentId)||!boundedId(lessonId))return invalid();
  const db=env.DB;
  const source=await db.prepare(`SELECT l.title,l.level,l.data FROM managed_students m
    JOIN lessons l ON l.id=? WHERE m.id=? AND m.teacher_id=? AND m.archived_at IS NULL
      AND (m.teacher_id='master_owner' OR l.teacher_id=m.teacher_id)`).bind(lessonId,studentId,ownerId).first();
  if(!source)return unavailable();
  const pack=readSnapshot(source);
  if(!pack)return error(400,'Выберите сохранённый набор Word Lab (1–40 уникальных слов).','not_word_lab');
  const snapshot=JSON.stringify(pack);
  const version=await digest(snapshot);
  const id='tvc_'+crypto.randomUUID();
  // Check again inside the INSERT: an archived student, changed/deleted
  // source or changed owner between reading and insertion cannot win a race.
  // Immutable snapshots remain available when the source is later edited.
  const insert=await db.prepare(`INSERT INTO telegram_vocab_collections
    (id,teacher_id,student_id,source_lesson_id,source_hash,title,level,words_json,word_count,created_at)
    SELECT ?,m.teacher_id,m.id,l.id,?,?,?,?,?,? FROM managed_students m
    JOIN lessons l ON l.id=? AND l.data=? AND l.title IS ? AND l.level IS ?
    WHERE m.id=? AND m.teacher_id=? AND m.archived_at IS NULL
      AND (m.teacher_id='master_owner' OR l.teacher_id=m.teacher_id)
    ON CONFLICT(student_id,source_lesson_id,source_hash) DO NOTHING`)
    .bind(id,version,pack.title,pack.level,JSON.stringify(pack.words),pack.words.length,now(),
      lessonId,source.data,source.title,source.level,studentId,ownerId).run();
  const reused=changed(insert)===0;
  const row=await db.prepare(`SELECT ${collectionFields} ${collectionJoin}
    WHERE c.student_id=? AND c.teacher_id=? AND c.source_lesson_id=? AND c.source_hash=?
      AND m.archived_at IS NULL`).bind(studentId,ownerId,lessonId,version).first();
  if(!row)return error(409,'Набор или ученик изменился. Повторите назначение.','assignment_changed');
  return ok({collection:publicCollection(row),reused});
}

export async function listTelegramVocabCollections(env,studentId,guard){
  const auth=compileGuard(guard);
  if(!studentIdOk(studentId)||!auth)return unavailable();
  const db=env.DB;
  if(!await db.prepare(`SELECT m.id FROM managed_students m WHERE m.id=? AND m.archived_at IS NULL${auth.sql}`).bind(studentId,...auth.params).first())return unavailable();
  const {results}=await db.prepare(`SELECT ${collectionFields} ${collectionJoin}
    WHERE c.student_id=? AND m.archived_at IS NULL${auth.sql} ORDER BY c.created_at DESC,c.id DESC LIMIT 101`).bind(studentId,...auth.params).all();
  return ok({collections:results.slice(0,100).map(row=>publicCollection(row)),truncated:results.length>100});
}

async function loadCollection(db,studentId,collectionId,auth){
  if(!studentIdOk(studentId)||!collectionIdOk(collectionId)||!auth)return null;
  return db.prepare(`SELECT ${collectionFields},c.words_json,s.state_json,s.revision,s.review_count
    ${collectionJoin} WHERE c.id=? AND c.student_id=? AND m.archived_at IS NULL${auth.sql}`)
    .bind(collectionId,studentId,...auth.params).first();
}

function stateOf(row){
  try{
    const session=JSON.parse(row.state_json);
    if(session.version!==1||!Array.isArray(session.words)||!Array.isArray(session.queue)||!Array.isArray(session.attempts))return null;
    return session;
  }catch{return null;}
}

function sessionView(row,session,revision,reviewCount,feedback){
  const summary=vocabSessionSummary(session);
  const progress=progressOf(session,summary);
  const finished=summary.completed&&!summary.hasNextRound;
  // Do not leak future answers or an entire deck via the summary.
  // Audio text is intentionally required for listening/dictation TTS modes.
  const {mistakeWords,...safeSummary}=summary;
  const question=currentVocabQuestion(session);
  return {
    collection:publicCollection(row,progress,finished,true),
    session:{id:row.session_id,revision,question,summary:{...safeSummary,
      mistakes:progress.mistakes},finished,
      canAdvance:summary.hasNextRound,
      canReview:summary.completed&&progress.mistakes>0&&reviewCount<MAX_REVIEWS&&session.attempts.length<MAX_ATTEMPTS},
    ...(feedback?{feedback}:{})
  };
}

export async function getOrStartTelegramVocab(env,studentId,collectionId,guard){
  const db=env.DB,auth=compileGuard(guard);
  let row=await loadCollection(db,studentId,collectionId,auth);
  if(!row)return unavailable();
  if(!row.session_id){
    let words,session;
    const id='tvs_'+crypto.randomUUID();
    try{
      words=JSON.parse(row.words_json);
      session=createVocabSession(words,{seed:id});
      if(!session.words.length||session.words.length!==row.word_count||!session.queue.length)throw Error('Invalid collection');
    }catch{return error(409,'Набор недоступен. Попросите преподавателя назначить его заново.','invalid_collection');}
    const json=JSON.stringify(session);
    if(bytes(json)>MAX_STATE_BYTES)return error(409,'Набор слишком велик для тренировки.','state_limit');
    await db.prepare(`INSERT INTO telegram_vocab_sessions
       (id,collection_id,revision,review_count,state_json,progress_json,finished,updated_at)
      SELECT ?,c.id,0,0,?,?,0,? FROM telegram_vocab_collections c
      JOIN managed_students m ON m.id=c.student_id AND m.teacher_id=c.teacher_id
      WHERE c.id=? AND c.student_id=? AND m.archived_at IS NULL${auth.sql}
      ON CONFLICT(collection_id) DO NOTHING`)
      .bind(id,json,JSON.stringify(emptyProgress()),now(),collectionId,studentId,...auth.params).run();
    // Concurrent start calls share the single winning deterministic session.
    row=await loadCollection(db,studentId,collectionId,auth);
    if(!row?.session_id)return unavailable();
  }
  const session=stateOf(row);
  if(!session)return error(409,'Состояние тренировки недоступно.','invalid_state');
  return ok(sessionView(row,session,Number(row.revision),Number(row.review_count)));
}

function validMutation(body){
  return body&&typeof body==='object'&&!Array.isArray(body)&&sessionIdOk(body.sessionId)&&
    Number.isSafeInteger(body.revision)&&body.revision>=0&&body.revision<=MAX_ATTEMPTS+MAX_REVIEWS+10;
}

async function persist(db,row,studentId,next,reviewCount,auth,feedback){
  const json=JSON.stringify(next),summary=vocabSessionSummary(next);
  if(next.attempts.length>MAX_ATTEMPTS||bytes(json)>MAX_STATE_BYTES)
    return error(409,'Раунд завершён. Больше повторений в этой сессии недоступно.','state_limit');
  const finished=summary.completed&&!summary.hasNextRound;
  const result=await db.prepare(`UPDATE telegram_vocab_sessions
    SET state_json=?,progress_json=?,revision=revision+1,finished=?,review_count=?,updated_at=?
    WHERE id=? AND collection_id=? AND revision=?
      AND EXISTS(SELECT 1 FROM telegram_vocab_collections c JOIN managed_students m
        ON m.id=c.student_id AND m.teacher_id=c.teacher_id
        WHERE c.id=telegram_vocab_sessions.collection_id AND c.student_id=? AND m.archived_at IS NULL${auth.sql})`)
    .bind(json,JSON.stringify(progressOf(next,summary)),Number(finished),reviewCount,now(),
      row.session_id,row.id,row.revision,studentId,...auth.params).run();
  if(changed(result)!==1)return stale();
  return ok(sessionView(row,next,Number(row.revision)+1,reviewCount,feedback));
}

export async function answerTelegramVocab(env,studentId,collectionId,body,guard){
  if(!validMutation(body)||typeof body.questionId!=='string'||body.questionId.length>128||
    (body.answer!==undefined&&(typeof body.answer!=='string'||body.answer.length>1000))||
    (body.revealed!==undefined&&typeof body.revealed!=='boolean')||
    (body.skipped!==undefined&&typeof body.skipped!=='boolean')||(body.revealed&&body.skipped))return invalid();
  const db=env.DB,auth=compileGuard(guard),row=await loadCollection(db,studentId,collectionId,auth);
  if(!row)return unavailable();
  if(row.session_id!==body.sessionId||Number(row.revision)!==body.revision)return stale();
  const session=stateOf(row);
  if(!session||session.queue[0]?.id!==body.questionId)return stale();
  let next;
  try{next=answerVocabQuestion(session,{questionId:body.questionId,answer:body.answer??'',revealed:body.revealed??false,skipped:body.skipped??false});}
  catch{return invalid();}
  return persist(db,row,studentId,next.session,Number(row.review_count),auth,next.result);
}

export async function advanceTelegramVocab(env,studentId,collectionId,body,guard){
  if(!validMutation(body)||!['next','review'].includes(body.kind))return invalid();
  const db=env.DB,auth=compileGuard(guard),row=await loadCollection(db,studentId,collectionId,auth);
  if(!row)return unavailable();
  if(row.session_id!==body.sessionId||Number(row.revision)!==body.revision)return stale();
  const session=stateOf(row);
  if(!session||session.queue.length)return stale();
  let reviews=Number(row.review_count);
  if(body.kind==='review'&&reviews>=MAX_REVIEWS)return error(409,'Лимит повторений этой сессии достигнут.','review_limit');
  const next=body.kind==='review'?reviewVocabMistakes(session):nextVocabRound(session);
  if(!next)return stale();
  if(body.kind==='review')reviews++;
  return persist(db,row,studentId,next,reviews,auth);
}
