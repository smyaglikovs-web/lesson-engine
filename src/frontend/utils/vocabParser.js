// Vocabulary import and lesson generation use plain data. No network or AI needed.
const clean = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
const keyOf = value => clean(value).normalize('NFC').toLocaleLowerCase();
export const MAX_VOCAB_WORDS = 200;

export function normalizeVocabWords(words = []) {
  const seen = new Set();
  return (Array.isArray(words) ? words : []).flatMap(item => {
    const word = clean(item?.word), translation = clean(item?.translation);
    const example = clean(item?.example);
    const key = JSON.stringify([keyOf(word), keyOf(translation)]);
    if (!word || !translation || seen.has(key)) return [];
    seen.add(key);
    return [{ word, translation, example }];
  });
}

// Read quoted CSV/TSV fields, including commas and escaped double quotes.
function fields(line, delimiter) {
  const result = [];
  let value = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') { value += '"'; i++; }
      else if (quoted || !value.trim()) quoted = !quoted;
      else value += c;
    } else if (c === delimiter && !quoted) {
      result.push(value.trim());
      value = '';
    } else value += c;
  }
  if (quoted) return null;
  result.push(value.trim());
  return result;
}

export function inspectWordListText(rawText) {
  const lines = typeof rawText === 'string' ? rawText.replace(/^\uFEFF/, '').split(/\r?\n/).map(x => x.trim()).filter(Boolean) : [];
  const records = [];
  let invalidCount = 0, headerCount = 0;
  for (const [index, line] of lines.entries()) {
    // Match separators only outside CSV quotes. Prefer explicit delimiters to punctuation in examples.
    const explicit = ['\t', ';', '|'].map(delimiter => fields(line, delimiter));
    const validRow = row => row?.length >= 2 && row.length <= 3;
    const comma = fields(line, ',');
    const dash = !line.startsWith('"') && (line.includes(' — ') ? line.split(' — ') : line.includes(' - ') ? line.split(' - ') : null);
    const parts = explicit.find(validRow)
      || (validRow(dash) && (!validRow(comma) || / [—-] /.test(comma[0])) ? dash : comma);
    if (!parts || parts.length < 2 || parts.length > 3 || !clean(parts[0]) || !clean(parts[1])) {
      invalidCount++;
      continue;
    }
    const [word, translation, example = ''] = parts;
    if (index === 0 && /^(word|term|слово|термин)$/i.test(word) && /^(translation|meaning|definition|перевод|значение)$/i.test(translation)) {
      headerCount++;
      continue;
    }
    records.push({ word, translation, example });
  }
  const words = normalizeVocabWords(records);
  return { words, invalidCount, duplicateCount: records.length - words.length, headerCount };
}

export function parseWordListText(rawText) {
  return inspectWordListText(rawText).words;
}

function shuffle(items) {
  const array = [...items];
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

function safeCue(text) {
  return text.replace(/\[/g, '［').replace(/\]/g, '］').replace(/_{3,}/g, '…');
}

function gapSentence({ word, translation, example }) {
  // Bracket and pipe are reserved by the exercise answer syntax.
  if (/[\[\]|\r\n]/.test(word) || /_{3,}/.test(word) || /^[?_.\s-]+$/.test(word)) return '';
  const stem = word.replace(/\([^)]*\)/g, '').trim();
  if (stem && example) {
    const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const exact = new RegExp(`(?<![\\p{L}\\p{N}])(${escaped})(?![\\p{L}\\p{N}])`, 'iu');
    const match = safeCue(example).match(exact);
    if (match) {
      const phrase = safeCue(example);
      return phrase.slice(0, match.index) + '[' + match[0] + ']' + phrase.slice(match.index + match[0].length);
    }
  }
  return `${safeCue(translation)} → [${word}]`;
}

