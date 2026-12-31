import React, { useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Check, Clipboard, FileUp, Layers, Link, Play, Sparkles } from 'lucide-react';
import { inspectWordListText, describeVocabStages, generateVocabLesson, MAX_VOCAB_WORDS } from '../utils/vocabParser.js';
import { prepareLesson } from '../../lessonInput.js';
import { apiFetch } from '../utils/api.js';
import { useFeedback } from './ui/FeedbackProvider.jsx';
import './vocabulary-paper.css';

const sample = 'train\tпоезд\tTake the train to London.\nticket\tбилет\tShow me your ticket.\njourney\tпоездка\tHave a good journey!';
const maxFileSize = 1024 * 1024;

export const VocabTrainerView = ({ onCancel }) => {
  const { toast } = useFeedback();
  const [inputText, setInputText] = useState('');
  const [topicTitle, setTopicTitle] = useState('Vocabulary Trainer');
  const [level, setLevel] = useState('B2');
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedId, setSavedId] = useState('');
  const [fileError, setFileError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [showAll, setShowAll] = useState(false);
  const fileInput = useRef(null);
  const { words, invalidCount, duplicateCount } = useMemo(() => inspectWordListText(inputText), [inputText]);
  const count = words.length;
  const overLimit = count > MAX_VOCAB_WORDS;
  const stages = useMemo(() => overLimit ? [] : describeVocabStages(words), [words, overLimit]);
  const locked = Boolean(savedId) || saving || reading;
  const generatedLink = savedId ? `${window.location.origin}/?trainer=${encodeURIComponent(savedId)}` : '';
  const homeworkLink = savedId ? `${window.location.origin}/?homework=${encodeURIComponent(savedId)}` : '';

  const handleTextChange = value => {
    setInputText(value);
    setSaveError('');
    setFileError('');
    setShowAll(false);
  };

  const handleFileUpload = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > maxFileSize) { setFileError('Файл больше 1 МБ. Разделите список на несколько частей.'); return; }
    setReading(true);
    setFileError('');
    try { handleTextChange(await file.text()); }
    catch { setFileError('Не удалось прочитать файл. Попробуйте TXT или вставьте текст вручную.'); }
    finally { setReading(false); }
  };

  const handleCreateAndSave = async e => {
    e.preventDefault();
    if (locked || !count || overLimit || !topicTitle.trim()) return;
    setSaving(true);
    setSaveError('');
    try {
      const lesson = generateVocabLesson(topicTitle.trim(), level, words);
      const validated = prepareLesson(lesson);
      const data = await apiFetch('/api/lessons', { method: 'POST', body: JSON.stringify({ ...validated, id: lesson.id }) });
      if (!data?.success || !data?.id) throw Error('Сервер не подтвердил сохранение тренажёра.');
      setSavedId(data.id);
      toast.success('Тренажёр сохранён');
    } catch (error) { setSaveError(error.message || 'Ошибка сохранения. Черновик остался в редакторе.'); }
    finally { setSaving(false); }
  };

  const copyToClipboard = async value => {
    try { await navigator.clipboard.writeText(value); toast.success('Ссылка скопирована'); }
    catch { toast.info('Не удалось скопировать автоматически. Выдели ссылку в поле и скопируй вручную.'); }
  };

  return (
    <section className="vp-root vp-trainer" aria-labelledby="trainer-title">
      <header className="vp-trainer-hero">
        <div>
          <button type="button" className="vp-back" disabled={saving} onClick={onCancel}><ArrowLeft size={17}/> В библиотеку</button>
          <span className="vp-tape">МАСТЕРСКАЯ СЛОВ</span>
          <h1 id="trainer-title">Vocab Trainer<span aria-hidden="true">.</span></h1>
          <p>Один список слов превращается в карточки и задания. Проверьте материал, сохраните и дайте ученику ссылку.</p>
        </div>
        <div className="vp-trainer-art" aria-hidden="true"><BookOpen size={58} strokeWidth={1.8}/><span>NEW<br/>WORDS</span><Sparkles size={30}/></div>
      </header>

      <form className="vp-trainer-grid" onSubmit={handleCreateAndSave}>
        <fieldset className="vp-import-panel" disabled={locked}>
          <div className="vp-panel-heading"><span className="vp-number">01</span><h2>Подготовьте список</h2></div>
          <div className="vp-form-grid">
            <label htmlFor="vocab-title">Название темы<input id="vocab-title" value={topicTitle} onChange={e => setTopicTitle(e.target.value)} required placeholder="Например, Travel vocabulary"/></label>
            <label htmlFor="vocab-level">Уровень<select id="vocab-level" value={level} onChange={e => setLevel(e.target.value)}>{['A1','A2','B1','B2','C1','C2'].map(value => <option key={value}>{value}</option>)}</select></label>
          </div>
          <label htmlFor="vocab-input">Список слов</label>
          <p className="vp-help">На каждой строке: слово, перевод, необязательный пример. Разделитель — табуляция, точка с запятой, запятая, вертикальная черта или тире с пробелами. В CSV фразы с запятыми заключайте в кавычки.</p>
          <textarea id="vocab-input" rows={10} value={inputText} onChange={e => handleTextChange(e.target.value)} placeholder={sample}/>
          <div className="vp-import-actions">
            <button type="button" className="vp-secondary" onClick={() => fileInput.current?.click()}><FileUp size={18}/>{reading ? 'Читаем…' : 'Загрузить TXT / TSV / CSV'}</button>
            <input ref={fileInput} type="file" accept=".txt,.tsv,.csv,text/plain,text/csv,text/tab-separated-values" className="sr-only" aria-label="Загрузить список слов из файла" onChange={handleFileUpload} tabIndex={-1}/>
            {!inputText.trim() && <button type="button" className="vp-secondary" onClick={() => { handleTextChange(sample); if (topicTitle === 'Vocabulary Trainer' || !topicTitle.trim()) setTopicTitle('Travel vocabulary'); }}>Вставить пример</button>}
            {inputText.trim() && <button type="button" className="vp-plain" onClick={() => handleTextChange('')}>Очистить список</button>}
          </div>
          {fileError && <p role="alert" className="vp-error">{fileError}</p>}
        </fieldset>

        <section className="vp-preview-panel" aria-labelledby="vp-preview-title">
          <div className="vp-panel-heading"><span className="vp-number">02</span><h2 id="vp-preview-title">Что получится</h2></div>
          <div className="vp-preview-count"><strong>{count}</strong><span>слов<br/>распознано</span><Layers size={31}/></div>
          {(invalidCount > 0 || duplicateCount > 0) && <p role="status" className="vp-warning">{invalidCount > 0 ? `Строк не распознано: ${invalidCount}. Проверьте разделители и переводы. ` : ''}{duplicateCount > 0 ? `Повторяющихся пар пропущено: ${duplicateCount}.` : ''}</p>}
          {overLimit && <p role="alert" className="vp-error">В одном тренажёре до {MAX_VOCAB_WORDS} слов. Разделите список: это ускорит загрузку и прохождение.</p>}
          {count > 0 && !overLimit ? <>
            <h3>Этапы тренировки</h3>
            <ol className="vp-stage-list">{stages.map((stage, index) => <li key={stage.name}><span>{index + 1}</span><strong>{stage.name}</strong><small>{stage.count}</small></li>)}</ol>
            {saveError && <p role="alert" className="vp-error">{saveError}</p>}
            {!savedId && <button className="vp-primary vp-create" type="submit" disabled={locked || !count || overLimit || !topicTitle.trim()}>{saving ? 'Сохраняем…' : `Создать Vocab Trainer (${count})`} <ArrowRight size={19}/></button>}
            <h3>Проверьте слова</h3>
            <ul className="vp-preview-list">{(showAll ? words : words.slice(0, 7)).map((w, index) => <li key={index}><div><strong>{w.word}</strong><span>{w.translation}</span></div>{w.example && <small>{w.example}</small>}</li>)}</ul>
            {count > 7 && <button type="button" className="vp-plain" onClick={() => setShowAll(value => !value)}>{showAll ? 'Свернуть список' : `Показать все ${count}`}</button>}
          </> : !count && <div className="vp-preview-empty"><BookOpen size={29}/><p>Добавьте хотя бы одно слово с переводом. Здесь появятся этапы и предварительный просмотр.</p></div>}
          {(!count || overLimit) && !savedId && <button className="vp-primary vp-create" type="submit" disabled>Создать Vocab Trainer ({count}) <ArrowRight size={19}/></button>}
        </section>
      </form>

      {savedId && <section className="vp-share-panel" aria-labelledby="vp-share-title">
        <div className="vp-panel-heading"><span className="vp-number"><Check size={20}/></span><h2 id="vp-share-title">Тренажёр сохранён</h2></div>
        <p>Две ссылки для разных сценариев. Тренировка личная: ответы не отправляются. Домашняя работа отправляет результат преподавателю после сдачи.</p>
        <div className="vp-share-grid">{[
          { label: 'Самостоятельная практика', value: generatedLink, icon: Play },
          { label: 'Домашняя работа', value: homeworkLink, icon: Link }
        ].map(({ label, value, icon: Icon }) => <article key={label} className="vp-share-link">
          <h3><Icon size={18}/>{label}</h3>
          <input readOnly aria-label={`Ссылка: ${label}`} value={value} onFocus={e => e.currentTarget.select()}/>
          <div><button type="button" className="vp-secondary" onClick={() => copyToClipboard(value)}><Clipboard size={17}/> Копировать</button><a className="vp-secondary" href={value} target="_blank" rel="noreferrer">Открыть <ArrowRight size={16}/></a></div>
        </article>)}</div>
        <button type="button" className="vp-primary" onClick={() => { setSavedId(''); setSaveError(''); }}>Создать ещё один на основе списка <ArrowRight size={18}/></button>
      </section>}
    </section>
  );
};
