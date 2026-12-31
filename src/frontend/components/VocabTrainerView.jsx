import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Check, Clipboard, FileUp, Link, Play, Sparkles, Headphones, Layers, PenLine, ListChecks, MessageSquare, Plus, WandSparkles } from 'lucide-react';
import { inspectVocabPracticeText, normalizePracticeWords, describePracticePack, createVocabPracticeLesson, hasGradedVocabHomework, MAX_VOCAB_PACK_WORDS } from '../utils/vocabPractice.js';
import { prepareLesson } from '../../lessonInput.js';
import { apiFetch } from '../utils/api.js';
import { useFeedback } from './ui/FeedbackProvider.jsx';
import { VocabTopicGenerator } from './VocabTopicGenerator.jsx';
import { planTopicAppend } from '../utils/vocabTopic.js';
import { vocabProvidersFromStatus, vocabProviderChain, vocabProviderLabel, readVocabProviderTrace } from '../utils/vocabProviders.js';
import './vocabulary-paper.css';
import './vocab-practice-studio.css';

const sample = 'reschedule\tперенести встречу\tWe need to reschedule the meeting.\navailable\tдоступный, свободный\tAre you available on Friday?\ndeadline\tкрайний срок\tThe deadline is next week.\nfollow up\tуточнить, связаться снова\tI will follow up tomorrow.\nconfirm\tподтвердить\tPlease confirm the new time.\nflexible\tгибкий\tOur schedule is flexible.';
const maxFileSize = 1024 * 1024;
const MAX_BATCH = 6;
const LIMITS = { word: 160, translation: 600, example: 1000 };
const AI_LIMITS = { word: 120, translation: 240, example: 500 };
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const WORD_MODES = [
  { key: 'recognize', label: 'Узнать слово', description: 'Английское слово → значение', icon: ListChecks, tone: 'lavender' },
  { key: 'listen', label: 'Услышать', description: 'Локальный звук → выбор слова', icon: Headphones, tone: 'peach' },
  { key: 'recall', label: 'Вспомнить', description: 'Перевод → английский ответ', icon: Layers, tone: 'yellow' },
  { key: 'write', label: 'Написать на слух', description: 'Локальный звук → правописание', icon: PenLine, tone: 'blue' },
  { key: 'context', label: 'В контексте', description: 'Пропуск в вашем примере', icon: MessageSquare, tone: 'mint' },
];
const plainRows = rows => rows.map(({ word, translation, example }) => ({ word: word.trim(), translation: translation.trim(), example: example.trim() }));
const isIncomplete = row => !row.translation.trim() || !row.example.trim();
const isValidRow = row => Boolean(row.word.trim()) && Object.entries(LIMITS).every(([key, limit]) => row[key].length <= limit);
const isValidAiRow = row => Boolean(row.word.trim()) && Object.entries(AI_LIMITS).every(([key, limit]) => row[key].length <= limit);
const ISSUE_LABELS = { invalid_quote: 'проверьте кавычки', too_many_fields: 'больше трёх полей', missing_word: 'не указано слово', field_too_long: 'слишком длинное поле', duplicate: 'повторяющаяся запись' };

function SectionHeading({ number, title, detail }) {
  return <div className="vs-step-heading"><span className="vs-step-number" aria-hidden="true">{number}</span><div><h2>{title}</h2>{detail && <p>{detail}</p>}</div></div>;
}

