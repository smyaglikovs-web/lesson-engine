import {layoutWarnings} from '../../lessonLayout.js';
import React, { useState, useRef, useEffect } from 'react';
import { Zap, FileText, LayoutGrid, Code2, Upload, X, Sparkles, Download, CheckCircle2, ArrowRight, LoaderCircle, RotateCcw } from 'lucide-react';
import { VisualBuilderView } from './VisualBuilderView.jsx';
import { restoreEditorDraft, importEditorLesson } from './builder/lessonDraft.js';
import './builder/create-lesson-design.css';
import { compressAndUploadImage } from '../utils/youtube.js';
import { apiFetch } from '../utils/api.js';
import { useFeedback } from './ui/FeedbackProvider.jsx';

async function loadPdfJs() {
  if (typeof window === 'undefined') return;
  if (!window.pdfjsLib) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('Не удалось загрузить PDF ридер'));
      document.head.appendChild(script);
    });
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }
}

async function extractTextFromPdfFile(file) {
  if (typeof window === 'undefined') return '';
  await loadPdfJs();

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  let fullText = '';

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const textContent = await page.getTextContent();
    const pageText = textContent.items.map(item => item.str).join(' ');
    fullText += `\n--- PAGE ${i} ---\n` + pageText;
  }

  return fullText;
}

async function renderPdfPagesToImages(file, maxPages = 6) {
  if (typeof window === 'undefined') return [];
  await loadPdfJs();

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const pageImages = [];
  const pagesToProcess = Math.min(pdf.numPages, maxPages);

  for (let i = 1; i <= pagesToProcess; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1.25 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d');

    await page.render({ canvasContext: ctx, viewport }).promise;
    pageImages.push(canvas.toDataURL('image/jpeg', 0.8));
  }

  return pageImages;
}

const DEFAULT_LESSON = {
  title: 'New Interactive Lesson',
  level: 'B1',
  topic: 'General English',
  description: 'Interactive lesson created with Lesson Engine.',
  pages: [
    {
      id: 'p1',
      title: 'Part 1: Introduction',
      blocks: [
        { id: 'b1', type: 'heading', level: 1, text: 'Welcome to the Lesson' },
        { id: 'b2', type: 'text', text: 'Read the story and complete the tasks below.' }
      ]
    }
  ]
};

