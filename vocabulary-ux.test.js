import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectWordListText, normalizeVocabWords, describeVocabStages, generateVocabLesson } from './src/frontend/utils/vocabParser.js';
import { prepareLesson } from './src/lessonInput.js';

test('vocabulary import accepts TSV, quoted CSV, headers, alternate separators and reports skipped lines', () => {
  const report = inspectWordListText('\uFEFFWord,Translation,Example\n"train","поезд","Take the train, please."\ntrain\tпоезд\nbook;книга;A book\nart | искусство\najar — приоткрытый, неплотно закрытый\nmissing\n"quote","цитата","He said ""hello""."');
  assert.equal(report.headerCount, 1);
  assert.equal(report.invalidCount, 1);
  assert.equal(report.duplicateCount, 1);
  assert.equal(report.words.length, 5);
  assert.equal(report.words[0].example, 'Take the train, please.');
  assert.equal(report.words[3].translation, 'приоткрытый, неплотно закрытый');
  assert.equal(report.words[4].example, 'He said "hello".');
});

test('dictionary practice excludes untranslated entries and case-insensitive duplicates', () => {
  const records = normalizeVocabWords([{word:'Train',translation:'поезд'}, {word:' train ',translation:'ПОЕЗД'}, {word:'book',translation:''}, {word:'car',translation:'машина'}]);
  assert.deepEqual(records.map(w => w.word), ['Train','car']);
  assert.equal(generateVocabLesson('empty','A1',[{word:'book'}]), null);
});

test('single word and no examples produce valid practice, never fake one-option quizzes', () => {
  const words = [{ word:'train', translation:'поезд' }];
  const lesson = prepareLesson(generateVocabLesson('Train','A1',words));
  assert.equal(lesson.pages.length, 2);
  assert.deepEqual(describeVocabStages(words).map(stage=>stage.name), ['Карточки','Практика']);
  assert.match(lesson.pages[1].blocks.find(b => b.type === 'gap_fill').text, /поезд.*\[train\]/);
  assert.match(lesson.pages[1].blocks.find(b => b.type === 'open_input').prompt, /изученным словом/);
});

test('same translations and repeated terms do not generate ambiguous choice or matching tasks', () => {
  const same = [{word:'car',translation:'машина'},{word:'automobile',translation:'Машина'}];
  const lesson = prepareLesson(generateVocabLesson('Car','A1',same));
  const types = lesson.pages.flatMap(p=>p.blocks.map(b=>b.type));
  assert.ok(!types.includes('multiple_choice') && !types.includes('matching'));
  const words = [...same,{word:'car',translation:'авто'},{word:'train',translation:'поезд'},{word:'book',translation:'книга'}];
  const validated = prepareLesson(generateVocabLesson('Transport','B1',words));
  const quiz = validated.pages.flatMap(p=>p.blocks).filter(b=>b.type==='multiple_choice');
  assert.ok(quiz.length);
  assert.ok(quiz.every(q => q.options.length >= 2 && new Set(q.options.map(s=>s.toLowerCase())).size===q.options.length));
  assert.ok(!quiz.some(q => q.question.includes('«car»')));
});

test('context gaps match whole words and protect syntax in cues; unsafe answer syntax stays in flashcards', () => {
  const words=[{word:'art',translation:'искусство',example:'The party celebrates art.'},
    {word:'he|she',translation:'он или она'},{word:'book',translation:'[книга]'}];
  const blocks = prepareLesson(generateVocabLesson('Words','B1',words)).pages.flatMap(p=>p.blocks);
  const gap = blocks.find(b=>b.type==='gap_fill');
  assert.match(gap.text, /party celebrates \[art\]/);
  assert.match(gap.text, /［книга］.*\[book\]/);
  assert.doesNotMatch(gap.text, /\[he\|she\]/);
  assert.equal(blocks.find(b=>b.type==='flashcards').cards.length,3);
  assert.notEqual(generateVocabLesson('Words','B1',words).id,generateVocabLesson('Words','B1',words).id);
});
