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