export const VocabTrainerView = ({ onCancel, onStartLive }) => {
  const { toast, confirm } = useFeedback();
  const [inputText, setInputText] = useState('');
  const [topicTitle, setTopicTitle] = useState('Vocabulary Trainer');
  const [level, setLevel] = useState('B2');
  const [rows, setRows] = useState(null);
  const [reviewedSource, setReviewedSource] = useState('');
  const [reviewedInvalid, setReviewedInvalid] = useState(0);
  const [acceptSkipped, setAcceptSkipped] = useState(false);
  const [rowsDirty, setRowsDirty] = useState(false);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(null);
  const [fileError, setFileError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [selected, setSelected] = useState([]);
  const [aiStatus, setAiStatus] = useState('loading');
  const [aiProviders, setAiProviders] = useState([]);
  const [suggestionTrace, setSuggestionTrace] = useState(null);
  const [allowHosted, setAllowHosted] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [topicPreviewCount, setTopicPreviewCount] = useState(0);
  const [aiError, setAiError] = useState('');
  const [proposals, setProposals] = useState([]);
  const [chosenFields, setChosenFields] = useState([]);
  const fileInput = useRef(null);
  const reviewRef = useRef(null);
  const shareRef = useRef(null);
  const pendingSave = useRef(null);
  const nextRow = useRef(0);
  const actionBusy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    let live = true;
    apiFetch('/api/ai/status', { timeoutMs: 10000, cache: 'no-store' }).then(data => {
      if (live) { const providers = vocabProvidersFromStatus(data); setAiProviders(providers); setAiStatus(providers.length ? 'ready' : 'unavailable'); }
    }).catch(() => { if (live) setAiStatus('unavailable'); });
    return () => { live = false; };
  }, []);

  const parsed = useMemo(() => inspectVocabPracticeText(inputText), [inputText]);
  const overImport = parsed.words.length > MAX_VOCAB_PACK_WORDS;
  const sourceChanged = rows !== null && inputText !== reviewedSource;
  const pack = useMemo(() => describePracticePack(rows ? plainRows(rows) : parsed.words), [rows, parsed.words]);
  const reviewRows = rows || [];
  const validRows = reviewRows.every(isValidRow);
  const duplicateRows = validRows && normalizePracticeWords(plainRows(reviewRows)).length !== reviewRows.length;
  const eligibleRows = reviewRows.filter(row => isIncomplete(row) && isValidAiRow(row));
  const selectedRows = eligibleRows.filter(row => selected.includes(row.id));
  const draftExists = Boolean(inputText.trim()) || Boolean(reviewRows.length);
  const busy = reading || saving || requesting || generating;
  const locked = Boolean(saved) || busy;
  const canParse = parsed.words.length > 0 && !overImport && !locked;
  const canSave = !locked && !topicPreviewCount && rows !== null && !sourceChanged && reviewRows.length > 0 && reviewRows.length <= MAX_VOCAB_PACK_WORDS && validRows && !duplicateRows && (!reviewedInvalid || acceptSkipped) && Boolean(topicTitle.trim());

  function resetSuggestions() {
    setSelected([]); setAllowHosted(false); setProposals([]); setChosenFields([]); setAiError(''); setSuggestionTrace(null);
  }
  function changeInput(value) {
    setInputText(value); setFileError(''); setSaveError('');
  }
  async function handleFileUpload(e) {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file || locked) return;
    if (file.size > maxFileSize) { setFileError('Файл больше 1 МБ. Разделите список на несколько частей.'); return; }
    setReading(true); setFileError('');
    try { const text = await file.text(); if (mounted.current) changeInput(text); }
    catch { if (mounted.current) setFileError('Не удалось прочитать файл. Попробуйте TXT или вставьте текст вручную.'); }
    finally { if (mounted.current) setReading(false); }
  }
  async function commitImport() {
    if (!canParse) return;
    if (rowsDirty && !(await confirm({ title: 'Заменить список для проверки?', message: 'Ручные правки в таблице будут заменены новым исходным списком. Сохранённые наборы не изменятся.', confirmText: 'Разобрать заново' }))) return;
    if (!mounted.current) return;
    setRows((parsed.rows || parsed.words).map(row => ({ id: `row-${++nextRow.current}`, word: row.word || '', translation: row.translation || '', example: row.example || '' })));
    setReviewedSource(inputText); setReviewedInvalid(parsed.invalidCount || 0); setAcceptSkipped(false); setRowsDirty(false); setSaveError(''); resetSuggestions();
    requestAnimationFrame(() => { reviewRef.current?.focus({ preventScroll: true }); reviewRef.current?.scrollIntoView({ block: 'start' }); });
  }
  function beginManual() {
    if (locked || rows !== null) return;
    setRows([{ id: `row-${++nextRow.current}`, word: '', translation: '', example: '' }]);
    setReviewedSource(inputText); setReviewedInvalid(0); setRowsDirty(true);
    requestAnimationFrame(() => { reviewRef.current?.focus({ preventScroll: true }); reviewRef.current?.scrollIntoView({ block: 'start' }); });
  }
  async function leave() {
    if (!saved && (inputText.trim() || reviewRows.length || topicPreviewCount) && !(await confirm({ title: 'Выйти из мастерской?', message: 'Новый набор ещё не сохранён. Если выйти сейчас, правки списка в этой вкладке будут потеряны. Сохранённые уроки не изменятся.', confirmText: 'Выйти без сохранения', cancelText: 'Продолжить' }))) return;
    onCancel?.();
  }
  function focusReview() {
    requestAnimationFrame(() => { reviewRef.current?.focus({ preventScroll: true }); reviewRef.current?.scrollIntoView({ block: 'start' }); });
  }
  async function replaceWithTopic(preview) {
    if (locked || !preview.words.length) return false;
    if (draftExists && !(await confirm({ title: 'Заменить текущий черновик?', message: 'Исходный текст и ручные правки в этой вкладке будут заменены новым предложенным набором. Сохранённые уроки и словарь не изменятся.', confirmText: 'Заменить черновик', cancelText: 'Оставить текущий список' }))) return false;
    if (!mounted.current) return false;
    setInputText(''); setReviewedSource(''); setReviewedInvalid(0); setAcceptSkipped(false);
    setTopicTitle(preview.topic); setLevel(preview.level);
    setRows(preview.words.map(row => ({ ...row, id: `row-${++nextRow.current}` })));
    setRowsDirty(true); setFileError(''); setSaveError(''); resetSuggestions(); focusReview();
    return true;
  }
  function appendTopic(words) {
    if (locked || rows === null || sourceChanged || !validRows || duplicateRows || (reviewedInvalid > 0 && !acceptSkipped)) return false;
    const planned = planTopicAppend(reviewRows, words, MAX_VOCAB_PACK_WORDS);
    if (!planned.fits || !planned.words.length) return false;
    setRows(prev => [...prev, ...planned.words.map(row => ({ ...row, id: `row-${++nextRow.current}` }))]);
    setRowsDirty(true); setSaveError(''); resetSuggestions(); focusReview();
    return true;
  }
  function editRow(id, key, value) {
    setRows(prev => prev.map(row => row.id === id ? { ...row, [key]: value } : row));
    setRowsDirty(true); setSaveError(''); setAllowHosted(false);
    // Any pending proposal for an edited term is invalidated so it cannot overwrite edits.
    if (key === 'word') { setProposals(prev => prev.filter(row => row.id !== id)); setChosenFields(prev => prev.filter(field => !field.startsWith(id + ':'))); }
  }
  function addRow() {
    if (locked || reviewRows.length >= MAX_VOCAB_PACK_WORDS) return;
    const id = `row-${++nextRow.current}`;
    setRows(prev => [...(prev || []), { id, word: '', translation: '', example: '' }]);
    setRowsDirty(true); setAllowHosted(false); setSaveError('');
    requestAnimationFrame(() => document.getElementById(`${id}-word`)?.focus());
  }
  function removeRow(id) {
    setRows(prev => prev.filter(row => row.id !== id)); setRowsDirty(true); setSaveError(''); setAllowHosted(false);
    setSelected(prev => prev.filter(item => item !== id)); setProposals(prev => prev.filter(item => item.id !== id)); setChosenFields(prev => prev.filter(field => !field.startsWith(id + ':')));
  }
  function toggleRow(id) {
    const active = selectedRows.map(row => row.id);
    setSelected(active.includes(id) ? active.filter(item => item !== id) : active.length < MAX_BATCH ? [...active, id] : active); setAllowHosted(false); setAiError('');
  }
  async function suggestRows() {
    if (actionBusy.current || locked || aiStatus !== 'ready' || !aiProviders.length || !allowHosted || !selectedRows.length || selectedRows.length > MAX_BATCH || !selectedRows.every(isValidAiRow)) return;
    const snapshot = selectedRows.map(row => ({ ...row }));
    const allowedProviders = [...aiProviders], attemptBudget = allowedProviders.length;
    actionBusy.current = true; setRequesting(true); setAllowHosted(false); setAiError(''); setProposals([]); setChosenFields([]); setSuggestionTrace(null);
    try {
      const data = await apiFetch('/api/ai/vocab-suggest', { method: 'POST', body: JSON.stringify({ level, words: plainRows(snapshot), allowHosted: true, allowedProviders, skipProviders: [], attemptBudget }) });
      const trace = readVocabProviderTrace(data, { allowedProviders, attemptBudget, success:true });
      if (mounted.current) setSuggestionTrace({...trace,attemptBudget});
      if (!data?.success || data.requiresTeacherReview !== true || !Array.isArray(data.suggestions) || data.suggestions.length !== snapshot.length) throw Error('Сервис не подтвердил корректные предложения. Заполните поля вручную.');
      const found = new Set();
      const proposals = [];
      for (const item of data.suggestions) {
        const source = Number.isInteger(item?.index) ? snapshot[item.index] : null;
        if (!source || found.has(item.index) || item.word !== source.word.trim()) throw Error('Сервис вернул предложение для другого слова. Ничего не применено.');
        found.add(item.index);
        const proposed = { id: source.id, word: source.word, fields: {} };
        for (const key of ['translation', 'example']) {
          if (!source[key].trim() && typeof item[key] === 'string' && item[key].trim() && item[key].length <= AI_LIMITS[key]) proposed.fields[key] = item[key].trim();
        }
        if (Object.keys(proposed.fields).length) proposals.push(proposed);
      }
      if (!mounted.current) return;
      setProposals(proposals);
      if (!proposals.length) setAiError('Для выбранных полей не найдено однозначных вариантов. Можно добавить их вручную.');
    } catch (error) {
      if (mounted.current) {
        if(error.data?.providerAttempts !== undefined) { try { setSuggestionTrace({...readVocabProviderTrace(error.data,{allowedProviders,attemptBudget}),attemptBudget}); } catch { /* unconfirmed route; never retry */ } }
        setAiError(error.status === 429 ? 'Доступные бесплатные лимиты исчерпаны. Подождите и разрешите новый запрос только при необходимости или заполните поля вручную.' : (error.message || 'Не удалось получить предложения. Список не изменён.'));
      }
    } finally { actionBusy.current = false; if (mounted.current) setRequesting(false); }
  }
  function applyProposals() {
    if (locked || !chosenFields.length) return;
    const applicable = reviewRows.reduce((count, row) => {
      const proposed = proposals.find(item => item.id === row.id && item.word === row.word);
      return count + ['translation', 'example'].filter(key => proposed?.fields[key] && !row[key].trim() && chosenFields.includes(`${row.id}:${key}`)).length;
    }, 0);
    if (!applicable) { resetSuggestions(); toast.info('Выбранные поля уже заполнены или изменены. Ничего не заменено.'); return; }
    setRows(prev => prev.map(row => {
      const proposed = proposals.find(item => item.id === row.id && item.word === row.word);
      if (!proposed) return row;
      const updated = { ...row };
      for (const key of ['translation', 'example']) {
        if (!row[key].trim() && chosenFields.includes(`${row.id}:${key}`) && proposed.fields[key]) updated[key] = proposed.fields[key];
      }
      return updated;
    }));
    setRowsDirty(true); setSaveError(''); resetSuggestions(); toast.success('Выбранные предложения добавлены в список для проверки.');
  }
  async function handleCreateAndSave(e) {
    e.preventDefault();
    if (!canSave || actionBusy.current) return;
    actionBusy.current = true; setSaving(true); setSaveError('');
    try {
      const words = plainRows(reviewRows);
      const signature = JSON.stringify([topicTitle.trim(), level, words]);
      if (pendingSave.current?.signature !== signature) {
        const lesson = createVocabPracticeLesson(topicTitle.trim(), level, words);
        pendingSave.current = { signature, lesson };
      }
      const { lesson } = pendingSave.current;
      const validated = prepareLesson(lesson);
      const data = await apiFetch('/api/lessons', { method: 'POST', body: JSON.stringify({ ...validated, id: lesson.id }) });
      if (!data?.success || !data?.id) throw Error('Сервер не подтвердил сохранение тренажёра.');
      if (!mounted.current) return;
      setSaved({ id: data.id, homework: hasGradedVocabHomework(lesson) }); setRowsDirty(false); resetSuggestions();
      toast.success('Набор слов сохранён.'); requestAnimationFrame(() => { shareRef.current?.focus({ preventScroll: true }); shareRef.current?.scrollIntoView({ block: 'start' }); });
    } catch (error) { if (mounted.current) setSaveError(error.message || 'Ошибка сохранения. Список остался в редакторе.'); }
    finally { actionBusy.current = false; if (mounted.current) setSaving(false); }
  }
  async function copyToClipboard(value) {
    try { await navigator.clipboard.writeText(value); toast.success('Ссылка скопирована'); }
    catch { toast.info('Выделите ссылку в поле и скопируйте вручную.'); }
  }
  const shareLinks = saved ? [
    { label: 'Самостоятельная практика', detail: 'Новый тренажёр: личные раунды, повторение ошибок. Ответы не отправляются.', value: `${window.location.origin}/?trainer=${encodeURIComponent(saved.id)}`, icon: Play },
    ...(saved.homework ? [{ label: 'Домашняя работа', detail: 'Обычные задания урока с отправкой результата преподавателю после сдачи.', value: `${window.location.origin}/?homework=${encodeURIComponent(saved.id)}`, icon: Link }] : [])
  ] : [];

  return <section className="vp-root vs-root vs-teacher" aria-labelledby="trainer-title">
    <header className="vs-teacher-hero">
      <div className="vs-hero-copy">
        <button type="button" className="vp-back" disabled={busy} onClick={leave}><ArrowLeft size={17} aria-hidden="true"/> В библиотеку</button>
        <p className="vs-eyebrow"><span/> Paper Studio / мастерская слов</p>
        <h1 id="trainer-title">Лексическая <em>лаборатория.</em></h1>
        <p>Создайте слова по теме или вставьте свой список. Превратите его в самостоятельную практику: узнавание, воспроизведение, диктант и контекст. Проверьте материал и отправьте ученику ссылку.</p>
        <div className="vs-hero-tags"><span>Без обязательного ИИ</span><span>Раунды по 10 слов</span></div>
      </div>
      <div className="vs-hero-art" aria-hidden="true"><div className="vs-art-sheet vs-art-sheet--back"><span>01</span><i/></div><div className="vs-art-sheet vs-art-sheet--front"><small>THE WORD FILE</small><strong>Aa.</strong><i/><i/><i/></div><span className="vs-art-tab">/ recall</span></div>
    </header>

    <VocabTopicGenerator aiStatus={aiStatus} providers={aiProviders} disabled={Boolean(saved) || reading || saving || requesting} currentLevel={level} draftExists={draftExists} reviewedRows={reviewRows} canAppend={rows !== null && !sourceChanged && validRows && !duplicateRows && (!reviewedInvalid || acceptSkipped)} onReplace={replaceWithTopic} onAppend={appendTopic} onBusyChange={setGenerating} onPreviewChange={setTopicPreviewCount}/>
    <form onSubmit={handleCreateAndSave} className="vs-teacher-form">
      <div className="vs-teacher-top">
        <fieldset className="vs-sheet vs-import" disabled={locked}>
          <SectionHeading number="01" title="Свой список" detail="Альтернатива ИИ: вставьте слова или загрузите небольшой текстовый файл."/>
          <div className="vp-form-grid vs-form-grid">
            <label htmlFor="vocab-title">Название набора<input id="vocab-title" value={topicTitle} maxLength={120} onChange={e => setTopicTitle(e.target.value)} required placeholder="Например, Work & meetings"/></label>
            <label htmlFor="vocab-level">CEFR<select id="vocab-level" value={level} onChange={e => { setLevel(e.target.value); setAllowHosted(false); }} >{LEVELS.map(value => <option key={value}>{value}</option>)}</select></label>
          </div>
          <label htmlFor="vocab-input">Слова, перевод, пример</label>
          <p className="vs-help">Одна строка — одно слово или фраза. Можно добавить перевод и пример через табуляцию, ;, |, запятую или тире с пробелами. В CSV используйте кавычки для фраз с запятыми. Перевод и пример могут быть пустыми.</p>
          <textarea id="vocab-input" rows={8} value={inputText} onChange={e => changeInput(e.target.value)} placeholder={sample}/>
          <div className="vs-import-actions">
            <button type="button" className="vp-secondary" onClick={() => fileInput.current?.click()}><FileUp size={18}/>{reading ? 'Читаем…' : 'TXT / TSV / CSV'}</button>
            <input ref={fileInput} type="file" accept=".txt,.tsv,.csv,text/plain,text/csv,text/tab-separated-values" className="sr-only" aria-label="Загрузить список слов из файла" onChange={handleFileUpload} tabIndex={-1}/>
            {!inputText.trim() && <button type="button" className="vp-plain" onClick={() => { changeInput(sample); if (topicTitle === 'Vocabulary Trainer') setTopicTitle('Work & meetings'); }}>Вставить пример</button>}
            {inputText.trim() && <button type="button" className="vp-plain" onClick={() => changeInput('')}>Очистить исходник</button>}
          </div>
          {fileError && <p role="alert" className="vs-alert vs-alert--error">{fileError}</p>}
          <div className="vs-import-status" role="status"><strong>{parsed.words.length}</strong><span>распознано · максимум {MAX_VOCAB_PACK_WORDS}</span>{parsed.bareCount > 0 && <small>{parsed.bareCount} без перевода</small>}</div>
          {overImport && <p role="alert" className="vs-alert vs-alert--error">В наборе до {MAX_VOCAB_PACK_WORDS} слов. Разделите исходник на несколько наборов — слова не обрезаются автоматически.</p>}
          {(parsed.invalidCount > 0 || parsed.duplicateCount > 0) && <div className="vs-alert" role="status">{parsed.invalidCount > 0 && <p>Не распознано строк: {parsed.invalidCount}. Исправьте их или явно подтвердите пропуск на этапе проверки.</p>}{parsed.duplicateCount > 0 && <p>Повторяющихся записей пропущено: {parsed.duplicateCount}.</p>}{parsed.issues?.length > 0 && <details><summary>Посмотреть строки</summary><ul>{parsed.issues.slice(0, 12).map((issue, i) => <li key={i}>Строка {issue.line}: {ISSUE_LABELS[issue.reason] || 'проверьте формат'}</li>)}{parsed.issues.length > 12 && <li>И ещё {parsed.issues.length - 12}.</li>}</ul></details>}</div>}
          {sourceChanged && <p className="vs-alert">Исходник изменился. Таблица проверки сохранена отдельно; примените новый список, если хотите его заменить.</p>}
          <button type="button" className="vp-primary vs-wide" disabled={!canParse} onClick={commitImport}>{rows === null ? 'Разобрать список' : 'Разобрать заново'} <ArrowRight size={19}/></button>
          {rows === null && !inputText.trim() && <button type="button" className="vp-plain" onClick={beginManual}>Начать с пустой таблицы</button>}
        </fieldset>

        <aside className="vs-sheet vs-plan" aria-labelledby="pack-plan-heading">
          <div className="vs-plan-top"><span className="vs-mini-tag">План тренировки</span><BookOpen size={24} aria-hidden="true"/></div>
          <h2 id="pack-plan-heading">Один набор.<br/>Пять способов.</h2>
          <div className="vs-pack-count"><strong>{pack.wordCount || 0}</strong><div><span>слов в наборе</span><small>{pack.roundCount || 0} раундов · по 10 слов</small></div></div>
          <div className="vs-mode-list">{WORD_MODES.map(({ key, label, description, icon: Icon, tone }) => <article key={key} className="vs-mode-row" data-tone={tone}><span className="vs-mode-icon"><Icon size={20} aria-hidden="true"/></span><div><strong>{label}</strong><small>{description}</small></div><span className="vs-mode-count" aria-label={`${pack.modeCounts?.[key] || 0} слов подходят`}>{pack.modeCounts?.[key] || 0}</span></article>)}</div>
          <p className="vs-help">Числа показывают доступные слова для каждого режима, а не количество запланированных вопросов. Сложные слова повторяются в рамках сессии. Для аудирования нужен локальный английский голос устройства.</p>
        </aside>
      </div>

      {rows !== null && <section className="vs-sheet vs-review" aria-labelledby="vocab-review-heading" ref={reviewRef} tabIndex={-1}>
        <div className="vs-review-head"><div><SectionHeading number="02" title="Проверьте слова" detail="Редактируйте значения и примеры перед сохранением."/><h2 id="vocab-review-heading" className="sr-only">Проверка слов</h2></div><div className="vs-review-metrics"><span><strong>{reviewRows.length}</strong> строк</span><span><strong>{pack.translatedCount || 0}</strong> с переводом</span><span><strong>{pack.contextCount || 0}</strong> с контекстом</span></div></div>
        {sourceChanged && <p role="alert" className="vs-alert vs-alert--error">Сначала примените изменения исходника. Текущая проверенная таблица сохранена в этой вкладке.</p>}
        <p className="vs-help">Прокручивайте таблицу для проверки всех слов. Панель подсказок и сохранения находится сразу под ней.</p>
        <fieldset disabled={locked || sourceChanged} className="vs-rows-wrap" aria-label="Редактируемый список слов">
          <div className="vs-table-head" aria-hidden="true"><span>№</span><span>Слово / фраза</span><span>Значение</span><span>Пример в контексте</span><span>ИИ</span><span/></div>
          {reviewRows.map((row, i) => <div key={row.id} className="vs-word-edit" data-invalid={!isValidRow(row)}>
            <span className="vs-row-index" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
            <label htmlFor={`${row.id}-word`}><span>Слово {i + 1}</span><input id={`${row.id}-word`} value={row.word} maxLength={LIMITS.word} onChange={e => editRow(row.id, 'word', e.target.value)} required/></label>
            <label htmlFor={`${row.id}-translation`}><span>Перевод {i + 1}</span><input id={`${row.id}-translation`} value={row.translation} maxLength={LIMITS.translation} placeholder="Необязательно" onChange={e => editRow(row.id, 'translation', e.target.value)}/></label>
            <label htmlFor={`${row.id}-example`}><span>Пример {i + 1}</span><textarea id={`${row.id}-example`} rows={2} value={row.example} maxLength={LIMITS.example} placeholder="Предложение со словом" onChange={e => editRow(row.id, 'example', e.target.value)}/></label>
            <label className="vs-row-choice"><input type="checkbox" aria-label={`Дополнить ${row.word || `строку ${i + 1}`} с ИИ`} checked={selectedRows.some(item => item.id === row.id)} disabled={!isIncomplete(row) || !isValidAiRow(row) || (!selectedRows.some(item => item.id === row.id) && selectedRows.length >= MAX_BATCH)} onChange={() => toggleRow(row.id)}/><span>ИИ</span></label>
            <button type="button" className="vs-remove-row" aria-label={`Убрать строку ${i + 1} из нового списка`} onClick={() => removeRow(row.id)}>×</button>
          </div>)}
          <button type="button" className="vp-secondary vs-add-row" disabled={reviewRows.length >= MAX_VOCAB_PACK_WORDS} onClick={addRow}><Plus size={18}/> Добавить строку</button>
        </fieldset>
        {!validRows && <p role="alert" className="vs-alert vs-alert--error">Проверьте пустые слова и длину полей: слово до 160, перевод до 600, пример до 1000 знаков. Исходные данные не обрезаются.</p>}
        {duplicateRows && <p role="alert" className="vs-alert vs-alert--error">В таблице есть повторяющиеся пары. Измените или уберите дубликаты.</p>}
        {reviewedInvalid > 0 && <label className="vs-consent"><input type="checkbox" checked={acceptSkipped} disabled={locked} onChange={e => setAcceptSkipped(e.target.checked)}/><span>Я проверил(а) {reviewedInvalid} нераспознанных строк и сохраняю только слова в таблице.</span></label>}
        <div className="vs-ai-box">
          <div className="vs-ai-title"><span className="vs-mode-icon"><WandSparkles size={22} aria-hidden="true"/></span><div><h3>Дополнить текущий материал</h3><p>Необязательно: выбирайте до {MAX_BATCH} неполных строк за один запрос. ИИ предлагает только пустые поля. Для ИИ: слово до 120, перевод до 240, пример до 500 знаков.</p></div></div>
          <p className="vs-ai-eligibility" role="status">{sourceChanged ? 'Сначала разберите изменённый исходник.' : eligibleRows.length ? `Подходят для дополнения: ${eligibleRows.length}. Выберите строки, где нет перевода или примера.` : reviewRows.length && reviewRows.every(row => row.word.trim() && !isIncomplete(row)) ? 'Все строки уже заполнены — дополнение не требуется. Чтобы получить новые слова, используйте «Создать набор по теме» выше.' : 'Нет подходящих неполных строк. Укажите слово и оставьте пустым перевод или пример; проверьте ограничения длины полей.'}</p>
          {aiStatus !== 'ready' && <p className="vs-help">{aiStatus === 'loading' ? 'Проверяем настройки бесплатных сервисов…' : 'Подтверждённые бесплатные сервисы недоступны. Все поля можно заполнить вручную.'}</p>}
          <div className="vs-ai-actions"><button type="button" className="vp-secondary" disabled={locked || sourceChanged || !eligibleRows.length} onClick={() => { setSelected(eligibleRows.slice(0, MAX_BATCH).map(row => row.id)); setAllowHosted(false); }}>Выбрать первые 6 неполных</button><span role="status">Выбрано {selectedRows.length} из {MAX_BATCH}</span></div>
          {aiProviders.length > 0 && <label className="vs-consent"><input type="checkbox" checked={allowHosted} disabled={locked || sourceChanged || aiStatus !== 'ready' || !selectedRows.length} onChange={e => setAllowHosted(e.target.checked)}/><span>Разрешаю {aiProviders.length === 1 ? `один бесплатный запрос ${vocabProviderChain(aiProviders)}` : `до ${aiProviders.length} бесплатных запросов: ${vocabProviderChain(aiProviders) || "нет доступных сервисов"}`} для выбранных слов. Отправляются слова и уже указанные переводы; не включайте личные данные ученика.{aiProviders.length > 1 ? " Резерв используется автоматически при сбое, платные модели не вызываются." : ""}</span></label>}
          <button type="button" className="vp-secondary" disabled={locked || sourceChanged || aiStatus !== 'ready' || !selectedRows.length || !allowHosted || !selectedRows.every(isValidAiRow)} onClick={suggestRows}><Sparkles size={18}/>{requesting ? `Проверяем ${vocabProviderChain(aiProviders)}…` : 'Получить предложения'}</button>
          {suggestionTrace && <div className="vs-provider-trace" role="status"><span>Бесплатных обращений: <strong>{suggestionTrace.providerAttempts} / {suggestionTrace.attemptBudget}</strong></span>{suggestionTrace.provider && <span>Ответ: <strong>{vocabProviderLabel(suggestionTrace.provider)}</strong></span>}{suggestionTrace.exhaustedProviders.length > 0 && <span>Пропущены: <strong>{vocabProviderChain(suggestionTrace.exhaustedProviders)}</strong></span>}</div>}
          {aiError && <p role="alert" className="vs-alert vs-alert--error">{aiError}</p>}
          {proposals.length > 0 && <div className="vs-ai-review"><h3>Предложения не применены</h3><p>Выберите только те варианты, которые подходят вашим словам.</p>{proposals.map(proposal => <article key={proposal.id}><strong>{proposal.word}</strong>{Object.entries(proposal.fields).map(([field, value]) => { const key = `${proposal.id}:${field}`; const row = reviewRows.find(item => item.id === proposal.id); const canApply = row && row.word === proposal.word && !row[field].trim(); return <label className="vs-consent" key={field}><input type="checkbox" checked={canApply && chosenFields.includes(key)} disabled={locked || !canApply} onChange={() => setChosenFields(prev => prev.includes(key) ? prev.filter(item => item !== key) : [...prev, key])}/><span><small>{field === 'translation' ? 'Перевод' : 'Пример'}</small>{value}</span></label>; })}</article>)}<div className="vs-ai-actions"><button type="button" className="vp-primary" disabled={locked || !chosenFields.length} onClick={applyProposals}>Применить выбранные</button><button type="button" className="vp-plain" onClick={resetSuggestions}>Не применять</button></div></div>}
        </div>
        <div className="vs-save-bar"><div><h3>Готово к сохранению?</h3><p>{topicPreviewCount > 0 ? 'Сначала перенесите или отбросьте отдельный черновик ИИ выше. Текущий список не изменён.' : pack.bareCount > 0 ? `${pack.bareCount} слов без перевода: для них доступны только подходящие персональные упражнения, не оценка перевода.` : 'Список сохранится как новый набор в библиотеке. Ссылку отправляете вы.'}</p></div>{!saved && <button type="submit" className="vp-primary" disabled={!canSave}>{saving ? 'Сохраняем…' : `Сохранить набор (${reviewRows.length})`} <ArrowRight size={19}/></button>}</div>
        <p className="vs-help">Ссылка открывает содержание набора по известному адресу, а не назначает его конкретному аккаунту. Материал сможет открыть любой, у кого есть ссылка; не добавляйте личные данные учеников.</p>
        {saveError && <p role="alert" className="vs-alert vs-alert--error">{saveError}</p>}
      </section>}
    </form>

    {saved && <section className="vs-sheet vs-share" aria-labelledby="vp-share-title" ref={shareRef} tabIndex={-1}>
      <div className="vs-share-title"><span className="vs-success-icon"><Check size={24} aria-hidden="true"/></span><div><p className="vs-eyebrow">03 / Готовый набор</p><h2 id="vp-share-title">{topicTitle}</h2><p>Набор сохранён. Выберите способ работы и передайте ссылку нужному ученику; содержимое доступно каждому, у кого есть ссылка.</p></div></div>
      <div className="vs-share-grid">{shareLinks.map(({ label, detail, value, icon: Icon }) => <article className="vs-share-card" key={label}><h3><Icon size={20} aria-hidden="true"/> {label}</h3><p>{detail}</p><input readOnly aria-label={`Ссылка: ${label}`} value={value} onFocus={e => e.currentTarget.select()}/><div><button type="button" className="vp-secondary" onClick={() => copyToClipboard(value)}><Clipboard size={17}/> Копировать</button><a className="vp-plain" href={value} target="_blank" rel="noreferrer">Открыть <ArrowRight size={16}/></a></div></article>)}</div>
      {!saved.homework && <p className="vs-help">В этом наборе нет однозначных оцениваемых заданий для обычной домашней работы. Самостоятельная практика доступна.</p>}
      <div className="vs-share-actions">{onStartLive && <button type="button" className="vp-primary" onClick={() => onStartLive(saved.id)}><Play size={18}/> Начать урок 1:1</button>}<button type="button" className="vp-secondary" onClick={() => { setSaved(null); pendingSave.current = null; setSaveError(''); }}>Создать новый набор на основе списка <ArrowRight size={17}/></button></div>
    </section>}
  </section>;
};
