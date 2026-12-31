// A topic run has a fixed, consented target. Each validated batch is independent
// and retained; a provider error/cancellation stops immediately, never retries.
export const TOPIC_COUNTS = Object.freeze([10, 20, 30, 40]);
export const TOPIC_BATCH_SIZE = 8;
export const topicWordKey = value => String(value ?? '').replace(/\s+/gu, ' ').trim().normalize('NFC').replace(/[‘’ʼ]/gu, "'").replace(/[‐‑]/gu, '-').toLocaleLowerCase('en-US');
export const topicRequestCount = (target, completed = 0) => Math.ceil(Math.max(0, target - completed) / TOPIC_BATCH_SIZE);
const fields = { word: 120, translation: 240, example: 500 };
const validField = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;

export function validateTopicBatch(data, count, previous = []) {
  if (data?.success !== true || data.mode !== 'vocab_generated' || data.provider !== 'groq' || data.requiresTeacherReview !== true || !Array.isArray(data.words) || data.words.length !== count) throw Error('Сервис не подтвердил полный корректный пакет слов. Черновик не перезаписан.');
  const known = new Set(previous.map(row => topicWordKey(row.word)));
  return data.words.map(row => {
    if (!row || !Object.entries(fields).every(([key, limit]) => validField(row[key], limit))) throw Error('В ответе есть пустые или слишком длинные поля. Этот пакет не добавлен.');
    const word = row.word.trim(); const key = topicWordKey(word);
    if (!/[\p{L}\p{N}]/u.test(word) || known.has(key)) throw Error('Сервис вернул повтор или некорректное слово. Этот пакет не добавлен.');
    known.add(key);
    return { word, translation: row.translation.trim(), example: row.example.trim() };
  });
}

export async function generateTopicBatches({ topic, level, target, previous = [], signal, requestBatch, onBatch, onRequest }) {
  if (!TOPIC_COUNTS.includes(target) || !topic.trim() || !['A1','A2','B1','B2','C1','C2'].includes(level) || !Array.isArray(previous) || previous.length > target) throw Error('Проверьте тему, уровень и количество слов.');
  let words = [...previous];
  while (words.length < target) {
    if (signal?.aborted) throw Error('Генерация остановлена.');
    const count = Math.min(TOPIC_BATCH_SIZE, target - words.length);
    onRequest?.(count);
    const data = await requestBatch({ topic: topic.trim(), level, count, avoidWords: words.map(row => row.word), allowHosted: true }, signal);
    if (signal?.aborted) throw Error('Генерация остановлена.');
    words = [...words, ...validateTopicBatch(data, count, words)];
    onBatch?.(words);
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