export const CreateLessonView = ({ draftOwner, initialLesson, onSaveLesson, onCancel }) => {
  const { toast, confirm } = useFeedback();
  const mounted = useRef(true);
  const operation = useRef(false);
  const authored = useRef(Boolean(initialLesson));
  const jsonDirty = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const draftKey = draftOwner && 'lesson-draft:' + draftOwner + ':' + (initialLesson?.id || (initialLesson ? 'import:' + initialLesson.title : 'new'));
  const backupKey = draftKey && draftKey + ':before-json';
  const [draft, setDraft] = useState(() => {
    try { return draftKey && localStorage.getItem(draftKey); } catch { return null; }
  });
  const [draftStatus, setDraftStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [jsonError, setJsonError] = useState('');
  const [previousGenerated, setPreviousGenerated] = useState(null);
  function storeDraft(text, kind = 'visual') {
    if (!draftKey || draft || !mounted.current) return;
    try {
      // Keep the last editable canvas if a JSON edit is unfinished when the
      // teacher closes or reloads the browser. Do not overwrite that fallback
      // with invalid text or silently discard it on a quota error.
      if (kind === 'json' && !localStorage.getItem(backupKey)) {
        localStorage.setItem(backupKey, JSON.stringify(latestLessonRef.current));
      }
      localStorage.setItem(draftKey, text);
      if (kind === 'visual') localStorage.removeItem(backupKey);
      setDraftStatus('Черновик сохранён на устройстве');
    } catch {
      setDraftStatus('Не удалось сохранить черновик. Сохраните урок вручную.');
    }
  }
  function discardDraft() {
    try {
      if (draftKey) { localStorage.removeItem(draftKey); localStorage.removeItem(backupKey); }
    } catch {}
    if (mounted.current) { setDraft(null); setDraftStatus(''); }
  }
  async function saveLesson(value) {
    if (operation.current) return;
    operation.current = true;
    setSaving(true);
    setErrorMsg('');
    try {
      if (await onSaveLesson(value)) discardDraft();
      else if (mounted.current) setErrorMsg('Урок не сохранён. Материал остаётся в редакторе — попробуйте снова.');
    } catch (e) {
      if (mounted.current) setErrorMsg(e.message || 'Ошибка сохранения. Материал остаётся в редакторе.');
    } finally { operation.current = false; if (mounted.current) setSaving(false); }
  }
  function parseEditor(text) { return importEditorLesson(text, initialLesson?.id); }
  const startingLesson = initialLesson || DEFAULT_LESSON;
  const [mode, setMode] = useState(initialLesson ? 'visual' : 'topic_ai');
  const [builderSeedLesson, setBuilderSeedLesson] = useState(startingLesson);
  const latestLessonRef = useRef(startingLesson);
  const [jsonText, setJsonText] = useState(JSON.stringify(startingLesson, null, 2));
  function applyVisual(value, persist = true) {
    latestLessonRef.current = value;
    setBuilderSeedLesson(value);
    const text = JSON.stringify(value, null, 2);
    setJsonText(text);
    jsonDirty.current = false;
    setJsonError('');
    if (persist) { authored.current = true; storeDraft(text); }
  }
  function restoreDraft() {
    setDraft(null);
    setDraftStatus('Локальный черновик восстановлен');
    authored.current = true;
    try {
      applyVisual(restoreEditorDraft(draft, initialLesson?.id), false);
      setMode('visual');
    } catch (e) {
      try {
        const backup = backupKey && localStorage.getItem(backupKey);
        if (backup) {
          const value = restoreEditorDraft(backup, initialLesson?.id);
          latestLessonRef.current = value;
          setBuilderSeedLesson(value);
        }
      } catch { /* The raw JSON is still recoverable. */ }
      setJsonText(draft);
      jsonDirty.current = true;
      setJsonError('Черновик открыт в JSON. ' + e.message);
      setMode('json');
    }
  }

  const [topicInput, setTopicInput] = useState('');
  const [topicLevel, setTopicLevel] = useState('B1');
  const [optionalSourceText, setOptionalSourceText] = useState('');
  const [topicFormat, setTopicFormat] = useState('live');

  const [docText, setDocText] = useState('');
  const [docImages, setDocImages] = useState([]);
  const [docTopic, setDocTopic] = useState('');
  const [docLevel, setDocLevel] = useState('C1');
  const [scanningDoc, setScanningDoc] = useState(false);
  const [readingFile, setReadingFile] = useState(false);
  const pdfInputRef = useRef(null);

  const [generating, setGenerating] = useState(false);
  const [banner, setBanner] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const busy = generating || scanningDoc || readingFile || saving;
  const busyText = saving ? 'Сохраняем урок…' : generating ? 'Создаём урок по теме…' : scanningDoc ? 'Распознаём материал…' : 'Читаем файл…';

  const handleModeSwitch = (nextMode) => {
    if (operation.current || mode === nextMode) return;
    if (mode === 'visual') setBuilderSeedLesson(latestLessonRef.current);
    if (mode === 'json' && jsonDirty.current) {
      try {
        applyVisual(restoreEditorDraft(jsonText, initialLesson?.id));
      } catch (e) {
        setJsonError(e.message);
        toast.error('Проверьте JSON, прежде чем менять режим.');
        return;
      }
    }
    if (nextMode === 'json') {
      setJsonText(JSON.stringify(latestLessonRef.current, null, 2));
      jsonDirty.current = false;
      setJsonError('');
    }
    setErrorMsg('');
    setMode(nextMode);
  };
  async function allowReplacement() {
    return !authored.current || await confirm({
      title: 'Заменить текущий черновик?',
      message: 'Новый результат заменит материал конструктора. Пока урок не сохранён, его опубликованная версия не изменится. Предыдущий черновик можно вернуть до выхода из редактора.',
      confirmText: 'Создать новый вариант'
    });
  }
  function acceptGenerated(data, message) {
    const value = parseEditor(data.jsonText);
    if (authored.current) setPreviousGenerated(latestLessonRef.current);
    applyVisual(value);
    setMode('visual');
    setBanner(message);
  }
  async function undoGeneration() {
    if (!previousGenerated || operation.current) return;
    if (!await confirm({ title: 'Вернуть предыдущий вариант?', message: 'Текущие изменения нового варианта будут заменены предыдущим черновиком.', confirmText: 'Вернуть' })) return;
    const value = previousGenerated;
    setPreviousGenerated(null);
    applyVisual(value);
    setMode('visual');
    setBanner('Предыдущий черновик восстановлен.');
  }
  function changeJson(text) {
    setJsonText(text);
    jsonDirty.current = true;
    authored.current = true;
    setJsonError('');
    storeDraft(text, 'json');
  }
  async function readJsonFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || operation.current) return;
    operation.current = true;
    try {
      if (authored.current && !await confirm({ title: 'Загрузить JSON вместо текущего материала?', message: 'Сначала проверим файл. Если в нём ошибки, текущий черновик останется без изменений.', confirmText: 'Загрузить JSON' })) return;
      if (!mounted.current) return;
      setReadingFile(true);
      const text = await file.text();
      if (!mounted.current) return;
      parseEditor(text); // Never replace a draft with an invalid imported file.
      if (authored.current) setPreviousGenerated(latestLessonRef.current);
      changeJson(text);
      setBanner('JSON загружен. Проверьте и откройте в конструкторе.');
    } catch (e) { if (mounted.current) setJsonError('Файл не импортирован. ' + (e.message || 'Не удалось прочитать файл.')); }
    finally { operation.current = false; if (mounted.current) setReadingFile(false); }
  }
  function exportJson() {
    const url = URL.createObjectURL(new Blob([jsonText], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = 'lesson-draft.json'; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function restoreValidJson() {
    if (!await confirm({ title: 'Вернуть последнюю версию конструктора?', message: 'Текущий текст JSON будет заменён. Можно сначала скачать черновик.', confirmText: 'Вернуть версию' })) return;
    applyVisual(latestLessonRef.current);
  }

  const handleGenerateFromTopic = async () => {
    if (!topicInput.trim()) {
      setErrorMsg('Пожалуйста, введите тему урока (например: Job Interview или Ordering Food).');
      return;
    }

    if (operation.current) return;
    operation.current = true;
    if (!await allowReplacement()) { operation.current = false; return; }
    if (!mounted.current) { operation.current = false; return; }
    setGenerating(true);
    setBanner('');
    setErrorMsg('');

    try {
      const data = await apiFetch('/api/ai/generate', {
        method: 'POST',
        timeoutMs: 45000,
        body: JSON.stringify({
          topic: topicInput.trim(),
          level: topicLevel,
          text: optionalSourceText.trim(),
          format: topicFormat
        })
      });

      if (!mounted.current) return;
      if (data?.success && data.jsonText) acceptGenerated(data, `Черновик «${topicInput.trim()}» готов. Проверьте задания перед сохранением.`);
      else setErrorMsg(data?.error || 'Ошибка генерации. Попробуйте ещё раз.');
    } catch (e) {
      if (mounted.current) setErrorMsg(e.message || 'Ошибка соединения с AI сервисом.');
    } finally {
      operation.current = false;
      if (mounted.current) setGenerating(false);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || operation.current) return;
    operation.current = true;
    setReadingFile(true);
    setBanner('');
    setErrorMsg('');

    const name = file.name.toLowerCase();
    try {
      if (file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/.test(name)) {
        const compressed = await compressAndUploadImage(file, 1024, 0.75);
        if (!mounted.current) return;
        setDocImages(prev => [...prev, compressed]);
        setBanner(`Фото ${file.name} прикреплено для распознавания.`);
      } else if (name.endsWith('.pdf') || file.type === 'application/pdf') {
        const extracted = await extractTextFromPdfFile(file);
        if (!mounted.current) return;
        const cleanChars = extracted.replace(/--- PAGE \d+ ---/g, '').trim();
        if (cleanChars.length > 80) {
          setDocText(extracted);
          setDocImages([]);
          setBanner(`Текст из ${file.name} извлечён. Проверьте его перед генерацией.`);
        } else {
          const photos = await renderPdfPagesToImages(file, 6);
          if (!mounted.current) return;
          setDocImages(photos);
          setDocText(`[Сканированный PDF: ${file.name} — ${photos.length} стр.]`);
          setBanner(`Первые ${photos.length} страниц подготовлены как изображения (до 6 страниц за раз).`);
        }
      } else if (/\.(txt|json)$/.test(name) || file.type.startsWith('text/')) {
        const text = await file.text();
        if (!mounted.current) return;
        setDocText(text);
        setDocImages([]);
        setBanner(`Текст ${file.name} загружен.`);
      } else {
        throw new Error('Поддерживаются PDF, PNG, JPG, WEBP, TXT и JSON. Для DOCX вставьте текст или экспортируйте в PDF.');
      }
      if (!docTopic) setDocTopic(file.name.replace(/\.[^/.]+$/, '').replace(/_/g, ' '));
    } catch (err) {
      if (mounted.current) setErrorMsg('Не удалось прочитать файл: ' + err.message);
    } finally {
      operation.current = false;
      if (mounted.current) setReadingFile(false);
    }
  };

  const handleRemoveImage = (idx) => {
    setDocImages(prev => prev.filter((_, i) => i !== idx));
    if (docImages.length === 1 && docText.startsWith('[Сканированный PDF:')) setDocText('');
  };

  const handleScanDocument = async () => {
    if (!docText.trim() && docImages.length === 0) {
      setErrorMsg('Вставьте текст из учебника или загрузите PDF / фото страниц.');
      return;
    }

    if (operation.current) return;
    operation.current = true;
    if (!await allowReplacement()) { operation.current = false; return; }
    if (!mounted.current) { operation.current = false; return; }
    setScanningDoc(true);
    setBanner('');
    setErrorMsg('');

    try {
      const data = await apiFetch('/api/ai/scan-doc', {
        method: 'POST',
        timeoutMs: 45000,
        body: JSON.stringify({
          text: docText.trim(),
          images: docImages,
          topic: docTopic.trim() || 'Scanned Practice Lesson',
          level: docLevel
        })
      });

      if (!mounted.current) return;
      if (data?.success && data.jsonText) acceptGenerated(data, 'Материал преобразован в черновик урока. Проверьте распознавание и ответы.');
      else setErrorMsg(data?.error || 'Ошибка распознавания документа.');
    } catch (e) {
      if (mounted.current) setErrorMsg(e.message || 'Ошибка соединения при распознавании.');
    } finally {
      operation.current = false;
      if (mounted.current) setScanningDoc(false);
    }
  };

  const tabs = [
    { id: 'topic_ai', label: 'Быстрая AI тема', icon: Zap, note: 'Тема и уровень', tone: 'violet' },
    { id: 'scan_pdf', label: 'PDF / Учебник', icon: FileText, note: 'Ваш материал', tone: 'peach' },
    { id: 'visual', label: 'Lego Конструктор', icon: LayoutGrid, note: 'Соберите из блоков', tone: 'lime' },
    { id: 'json', label: 'JSON', icon: Code2, note: 'Импорт и экспорт', tone: 'coral' }
  ];

  return (
    <div className="lesson-creation max-w-6xl mx-auto w-full min-w-0">
      <div className="creation-mode-heading">
        <div><span className="creation-kicker">Paper Studio / Уроки</span><h2>{initialLesson ? 'Редактирование урока' : 'Создание урока'}</h2></div>
        <span className="creation-mode-note">Выберите способ работы</span>
      </div>
      {draft && <div className="creation-notice creation-draft" role="status">
        <div><strong>Есть локальный черновик</strong><p>Восстановите его, чтобы продолжить, или начните заново.</p></div>
        <button type="button" className="creation-primary" onClick={restoreDraft}>Восстановить</button>
        <button type="button" className="creation-secondary" onClick={async () => {
          if (await confirm({ title: 'Удалить локальный черновик?', message: 'Восстановить несохранённые изменения после удаления не получится.', confirmText: 'Удалить', danger: true })) discardDraft();
        }}>Удалить черновик</button>
      </div>}
      {(draftStatus || busy) && <div role="status" aria-live="polite" className="creation-status">
        {busy ? <><LoaderCircle size={16} className="animate-spin" aria-hidden="true"/>{busyText}</> : <><CheckCircle2 size={16} aria-hidden="true"/>{draftStatus}</>}
      </div>}
      <fieldset disabled={!!draft || busy} aria-busy={busy} className="min-w-0 space-y-4">
        <div className="creation-modes" role="group" aria-label="Способ создания урока">
          {tabs.map(tab => {
            const Icon = tab.icon;
            const active = mode === tab.id;
            return <button key={tab.id} type="button" data-tone={tab.tone} aria-label={tab.label} aria-pressed={active}
              onClick={() => handleModeSwitch(tab.id)} className="creation-mode">
              <span className="creation-mode-icon"><Icon size={20} aria-hidden="true"/></span>
              <span><strong>{tab.label}</strong><small>{tab.note}</small></span>
              {active && <CheckCircle2 className="creation-mode-check" size={17} aria-hidden="true"/>}
            </button>;
          })}
        </div>

      {builderSeedLesson?.pages && layoutWarnings(builderSeedLesson).length>0 && (
        <p role="status" className="p-3 text-sm text-amber-900 bg-amber-50 rounded-xl">
          Не удалось определить границы таблицы. Сохранён исходный текст. Проверьте страницу и блок · {layoutWarnings(builderSeedLesson).join(', ')}
        </p>
      )}
      {banner && (
        <div className="creation-notice creation-success" role="status">
          <CheckCircle2 size={19} aria-hidden="true"/><span>{banner}</span>
          <button type="button" onClick={() => setBanner('')} aria-label="Закрыть сообщение" className="creation-notice-close"><X size={18}/></button>
        </div>
      )}

      {errorMsg && (
        <div className="creation-notice creation-error" role="alert">
          <span>{errorMsg}</span><button type="button" onClick={() => setErrorMsg('')} aria-label="Закрыть ошибку" className="creation-notice-close"><X size={18}/></button>
        </div>
      )}

      {previousGenerated && <button type="button" className="creation-secondary" onClick={undoGeneration}><RotateCcw size={15}/> Вернуть предыдущий урок</button>}

      {mode === 'topic_ai' && (
        <div className="creation-sheet max-w-3xl mx-auto space-y-6" data-tone="violet">
          <div className="creation-sheet-heading pb-4">
            <div className="flex items-center gap-2.5 mb-1">
              <div className="creation-sheet-icon">
                <Sparkles className="w-5 h-5" />
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                Генерация урока по теме
              </h2>
            </div>
            <p className="text-slate-500 text-xs leading-relaxed">
              AI подготовит черновик с текстом, словарём, грамматикой и заданиями. Затем его можно отредактировать в конструкторе.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="creation-topic" className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                Тема урока (Topic) *
              </label>
              <input id="creation-topic"
                type="text"
                value={topicInput}
                onChange={e => setTopicInput(e.target.value)}
                placeholder="например: Twenty One Pilots, Job Interview, Travel in Rome..."
                className="w-full px-4 py-3 bg-slate-50 border border-slate-300 focus:bg-white focus:border-indigo-600 rounded-2xl text-sm font-bold text-slate-900 outline-none transition"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="creation-topic-level" className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                  Уровень CEFR
                </label>
                <select id="creation-topic-level"
                  value={topicLevel}
                  onChange={e => setTopicLevel(e.target.value)}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-300 focus:bg-white focus:border-indigo-600 rounded-2xl text-xs font-bold text-slate-900 outline-none cursor-pointer"
                >
                  <option>A1</option><option>A2</option><option>B1</option><option>B2</option><option>C1</option><option>C2</option>
                </select>
              </div>

              <div>
                <label htmlFor="creation-format" className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                  Формат
                </label>
                <select id="creation-format"
                  value={topicFormat}
                  onChange={e => setTopicFormat(e.target.value)}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-300 focus:bg-white focus:border-indigo-600 rounded-2xl text-xs font-bold text-slate-900 outline-none cursor-pointer"
                >
                  <option value="live">Урок с учителем (Live)</option>
                  <option value="homework">Домашнее задание (ДЗ)</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="creation-source" className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                Дополнительный текст или статья (Необязательно)
              </label>
              <textarea id="creation-source"
                rows="4"
                value={optionalSourceText}
                onChange={e => setOptionalSourceText(e.target.value)}
                placeholder="Если у вас уже есть конкретный текст или транскрипт, вставьте его сюда..."
                className="w-full p-4 bg-slate-50 border border-slate-300 focus:bg-white focus:border-indigo-600 rounded-2xl text-xs font-sans text-slate-800 outline-none leading-relaxed"
              />
            </div>
          </div>

          <div className="creation-actions">
            <button
              type="button"
              onClick={onCancel}
              className="creation-secondary"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={generating || !topicInput.trim()}
              onClick={handleGenerateFromTopic}
              className="creation-primary"
            >
              <Sparkles className="w-4 h-4" />
              <span>{generating ? 'AI создаёт урок...' : 'Сгенерировать урок'}</span>
            </button>
          </div>
        </div>
      )}

      {mode === 'scan_pdf' && (
        <div className="creation-sheet max-w-3xl mx-auto space-y-6" data-tone="peach">
          <div className="creation-sheet-heading pb-4">
            <div className="flex items-center gap-2.5 mb-1">
              <div className="creation-sheet-icon">
                <FileText className="w-5 h-5" />
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                PDF / Фото Учебника в Урок
              </h2>
            </div>
            <p className="text-slate-500 text-xs leading-relaxed">
              Загрузите текстовый PDF, фото страниц или вставьте текст. Распознавание сканов зависит от доступной Vision модели; проверяйте распознанные задания и ключи.
            </p>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="creation-doc-topic" className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                  Название учебника / Теста
                </label>
                <input id="creation-doc-topic"
                  type="text"
                  value={docTopic}
                  onChange={e => setDocTopic(e.target.value)}
                  placeholder="например: Test 35: Advanced Vocabulary"
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-300 focus:bg-white rounded-2xl text-xs font-bold text-slate-900 outline-none"
                />
              </div>

              <div>
                <label htmlFor="creation-doc-level" className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                  Уровень
                </label>
                <select id="creation-doc-level"
                  value={docLevel}
                  onChange={e => setDocLevel(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-300 focus:bg-white rounded-2xl text-xs font-bold text-slate-900 outline-none cursor-pointer"
                >
                  <option>A1</option><option>A2</option><option>B1</option><option>B2</option><option>C1</option><option>C2</option>
                </select>
              </div>
            </div>

            {docImages.length > 0 && (
              <div className="p-3 bg-indigo-50/70 border border-indigo-100 rounded-2xl space-y-2">
                <span className="text-[10px] font-extrabold text-indigo-900 uppercase tracking-wider block">
                  Прикреплённые фото страниц Vision AI ({docImages.length}):
                </span>
                <div className="flex flex-wrap gap-2">
                  {docImages.map((imgB64, imgIdx) => (
                    <div key={imgIdx} className="relative group w-16 h-20 rounded-xl overflow-hidden border border-indigo-200 shadow-2xs">
                      <img src={imgB64} alt={`Скан страницы ${imgIdx+1}`} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => handleRemoveImage(imgIdx)} aria-label={`Удалить скан ${imgIdx+1}`}
                        className="absolute top-0.5 right-0.5 bg-rose-600 text-white w-4 h-4 rounded-full text-[9px] font-bold flex items-center justify-center cursor-pointer shadow"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex justify-between items-center flex-wrap gap-2">
                <label htmlFor="creation-doc-text" className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider">
                  Содержимое учебника / Текст теста *
                </label>
                <label className="creation-upload">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{readingFile ? 'Читаем файл…' : 'Загрузить PDF / фото / текст'}</span>
                  <input
                    type="file"
                    ref={pdfInputRef}
                    onChange={handleFileUpload}
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.json" aria-label="Загрузить PDF, изображение или текстовый файл"
                    disabled={readingFile}
                    className="sr-only"
                  />
                </label>
              </div>

              <p className="creation-help">Сканированный PDF: до 6 страниц за загрузку. Для DOCX вставьте текст или сохраните документ как PDF.</p>
              <textarea id="creation-doc-text"
                rows="10"
                value={docText}
                onChange={e => setDocText(e.target.value)}
                placeholder="Загрузите PDF / фото страниц или вставьте скопированный текст из учебника..."
                className="w-full p-4 bg-slate-50 border border-slate-300 focus:bg-white focus:border-indigo-600 rounded-2xl text-xs font-mono text-slate-900 outline-none leading-relaxed"
              />
            </div>
          </div>

          <div className="creation-actions">
            <button
              type="button"
              onClick={onCancel}
              className="creation-secondary"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={scanningDoc || readingFile || (!docText.trim() && docImages.length === 0)}
              onClick={handleScanDocument}
              className="creation-primary"
            >
              <Sparkles className="w-4 h-4" />
              <span>{scanningDoc ? 'AI решает и создаёт урок...' : 'Сканировать и создать урок'}</span>
            </button>
          </div>
        </div>
      )}

      {mode === 'visual' && (
        <VisualBuilderView
          initialLesson={builderSeedLesson}
          onSaveLesson={saveLesson}
          onChangeLesson={l => {
            if (l !== latestLessonRef.current) {
              authored.current = true;
              storeDraft(JSON.stringify(l));
            }
            latestLessonRef.current = l;
          }}
          onCancel={onCancel}
        />
      )}

      {mode === 'json' && (
        <div className="creation-sheet space-y-4" data-tone="coral">
          <div className="creation-sheet-heading">
            <div className="flex items-center gap-2.5"><span className="creation-sheet-icon"><Code2 size={20}/></span><h2 className="text-xl font-extrabold">JSON · редактор урока</h2></div>
            <p className="creation-help">Загрузите JSON, внесите изменения или скачайте локальный черновик. Урок проверяется перед импортом и сохранением.</p>
          </div>
          <div className="creation-actions creation-json-actions">
            <label className="creation-upload"><Upload size={16}/> Загрузить JSON<input type="file" accept=".json,application/json" aria-label="Загрузить JSON" className="sr-only" onChange={readJsonFile}/></label>
            <button type="button" className="creation-secondary" onClick={exportJson}><Download size={16}/> Скачать черновик</button>
            <button type="button" className="creation-secondary" onClick={() => handleModeSwitch('visual')}><LayoutGrid size={16}/> Открыть в конструкторе <ArrowRight size={14}/></button>
            <button type="button" className="creation-primary" onClick={() => {
              try { setJsonError(''); saveLesson(parseEditor(jsonText)); }
              catch (e) { setJsonError(e.message); }
            }}>Сохранить урок</button>
          </div>
          {jsonError && <div className="creation-notice creation-error" role="alert"><span>{jsonError}</span>
            <button className="creation-secondary" type="button" onClick={restoreValidJson}><RotateCcw size={15}/> Вернуть версию конструктора</button>
          </div>}
          <textarea rows="22" aria-label="JSON урока" spellCheck={false} value={jsonText}
            onChange={e => changeJson(e.target.value)}
            className="creation-json-editor w-full p-4 font-mono rounded-lg outline-none leading-relaxed" />
          <div className="creation-actions"><button type="button" className="creation-secondary" onClick={onCancel}>Отмена</button></div>
        </div>
      )}
      </fieldset>
    </div>
  );
};
