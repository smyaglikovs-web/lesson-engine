// A topic run has a fixed target, logical batch cap and aggregate provider
// attempt cap. Verified free providers may switch once, not retry an exhausted one.
import { approvedVocabProviders, vocabAttemptLimit, readVocabProviderTrace } from "./vocabProviders.js";
export const TOPIC_COUNTS = Object.freeze([10, 20, 30, 40]);
export const TOPIC_BATCH_SIZE = 5;
export const topicWordKey = value => String(value ?? '').replace(/\s+/gu, ' ').trim().normalize('NFC').replace(/[‘’ʼ]/gu, "'").replace(/[‐‑]/gu, '-').toLocaleLowerCase('en-US');
export const topicRequestCount = (target, completed = 0) => Math.ceil(Math.max(0, target - completed) / TOPIC_BATCH_SIZE);
const fields = { word: 120, translation: 240, example: 500 };
const validField = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;

export function validateTopicBatch(data, count, previous = [], allowedProviders = ['groq']) {
  const accepted = data?.words?.length;
  if (data?.success !== true || data.mode !== 'vocab_generated' || !allowedProviders.includes(data.provider) || data.requiresTeacherReview !== true || !Array.isArray(data.words) || !Number.isInteger(accepted) || accepted < 1 || accepted > count || data.requestedCount !== count || data.acceptedCount !== accepted || data.rejectedCount !== count - accepted) throw Error('Сервис не подтвердил корректный пакет слов. Черновик не перезаписан.');
  const known = new Set(previous.map(row => topicWordKey(row.word)));
  const words = data.words.map(row => {
    if (!row || !validField(row.word, fields.word) || !validField(row.translation, fields.translation) || typeof row.example !== 'string' || row.example.length > fields.example) throw Error('В ответе есть пустые обязательные или слишком длинные поля. Этот пакет не добавлен.');
    const word = row.word.trim(); const key = topicWordKey(word);
    if (!/[\p{L}\p{N}]/u.test(word) || known.has(key)) throw Error('Сервис вернул повтор или некорректное слово. Этот пакет не добавлен.');
    known.add(key);
    return { word, translation: row.translation.trim(), example: row.example.trim() };
  });
  const withoutContextCount = words.filter(row => !row.example).length;
  const partial = accepted < count || withoutContextCount > 0;
  if (data.withoutContextCount !== withoutContextCount || typeof data.partial !== 'boolean' || (partial && !data.partial)) throw Error('Сервис не подтвердил количество принятых слов и примеров. Этот пакет не добавлен.');
  return { words, requestedCount:count, acceptedCount:accepted, rejectedCount:count-accepted, withoutContextCount, partial:data.partial };
}

export async function generateTopicBatches({ topic, level, target, previous = [], allowedProviders = ['groq'], maxRequests = topicRequestCount(target, previous.length), maxProviderAttempts = vocabAttemptLimit(maxRequests, allowedProviders.length), signal, requestBatch, onBatch, onRequest, onTrace }) {
  const allowed = approvedVocabProviders(allowedProviders);
  if (!TOPIC_COUNTS.includes(target) || !topic.trim() || !['A1','A2','B1','B2','C1','C2'].includes(level) || !Array.isArray(previous) || previous.length > target || !allowed.length || !Number.isInteger(maxRequests) || maxRequests < 0 || maxRequests > topicRequestCount(target, previous.length) || !Number.isInteger(maxProviderAttempts) || maxProviderAttempts < 0 || maxProviderAttempts > vocabAttemptLimit(maxRequests, allowed.length)) throw Error('Проверьте тему, уровень, количество слов и разрешённых запросов.');
  let words = [...previous];
  let requests = 0;
  let providerAttempts = 0;
  let exhaustedProviders = [];
  const progress = (extra = {}) => ({ providerAttempts, maxProviderAttempts, exhaustedProviders: [...exhaustedProviders], ...extra });
  function record(data, budget, success) {
    const trace = readVocabProviderTrace(data, { allowedProviders: allowed, skipProviders: exhaustedProviders, attemptBudget: budget, success });
    providerAttempts += trace.providerAttempts;
    exhaustedProviders = allowed.filter(p => exhaustedProviders.includes(p) || trace.exhaustedProviders.includes(p));
    onTrace?.(progress({ attemptedProviders:trace.attemptedProviders, provider:trace.provider }));
    return trace;
  }
  // Partial batches may use the remaining calls in this exact consented run.
  // A failed provider is skipped in every later batch; fallback attempts count
  // against the same aggregate cap, never inflate the logical batch plan.
  while (words.length < target && requests < maxRequests && providerAttempts < maxProviderAttempts) {
    if (signal?.aborted) throw Error('Генерация остановлена.');
    const candidates = allowed.filter(p => !exhaustedProviders.includes(p));
    const attemptBudget = Math.min(candidates.length, maxProviderAttempts-providerAttempts);
    if (!attemptBudget) break;
    const count = Math.min(TOPIC_BATCH_SIZE, target - words.length);
    requests++;
    onRequest?.(count, requests, maxRequests, progress({ candidates:candidates.slice(0,attemptBudget) }));
    let data;
    try {
      data = await requestBatch({ topic: topic.trim(), level, count, avoidWords: words.map(row => row.word), allowHosted: true, allowedProviders:allowed, skipProviders:exhaustedProviders, attemptBudget }, signal);
    } catch (error) {
      // A server error may contain a safe trace; a lost network response does
      // not prove anything about attempts or allow another automatic request.
      if (!signal?.aborted && error?.data?.providerAttempts !== undefined) record(error.data, attemptBudget, false);
      throw error;
    }
    if (signal?.aborted) throw Error('Генерация остановлена.');
    const trace = record(data, attemptBudget, true);
    const batch = validateTopicBatch(data, count, words, allowed);
    words = [...words, ...batch.words];
    onBatch?.(words, { ...batch, provider:trace.provider }, progress());
  }
  return words;
}

// A preview never mutates the teacher's current material. Appending skips
// duplicates by English learned form only; the excluded count is shown in UI.
export function planTopicAppend(existing = [], generated = [], limit = 40) {
  const known = new Set(existing.map(row => topicWordKey(row.word)));
  const words = generated.filter(row => {
    const key = topicWordKey(row.word);
    if (!key || known.has(key)) return false;
    known.add(key); return true;
  });
  return { words, duplicateCount: generated.length - words.length, fits: existing.length + words.length <= limit };
}
