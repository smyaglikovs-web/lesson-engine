import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateOpenInputWithAI, generateFullLessonWithAI, generatePodcastScript, runAiPipeline, scanDocumentAndBuildLesson } from './src/api/ai.js';
import { generateAudioWithAI } from './src/api/audio.js';

const privateEnv = {
  AI_PROVIDER_MODE: 'private', PRIVATE_TEXT_BASE_URL: 'http://127.0.0.1:11434/v1/',
  PRIVATE_TEXT_MODEL: 'qwen2.5:7b', PRIVATE_TTS_BASE_URL: 'http://127.0.0.1:8880/v1', PRIVATE_TTS_MODEL: 'kokoro'
};
const response = args => Response.json({ choices: [{ message: { content: JSON.stringify(args) } }] });
const hardFree={AI_ENABLE_CLOUDFLARE_FREE_FALLBACK:'true',AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'true'};
const review = { rubricScore: 0, maxRubric: 5, cefrEstimate: 'A1', feedback: 'Try a verb.', strengths: [], corrections: [] };
const answer = { prompt: 'Introduce yourself.', studentText: 'An example.' };

test('private text sends only the configured request and honors structured output', async t => {
  const request = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(String(url), 'http://127.0.0.1:11434/v1/chat/completions');
    assert.equal(opts.redirect, 'manual');
    const body = JSON.parse(opts.body);
    assert.equal(body.model, 'qwen2.5:7b');
    assert.deepEqual(body.response_format, { type: 'json_object' });
    return response(review);
  });
  const result = await evaluateOpenInputWithAI(privateEnv, answer);
  assert.deepEqual(result, { status: 'reviewed', ...review });
  assert.equal(request.mock.callCount(), 1);
});

test('private mode never falls through to cloud, Wikipedia, or a redirect', async t => {
  const cloud = t.mock.fn(() => { throw Error('unexpected hosted invocation'); });
  const request = t.mock.method(globalThis, 'fetch', async (_url, opts) => {
    assert.equal(opts.redirect, 'manual');
    return new Response('private failure details', { status: 503 });
  });
  const env = { ...privateEnv, AI: { run: cloud }, GROQ_API_KEY: 'test-key', GEMINI_API_KEY: 'test-key', LESSON_WEB_REFERENCES: 'true' };
  const error = await generateFullLessonWithAI(env, { topic: 'Synthetic train lesson' });
  assert.match(error.error, /(?:Локальная|Частная) модель/);
  const reviewResult = await evaluateOpenInputWithAI(env, answer);
  assert.equal(reviewResult.status, 'manual_review');
  assert.equal(reviewResult.rubricScore, null);
  const multimodal = await runAiPipeline(env, 'system', [{ type: 'text', text: 'Scan' }]);
  assert.match(multimodal.error, /изображений|текст/);
  assert.equal(request.mock.callCount(), 2);
  assert.equal(cloud.mock.callCount(), 0);
});

test('unsafe, missing and misspelled private config never sends an answer', async t => {
  const net = t.mock.method(globalThis, 'fetch', () => { throw Error('unexpected network'); });
  const run = t.mock.fn(() => { throw Error('unexpected model'); });
  for (const patch of [{ PRIVATE_TEXT_BASE_URL: '' }, { PRIVATE_TEXT_BASE_URL: 'http://school.test/v1' },
    { PRIVATE_TEXT_BASE_URL: 'https://school.test/v1' }, { AI_PROVIDER_MODE: 'privat' }]) {
    const env = { ...privateEnv, ...patch, AI: { run } };
    assert.equal((await evaluateOpenInputWithAI(env, answer)).status, 'manual_review');
  }
  assert.equal(run.mock.callCount() + net.mock.callCount(), 0);
});

test('hosted pupil review requires deployment opt-in AND teacher confirmation; failures are not marks', async t => {
  const run = t.mock.fn(async () => ({ response: '{"rubricScore":42,"maxRubric":5}' }));
  const env = { ...hardFree, AI: { run } };
  for (const [settings, consent] of [[{}, false], [{}, true], [{ ALLOW_HOSTED_STUDENT_REVIEW: 'true' }, false]]) {
    const result = await evaluateOpenInputWithAI({ ...env, ...settings }, { ...answer, allowHostedReview: consent });
    assert.equal(result.status, 'manual_review');
    assert.equal(result.rubricScore, null);
  }
  assert.equal(run.mock.callCount(), 0);
  const invalid = await evaluateOpenInputWithAI({ ...env, ALLOW_HOSTED_STUDENT_REVIEW: 'true' }, { ...answer, allowHostedReview: true });
  assert.equal(invalid.rubricScore, null);
  assert.ok(run.mock.callCount() > 0);
});

test('incomplete and overlong script parts are retried; success fits speech input bounds', async () => {
  const responses = ['[PART 1] Missing the ending', '[PART 1] ' + 'x'.repeat(1801) + ' [PART 2] Test [PART 3] Finish',
    'We leave. We ride. We stop. We walk.'];
  const result = await generatePodcastScript({ ...hardFree, AI: { run: async () => ({ response: responses.shift() }) } }, { topic: 'Train', allowHosted:true });
  assert.deepEqual(result.parts, ['We leave. We ride.', 'We stop.', 'We walk.']);
  assert.ok(!result.audioUrl);
  assert.equal(responses.length, 0);
});

test('private speech validates MP3, persists only real response bytes, and never invokes hosted Aura', async t => {
  const writes = [];
  const DB = { prepare: () => ({ run() {}, bind(...args) { return args; } }), batch: rows => writes.push(...rows) };
  const cloud = t.mock.fn(() => { throw Error('unexpected host'); });
  const frames = new Uint8Array(180).fill(7);
  frames.set([73, 68, 51]);
  let valid = false;
  const request = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(String(url), 'http://127.0.0.1:8880/v1/audio/speech');
    assert.deepEqual(JSON.parse(opts.body), { input: 'Hello', response_format: 'mp3', voice: 'am_adam', model: 'kokoro' });
    return valid ? new Response(frames) : new Response('unplayable');
  });
  const env = { ...privateEnv, DB, AI: { run: cloud } };
  const input = { text: 'Hello', speaker: 'orion' };
  assert.ok((await generateAudioWithAI(env, input)).error);
  assert.equal(writes.length, 0);
  valid = true;
  const out = await generateAudioWithAI(env, input);
  assert.equal(out.engine, 'private-tts');
  assert.match(out.audioUrl, /^\/api\/audio\//);
  assert.equal(writes.length, 1);
  assert.deepEqual(Buffer.from(writes[0][3], 'base64'), Buffer.from(frames));
  assert.equal(request.mock.callCount(), 2);
  assert.equal(cloud.mock.callCount(), 0);
});

test('document conversion retries empty output and validates imported pages before reporting success', async () => {
  const values = [{}, { pages: [{ blocks: [] }] }, { title: 'Synthetic train lesson', pages: [{ blocks: [{ type: 'text', text: 'Take the train.' }] }] }];
  const AI = { run: async () => ({ response: JSON.stringify(values.shift()) }) };
  const result = await scanDocumentAndBuildLesson({ ...hardFree, AI }, { text: 'Synthetic train text.',allowHosted:true });
  assert.equal(result.success, true);
  assert.equal(JSON.parse(result.jsonText).pages[0].blocks[0].text, 'Take the train.');
  assert.equal(values.length, 0);
});
