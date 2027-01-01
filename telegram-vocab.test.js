import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare} from 'miniflare';
import {createVocabPracticeLesson} from './src/frontend/utils/vocabPractice.js';
import {
  ensureTelegramVocabTables,assignTelegramVocab,listTelegramVocabCollections,
  getOrStartTelegramVocab,answerTelegramVocab,advanceTelegramVocab
} from './src/api/telegramVocab.js';

const studentA='usr_managed_00000000-0000-4000-8000-000000000001';
const studentB='usr_managed_00000000-0000-4000-8000-000000000002';
const other='usr_managed_00000000-0000-4000-8000-000000000003';
const teacher='usr_teacher_a',teacherB='usr_teacher_b';
const words=Array.from({length:11},(_,i)=>({word:'word'+i,translation:'значение'+i,example:'Let us use word'+i+' today.'}));
const ok=r=>{assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.success,true);return r.data;};

test('Telegram vocabulary collections: real local D1 ownership, immutable snapshots, atomic practice, no homework mixing',async t=>{
  const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("local fixture")}}',compatibilityDate:'2024-09-23',
    d1Databases:{DB:'synthetic-telegram-vocab'},outboundService:()=>{throw Error('Network disabled for tests');}});
  try{
    const DB=await mf.getD1Database('DB'),env={DB};
    const sql=(q,...p)=>p.length?DB.prepare(q).bind(...p):DB.prepare(q);
    await sql('CREATE TABLE managed_students(id TEXT PRIMARY KEY, teacher_id TEXT, archived_at INT, name TEXT)').run();
    await sql('CREATE TABLE lessons(id TEXT PRIMARY KEY,teacher_id TEXT,title TEXT,level TEXT,data TEXT)').run();
    await sql('CREATE TABLE homework_submissions(id TEXT PRIMARY KEY,student_id TEXT,lesson_id TEXT)').run();
    await sql('CREATE TABLE dictionary(id TEXT PRIMARY KEY,student_id TEXT,word TEXT)').run();
    await sql('INSERT INTO homework_submissions VALUES (?,?,?)','legacy-work','guest','pack').run();
    await sql('INSERT INTO dictionary VALUES (?,?,?)','legacy-word','guest','legacy').run();
    for(const [id,owner] of [[studentA,teacher],[studentB,teacher],[other,teacherB]])
      await sql('INSERT INTO managed_students VALUES (?,?,NULL,?)',id,owner,'Same').run();
    await ensureTelegramVocabTables(env);
    await ensureTelegramVocabTables(env); // additive, idempotent
    const saved=createVocabPracticeLesson('Personal deck','B1',words);
    await sql('INSERT INTO lessons VALUES (?,?,?,?,?)','pack',teacher,'Personal deck','B1',JSON.stringify(saved)).run();
    await sql('INSERT INTO lessons VALUES (?,?,?,?,?)','foreign',teacherB,'Foreign deck','B1',JSON.stringify(saved)).run();
    await sql('INSERT INTO lessons VALUES (?,?,?,?,?)','plain',teacher,'Unmarked','B1',JSON.stringify({pages:[{blocks:[{type:'flashcards',cards:[{front:'word',back:'translation'}]}]}]})).run();
    let collection,view;
    await t.test('teacher/lesson/learner ownership and validation; concurrent assignments are one immutable collection',async()=>{
      assert.equal((await assignTelegramVocab(env,teacherB,studentA,'foreign')).status,404);
      assert.equal((await assignTelegramVocab(env,teacher,studentA,'foreign')).status,404);
      assert.equal((await assignTelegramVocab(env,teacher,studentA,'plain')).status,400);
      assert.equal((await assignTelegramVocab(env,teacher,studentA,'missing')).status,404);
      assert.equal((await assignTelegramVocab(env,teacher,'guest','pack')).status,400);
      const oversized={pages:[{blocks:[{type:'flashcards',practiceMode:'adaptive-v1',cards:Array.from({length:41},(_,i)=>({front:'x'+i,back:'y'+i}))}]}]};
      await sql('INSERT INTO lessons VALUES (?,?,?,?,?)','over',teacher,'Too large','B1',JSON.stringify(oversized)).run();
      assert.equal((await assignTelegramVocab(env,teacher,studentA,'over')).status,400);
      const pair=await Promise.all([assignTelegramVocab(env,teacher,studentA,'pack'),assignTelegramVocab(env,teacher,studentA,'pack')]);
      const data=pair.map(ok);collection=data[0].collection;
      assert.equal(data[1].collection.id,collection.id);
      assert.deepEqual(data.map(x=>x.reused).sort(),[false,true]);
      assert.equal(collection.word_count,11);assert.equal(collection.status,'assigned');
      assert.doesNotMatch(JSON.stringify(collection),/student_id|teacher_id|source_hash|words_json|translation|word0/);
      assert.equal((await sql('SELECT count(*) n FROM telegram_vocab_collections').first()).n,1);
      const second=ok(await assignTelegramVocab(env,teacher,studentB,'pack')).collection;
      assert.notEqual(second.id,collection.id);
      assert.deepEqual(ok(await listTelegramVocabCollections(env,studentA)).collections.map(x=>x.id),[collection.id]);
      assert.deepEqual(ok(await listTelegramVocabCollections(env,other)).collections,[]);
      assert.equal((await getOrStartTelegramVocab(env,studentB,collection.id)).status,404);
      assert.equal((await getOrStartTelegramVocab(env,studentA,'pack')).status,404);
    });
    await t.test('simultaneous start creates one deterministic server-owned session and no correct-answer leakage',async()=>{
      const pair=await Promise.all([getOrStartTelegramVocab(env,studentA,collection.id),getOrStartTelegramVocab(env,studentA,collection.id)]);
      const [a,b]=pair.map(ok);view=a;
      assert.deepEqual(a.session,b.session);assert.equal(a.session.revision,0);
      assert.equal(a.collection.status,'in_progress');
      assert.ok(a.session.question);assert.equal(a.session.question.mode,'recognize');
      assert.doesNotMatch(JSON.stringify(a.session),/"expected"|"correctOption"|"mistakeWords"|"queue"|"words"/);
      assert.equal((await sql('SELECT count(*) n FROM telegram_vocab_sessions').first()).n,1);
      assert.equal((await answerTelegramVocab(env,studentB,collection.id,{sessionId:a.session.id,revision:0,questionId:a.session.question.id,answer:'o-1'})).status,404);
    });
    await t.test('one accepted concurrent answer, wrong answer and revision replay; progress persists across resume',async()=>{
      const row=await sql('SELECT state_json FROM telegram_vocab_sessions WHERE collection_id=?',collection.id).first();
      const session=JSON.parse(row.state_json),q=session.queue[0];
      const wrong=q.options.find(o=>o.id!==q.correctOption).id;
      const body={sessionId:view.session.id,revision:0,questionId:q.id,answer:wrong};
      const pair=await Promise.all([answerTelegramVocab(env,studentA,collection.id,body),answerTelegramVocab(env,studentA,collection.id,body)]);
      assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
      const answer=ok(pair.find(r=>r.status===200));view=answer;
      assert.equal(view.feedback.correct,false);assert.equal(view.collection.progress.incorrect,1);assert.equal(view.collection.progress.mistakes,1);
      assert.equal((await answerTelegramVocab(env,studentA,collection.id,body)).status,409);
      assert.equal((await advanceTelegramVocab(env,studentA,collection.id,{sessionId:view.session.id,revision:view.session.revision,kind:'next'})).status,409);
      const resumed=ok(await getOrStartTelegramVocab(env,studentA,collection.id));
      assert.deepEqual(resumed.session,view.session);assert.deepEqual(resumed.collection.progress,view.collection.progress);
      assert.deepEqual(ok(await listTelegramVocabCollections(env,studentA)).collections[0].progress,view.collection.progress);
      const bad=await answerTelegramVocab(env,studentA,collection.id,{sessionId:view.session.id,revision:view.session.revision,questionId:view.session.question.id,answer:{not:'text'}});
      assert.equal(bad.status,400);
    });
    await t.test('rounds, miss review and first-attempt counters are persistent and separate from homework',async()=>{
      let advanced=0,steps=0,missFinal=false;
      while(view.session.question||view.session.canAdvance){
        assert.ok(++steps<300);
        if(!view.session.question){
          const body={sessionId:view.session.id,revision:view.session.revision,kind:'next'};
          const pair=await Promise.all([advanceTelegramVocab(env,studentA,collection.id,body),advanceTelegramVocab(env,studentA,collection.id,body)]);
          assert.deepEqual(pair.map(x=>x.status).sort(),[200,409]);view=ok(pair.find(r=>r.status===200));advanced++;continue;
        }
        const internal=JSON.parse((await sql('SELECT state_json FROM telegram_vocab_sessions WHERE collection_id=?',collection.id).first()).state_json);
        const q=internal.queue[0];
        // Last task of the last primary round cannot be retried automatically.
        const last=internal.roundIndex===internal.roundCount-1&&internal.queue.length===1&&!q.retry;
        const body={sessionId:view.session.id,revision:view.session.revision,questionId:q.id,
          answer:q.correctOption||q.expected[0]};
        if(last&&!missFinal){delete body.answer;body.revealed=true;missFinal=true;}
        view=ok(await answerTelegramVocab(env,studentA,collection.id,body));
      }
      assert.equal(advanced,1);assert.equal(view.collection.status,'completed');assert.equal(view.session.finished,true);
      assert.equal(view.session.canReview,true);assert.ok(view.collection.progress.incorrect>=2);
      const priorIncorrect=view.collection.progress.incorrect,priorAnswered=view.collection.progress.answered;
      view=ok(await advanceTelegramVocab(env,studentA,collection.id,{sessionId:view.session.id,revision:view.session.revision,kind:'review'}));
      assert.equal(view.session.summary.isReview,true);
      while(view.session.question){
        const q=JSON.parse((await sql('SELECT state_json FROM telegram_vocab_sessions WHERE collection_id=?',collection.id).first()).state_json).queue[0];
        view=ok(await answerTelegramVocab(env,studentA,collection.id,{sessionId:view.session.id,revision:view.session.revision,questionId:q.id,answer:q.correctOption||q.expected[0]}));
      }
      assert.equal(view.collection.progress.mistakes,0);
      assert.equal(view.collection.progress.incorrect,priorIncorrect);assert.equal(view.collection.progress.answered,priorAnswered);
      assert.equal(view.session.canReview,false);assert.equal(view.collection.status,'completed');
      assert.deepEqual(ok(await getOrStartTelegramVocab(env,studentA,collection.id)).session,view.session);
      assert.equal((await sql('SELECT count(*) n FROM homework_submissions').first()).n,1);
      assert.equal((await sql('SELECT count(*) n FROM dictionary').first()).n,1);
    });
    await t.test('source edits create a distinct version; old collection survives source deletion; archive denies access',async()=>{
      const fresh=createVocabPracticeLesson('New title','A2',[{word:'new',translation:'новый'}]);
      await sql('UPDATE lessons SET data=?,title=?,level=? WHERE id=?',JSON.stringify(fresh),'New title','A2','pack').run();
      const changed=ok(await assignTelegramVocab(env,teacher,studentA,'pack')).collection;
      assert.notEqual(changed.id,collection.id);assert.equal(changed.word_count,1);
      assert.equal(ok(await getOrStartTelegramVocab(env,studentA,collection.id)).collection.title,'Personal deck');
      await sql('DELETE FROM lessons WHERE id=?','pack').run();
      const before=ok(await getOrStartTelegramVocab(env,studentA,changed.id));
      assert.equal(before.collection.title,'New title');
      assert.equal((await assignTelegramVocab(env,teacher,studentA,'pack')).status,404);
      await sql('UPDATE managed_students SET archived_at=unixepoch() WHERE id=?',studentA).run();
      assert.equal((await getOrStartTelegramVocab(env,studentA,collection.id)).status,404);
      assert.equal((await listTelegramVocabCollections(env,studentA)).status,404);
      assert.equal((await answerTelegramVocab(env,studentA,changed.id,{sessionId:before.session.id,revision:0,questionId:before.session.question.id,answer:'new'})).status,404);
      await sql('UPDATE managed_students SET archived_at=NULL WHERE id=?',studentA).run();
      assert.deepEqual(ok(await getOrStartTelegramVocab(env,studentA,changed.id)).session,before.session);
    });
  }finally{await mf.dispose();}
});

