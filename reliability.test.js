import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { saveLesson, deleteLesson } from './src/api/lessons.js';
import { createRoomSession, getRoomState, resetRoomState, saveStudentAnswer } from './src/api/rooms.js';
import { submitHomework } from './src/api/homework.js';
import { generateAudioWithAI } from './src/api/audio.js';
import { generatePodcastScript } from './src/api/ai.js';
import { createAnswerQueue } from './src/frontend/utils/answerQueue.js';
import worker from './src/worker.js';

const db = new DatabaseSync(':memory:');
const DB = {
  prepare(sql) {
    const stmt = db.prepare(sql);
    let params = [];
    return {
      bind(...args) { params = args; return this; },
      run: () => stmt.run(...params),
      first: () => stmt.get(...params),
      all: () => ({ results: stmt.all(...params) })
    };
  },
  batch(statements) {
    db.exec('BEGIN');
    try {
      const result = statements.map(stmt => stmt.run());
      db.exec('COMMIT');
      return result;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
};
const env = { DB };
test('parallel answers preserve nested objects, deletion and first reset', async () => {
  await saveLesson(env, { id: 'demo' });
  const { sessionId: id } = await createRoomSession(env, 'demo');
  const send = (key, value) => saveStudentAnswer(env, id, 'one', key, value);
  const state = () => getRoomState(env, id);
  const answers = async () => (await state()).participants.one.answers;
  assert.equal((await state()).resetEpoch, 0);
  await Promise.all([send('a', true), send('b.2', { words: ['apple'] }), send('c', 0)]);
  assert.deepEqual(await answers(), { a: true, 'b.2': { words: ['apple'] }, c: 0 });
  await send('b.2', null);
  assert.deepEqual(await answers(), { a: true, c: 0 });
  await resetRoomState(env, id);
  assert.ok((await state()).resetEpoch > 0);
  assert.deepEqual(await answers(), {});
  assert.equal(db.prepare('SELECT count(*) n FROM room_shared_answers').get().n, 0);
  await deleteLesson(env, 'demo');
  assert.equal(db.prepare('SELECT count(*) n FROM room_participants').get().n, 0);
});

test('open questions stay ungraded, multiple choice still scores', async () => {
  const submit = () => submitHomework(env, { lessonId: 'hw', answers: { q: { selected: 0 } } });
  assert.ok((await submit()).error);
  await saveLesson(env, { id: 'hw', blocks: [{ id: 'q', type: 'open_input' }] });
  const review = await submit();
  assert.equal(review.total_questions, 0);
  assert.equal(review.percentage, null);
  await saveLesson(env, { id: 'hw', blocks: [{ id: 'q', type: 'multiple_choice', correct: 0 }] });
  assert.equal((await submit()).percentage, 100);
});

test('script generation never claims to have synthesized speech', async () => {
  const AI = { run: async () => ({ response: [1,2,3].map(n => '[PART ' + n + '] A paragraph about travel by train.').join('\n') }) };
  const script = await generatePodcastScript({ AI }, { topic: 'Travel' });
  assert.equal(script.parts.length, 3);
  assert.equal(script.audioUrl, undefined);
});

test('invalid speech on both providers returns an error', async () => {
  const AI = { run: async () => new Uint8Array(300) };
  const result = await generateAudioWithAI({ DB, AI }, { text: 'Hello' });
  assert.ok(result.error);
  assert.ok(!result.success);
});

test('fallback, multi-chunk MP3 storage and range playback', async () => {
  const bytes = new Uint8Array(100000).fill(42);
  bytes.set([73, 68, 51]);
  const calls = [];
  const AI = { run: async (model, input) => {
    calls.push(model);
    assert.equal(input.encoding, 'mp3');
    if (model.endsWith('2-en')) throw new Error('test failure');
    return new Response(bytes).body;
  } };
  const result = await generateAudioWithAI({ DB, AI }, { text: 'Hello' });
  assert.deepEqual(calls, ['@cf/deepgram/aura-2-en', '@cf/deepgram/aura-1']);
  const url = 'https://example.test' + result.audioUrl;
  const response = await worker.fetch(new Request(url), env);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
  const range = await worker.fetch(new Request(url, { headers: { Range: 'bytes=0-2' } }), env);
  assert.equal(range.status, 206);
  assert.equal(await range.text(), 'ID3');
});

test('retry sends only the latest answer, reset cancels pending writes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sent = [];
  const queue = createAnswerQueue(async (id, value) => {
    sent.push(value);
    if (sent.length === 1) throw Error('offline');
  }, () => {});
  queue.push('a', 'old');
  queue.push('a', 'new');
  t.mock.timers.tick(180);
  await Promise.resolve();
  assert.ok(queue.has('a'));
  t.mock.timers.tick(3000);
  await Promise.resolve();
  assert.ok(!queue.has('a'));
  queue.push('a', 'cancel');
  queue.clear();
  t.mock.timers.tick(5000);
  assert.deepEqual(sent, ['new', 'new']);
});

test('suffix and unsatisfiable audio ranges', async () => {
  db.prepare('INSERT INTO audio_clips (id,chunk_idx,mime_type,data_b64) VALUES (?,?,?,?)')
    .run('sample', 0, 'audio/mpeg', btoa('abcdef'));
  const request = range => worker.fetch(new Request('https://example.test/api/audio/sample',
    { headers: { Range: range } }), env);
  assert.equal(await (await request('bytes=-2')).text(), 'ef');
  assert.equal((await request('bytes=6-')).status, 416);
});

test('unkeyed questions do not award points or penalize a learner', async () => {
  await saveLesson(env, {id:'manual', blocks:[
    {type:'gap_fill', id:'g', text:'I [?] here.'},
    {type:'multiple_choice', id:'m', options:['a','b'], correct:0, explanation:'Open / discussion question'},
    {type:'sentence_reorder', id:'s', sentences:['I work']},
    {type:'gap_fill', id:'k', text:'I [am] here.'}
  ]});
  const result = await submitHomework(env, {lessonId:'manual', answers:{
    m:{selected:0}, g:{userAnswers:{'0_1':'live'}}, k:{userAnswers:{'0_1':'am'}},
    s:{sentenceAnswers:{0:{isCorrect:true, selectedWordObjects:[{text:'wrong'}]}}}
  }});
  assert.equal(result.total_questions,2);
  assert.equal(result.percentage,50);
  assert.deepEqual(Object.keys(result.breakdown),['s','k']);
});

test('book copies are private to each teacher and repeat imports preserve edits', async () => {
  const {booksApi} = await import('./src/api/books.js');
  const row = {id:'test-1',level:'A1',title:'Demo',section:'Unit',book:'Demo',pos:1,unit:1,pages:[{blocks:[]}]};
  const call = (path,owner,master=false) => booksApi(DB,{method:'POST',json:async()=>[row]},
    '/api/books/'+path,owner,master,(data,status=200)=>({data,status}));
  assert.equal((await call('import','teacher')).status,403);
  assert.equal((await call('test-1/copy',null)).status,403);
  await call('import','master_owner',true);
  const {data:{id}} = await call('test-1/copy','teacher');
  await saveLesson(env,{teacher_id:'teacher', id,title:'Edited'});
  await call('import','master_owner',true);
  assert.equal((await call('test-1/copy','teacher')).data.id,id);
  assert.notEqual((await call('test-1/copy','other')).data.id,id);
  assert.equal(db.prepare('SELECT title FROM lessons WHERE id=?').get(id).title,'Edited');
});

test('two clients get identical choice order without mutating the answer key', async () => {
  const {lessonOrder} = await import('./src/frontend/utils/lessonOrder.js');
  const options = ['one','two','three','four'];
  assert.deepEqual(lessonOrder(options,'q1'),lessonOrder([...options],'q1'));
  assert.deepEqual(options,['one','two','three','four']);
});

test('word bank renders one usable phrase and accepts alternative keys', async () => {
  const {bankLabel,areAnswersEquivalent} = await import('./src/frontend/utils/grading.js');
  const key = "I can’t | I cannot";
  assert.equal(bankLabel(key),"I can’t");
  assert.ok(areAnswersEquivalent(bankLabel(key),key));
  assert.ok(areAnswersEquivalent('I cannot',key));
});