// Every scored choice needs at least two unique options. Repeated labels can make
// matching ambiguous, so keep those terms in the flashcards and writing practice.
function buildActivities(words) {
  const wordCounts = new Map(), translationCounts = new Map();
  for (const item of words) {
    const a = keyOf(item.word), b = keyOf(item.translation);
    wordCounts.set(a, (wordCounts.get(a) || 0) + 1);
    translationCounts.set(b, (translationCounts.get(b) || 0) + 1);
  }
  const distinct = words.filter(w => wordCounts.get(keyOf(w.word)) === 1 && translationCounts.get(keyOf(w.translation)) === 1);
  const matching = [];
  for (let start = 0; start < distinct.length; start += 6) {
    const group = distinct.slice(start, start + 6);
    if (group.length > 1) matching.push(group);
  }
  const quiz = words.filter(w => wordCounts.get(keyOf(w.word)) === 1).flatMap(w => {
    const wrong = new Map();
    for (const other of words) {
      if (keyOf(other.translation) !== keyOf(w.translation)) wrong.set(keyOf(other.translation), other.translation);
    }
    return wrong.size ? [{ w, wrong: [...wrong.values()] }] : [];
  }).slice(0, 10);
  const gaps = words.map(gapSentence).filter(Boolean).slice(0, 8);
  return { matching, quiz, gaps };
}

export function describeVocabStages(wordsList) {
  const words = normalizeVocabWords(wordsList);
  if (!words.length) return [];
  const { matching, quiz, gaps } = buildActivities(words);
  return [
    { name: 'Карточки', count: words.length },
    ...(matching.length ? [{ name: 'Пары', count: matching.reduce((sum, group) => sum + group.length, 0) }] : []),
    ...(quiz.length ? [{ name: 'Тест', count: quiz.length }] : []),
    { name: 'Практика', count: gaps.length + 1 }
  ];
}

// Generate the same established lesson schema, skipping stages which cannot be
// meaningfully built from the supplied data. One translated word is enough.
export function generateVocabLesson(topicTitle = 'Vocabulary Trainer', level = 'B2', wordsList = []) {
  const words = normalizeVocabWords(wordsList);
  if (!words.length) return null;
  const id = 'vocab-' + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
  const title = clean(topicTitle) || 'Vocabulary Trainer';
  const pages = [];
  const addPage = (name, blocks) => {
    const index = pages.length + 1;
    pages.push({ id: 'p' + index, title: `Этап ${index}: ${name}`, blocks });
  };
  addPage('Карточки', [
    { id: 'b-h1', type: 'heading', level: 1, text: title },
    { id: 'b-intro', type: 'text', text: 'Повторите слова: переверните карточку, затем прослушайте произношение.' },
    { id: 'b-fc', type: 'flashcards', title: `Target Vocabulary (${words.length})`, cards: words.map(w => ({ front: w.word, back: w.translation, example: w.example })) }
  ]);
  const { matching, quiz, gaps } = buildActivities(words);
  if (matching.length) addPage('Сопоставление пар', [
    { id: 'b-h2', type: 'heading', level: 2, text: 'Соедините слова и переводы' },
    ...matching.map((group, index) => ({ id: 'b-match-' + index, type: 'matching', instruction: `Группа ${index + 1}`, pairs: group.map(w => ({ left: w.word, right: w.translation })) }))
  ]);
  if (quiz.length) addPage('Тест на значения', [
    { id: 'b-h3', type: 'heading', level: 2, text: 'Выберите правильный перевод' },
    ...quiz.map(({ w, wrong }, index) => {
      const options = shuffle([w.translation, ...shuffle(wrong).slice(0, 3)]);
      return { id: 'b-mc-' + index, type: 'multiple_choice', question: `Как переводится «${w.word}»?`, options, correct: options.indexOf(w.translation), explanation: w.example ? `Пример: ${w.example}` : `Правильный перевод: ${w.translation}` };
    })
  ]);
  addPage('Активная практика', [
    { id: 'b-h4', type: 'heading', level: 2, text: 'Используйте слова в речи' },
    ...(gaps.length ? [{ id: 'b-gap', type: 'gap_fill', instruction: 'Вспомните слово по примеру или переводу.', text: gaps.join('\n') }] : []),
    { id: 'b-open', type: 'open_input', prompt: words.length === 1 ? 'Составьте предложение с изученным словом.' : `Выберите до ${Math.min(3, words.length)} новых слов и составьте свои предложения.` }
  ]);
  return { id, title, level, topic: 'Vocabulary Trainer', description: `Тренажёр слов: ${words.length} лексических единиц с карточками, произношением и активной практикой.`, pages };
}