test('real D1 session/link guards reject stale identities and revocation between read and atomic start/answer/advance',async()=>{
  const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("local fixture")}}',compatibilityDate:'2024-09-23',
    d1Databases:{DB:'synthetic-telegram-vocab-guard'},outboundService:()=>{throw Error('Network disabled for tests');}});
  try{
    const DB=await mf.getD1Database('DB'),env={DB};
    const sql=(q,...p)=>p.length?DB.prepare(q).bind(...p):DB.prepare(q);
    await sql('CREATE TABLE managed_students(id TEXT PRIMARY KEY,teacher_id TEXT,archived_at INT,session_version INT)').run();
    await sql('CREATE TABLE lessons(id TEXT PRIMARY KEY,teacher_id TEXT,title TEXT,level TEXT,data TEXT)').run();
    await sql('CREATE TABLE telegram_links(id TEXT PRIMARY KEY,student_id TEXT,teacher_id TEXT,student_version INT)').run();
    await sql('INSERT INTO managed_students VALUES (?,?,NULL,3)',studentA,teacher).run();
    await sql('INSERT INTO managed_students VALUES (?,?,NULL,3)',studentB,teacher).run();
    const lesson=createVocabPracticeLesson('Guard deck','A2',[{word:'window',translation:'окно',example:'Open the window, please.'}]);
    await sql('INSERT INTO lessons VALUES (?,?,?,?,?)','guard-pack',teacher,'Guard deck','A2',JSON.stringify(lesson)).run();
    await ensureTelegramVocabTables(env);
    const collection=ok(await assignTelegramVocab(env,teacher,studentA,'guard-pack')).collection;
    const linkIds=Array.from({length:4},()=> 'tgl_'+crypto.randomUUID());
    await sql('INSERT INTO telegram_links VALUES (?,?,?,3)',linkIds[0],studentA,teacher).run();
    await sql('INSERT INTO telegram_links VALUES (?,?,?,3)',linkIds[1],studentB,teacher).run();
    const guard={studentVersion:3,telegramLinkId:linkIds[0]};
    assert.equal(ok(await listTelegramVocabCollections(env,studentA,guard)).collections.length,1);
    assert.equal(ok(await listTelegramVocabCollections(env,studentA,{studentVersion:3})).collections.length,1);
    for(const bad of [{studentVersion:2},{studentVersion:3,telegramLinkId:linkIds[1]},{studentVersion:3,telegramLinkId:'invalid'},null,{studentVersion:'3'}]){
      assert.equal((await listTelegramVocabCollections(env,studentA,bad)).status,404);
      assert.equal((await getOrStartTelegramVocab(env,studentA,collection.id,bad)).status,404);
    }
    // Proxy only the precise local write; revoke after the real SELECT, just
    // before executing that real atomic SQL statement. No fake D1 results.
    function beforeWrite(prefix,revoke){
      let called=false;
      return {DB:{prepare(q){
        const stmt=DB.prepare(q);
        if(!q.trim().startsWith(prefix))return stmt;
        return {bind(...args){const bound=stmt.bind(...args);
          return {async run(){assert.equal(called,false);called=true;await revoke();return bound.run();}};
        }};
      }}};
    }
    const startRace=beforeWrite('INSERT INTO telegram_vocab_sessions',()=>sql('DELETE FROM telegram_links WHERE id=?',linkIds[0]).run());
    assert.equal((await getOrStartTelegramVocab(startRace,studentA,collection.id,guard)).status,404);
    assert.equal((await sql('SELECT count(*) n FROM telegram_vocab_sessions').first()).n,0);
    await sql('INSERT INTO telegram_links VALUES (?,?,?,3)',linkIds[2],studentA,teacher).run();
    let active={studentVersion:3,telegramLinkId:linkIds[2]};
    let view=ok(await getOrStartTelegramVocab(env,studentA,collection.id,active));
    const first={sessionId:view.session.id,revision:view.session.revision,questionId:view.session.question.id,revealed:true};
    const answerRace=beforeWrite('UPDATE telegram_vocab_sessions',()=>sql('UPDATE managed_students SET session_version=4 WHERE id=?',studentA).run());
    assert.equal((await answerTelegramVocab(answerRace,studentA,collection.id,first,active)).status,409);
    assert.equal((await sql('SELECT revision FROM telegram_vocab_sessions').first()).revision,0);
    assert.equal((await getOrStartTelegramVocab(env,studentA,collection.id,active)).status,404);
    assert.equal((await answerTelegramVocab(env,studentA,collection.id,first,{studentVersion:3})).status,404);
    view=ok(await answerTelegramVocab(env,studentA,collection.id,first,{studentVersion:4}));
    while(view.session.question){
      const q=JSON.parse((await sql('SELECT state_json FROM telegram_vocab_sessions').first()).state_json).queue[0];
      view=ok(await answerTelegramVocab(env,studentA,collection.id,{sessionId:view.session.id,revision:view.session.revision,questionId:q.id,answer:q.correctOption||q.expected[0]},{studentVersion:4}));
    }
    assert.equal(view.session.canReview,true);
    await sql('DELETE FROM telegram_links WHERE id=?',linkIds[2]).run();
    await sql('INSERT INTO telegram_links VALUES (?,?,?,4)',linkIds[3],studentA,teacher).run();
    active={studentVersion:4,telegramLinkId:linkIds[3]};
    const advance={sessionId:view.session.id,revision:view.session.revision,kind:'review'};
    const advanceRace=beforeWrite('UPDATE telegram_vocab_sessions',()=>sql('DELETE FROM telegram_links WHERE id=?',linkIds[3]).run());
    assert.equal((await advanceTelegramVocab(advanceRace,studentA,collection.id,advance,active)).status,409);
    assert.equal((await sql('SELECT revision FROM telegram_vocab_sessions').first()).revision,view.session.revision);
    assert.equal((await listTelegramVocabCollections(env,studentA,active)).status,404);
    assert.equal(ok(await advanceTelegramVocab(env,studentA,collection.id,advance,{studentVersion:4})).session.summary.isReview,true);
  }finally{await mf.dispose();}
});
