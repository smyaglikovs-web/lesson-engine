import {layoutWarnings} from '../../lessonLayout.js';
import { prepareLesson } from '../../lessonInput.js';
import React, { useState, useRef } from 'react';
import { Zap, FileText, LayoutGrid, Code2, Upload, X, Sparkles } from 'lucide-react';
import { VisualBuilderView } from './VisualBuilderView.jsx';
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
  const { toast } = useFeedback();

  const draftKey = draftOwner && 'lesson-draft:' + draftOwner + ':' + (initialLesson?.id || (initialLesson ? 'import:' + initialLesson.title : 'new'));
  const [draft, setDraft] = useState(() => {
    try { return draftKey && localStorage.getItem(draftKey); } catch { return null; }
  });
  const [draftStatus, setDraftStatus] = useState('');
  function storeDraft(text) {
    if (!draftKey || draft) return;
    try {
      localStorage.setItem(draftKey, text);
      setDraftStatus('Черновик сохранён на устройстве');
    } catch {
      setDraftStatus('Не удалось сохранить черновик. Сохраните урок вручную.');
    }
  }
  function discardDraft() {
    try { if (draftKey) localStorage.removeItem(draftKey); } catch {}
    setDraft(null);
  }
  async function saveLesson(value) {
    if (await onSaveLesson(value)) discardDraft();
  }
  function parseEditor(text) {
    const lesson = prepareLesson(JSON.parse(text));
    return {...lesson,id:initialLesson?.id};
  }
  const startingLesson = initialLesson || DEFAULT_LESSON;
  const [mode, setMode] = useState(initialLesson ? 'visual' : 'topic_ai');
  const [builderSeedLesson, setBuilderSeedLesson] = useState(startingLesson);
  const latestLessonRef = useRef(startingLesson);
  const [jsonText, setJsonText] = useState(JSON.stringify(startingLesson, null, 2));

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

  const handleModeSwitch = (nextMode) => {
    if (mode === 'visual') setBuilderSeedLesson(latestLessonRef.current);
    if (mode === 'visual' && nextMode === 'json') {
      setJsonText(JSON.stringify(latestLessonRef.current, null, 2));
    } else if (mode === 'json' && nextMode === 'visual') {
      try {
        const parsed = parseEditor(jsonText);
        latestLessonRef.current = parsed;
        setBuilderSeedLesson(parsed);
      } catch (e) {
        toast.error(e.message);
        return;
      }
    }
    setMode(nextMode);
  };

  const handleGenerateFromTopic = async () => {
    if (!topicInput.trim()) {
      setErrorMsg('Пожалуйста, введите тему урока (например: Job Interview или Ordering Food).');
      return;
    }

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

      if (data.success && data.jsonText) {
        const parsed = prepareLesson(JSON.parse(data.jsonText));
        latestLessonRef.current = parsed;
        setBuilderSeedLesson(parsed);
        setJsonText(data.jsonText);
        storeDraft(data.jsonText);
        setMode('visual');
        setBanner(`Урок на тему «${topicInput.trim()}» успешно сгенерирован AI!`);
      } else {
        setErrorMsg(data.error || 'Ошибка генерации. Попробуйте ещё раз.');
      }
    } catch (e) {
      setErrorMsg(e.message || 'Ошибка соединения с AI сервисом.');
    } finally {
      setGenerating(false);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!docTopic) {
      setDocTopic(file.name.replace(/\.[^/.]+$/, '').replace(/_/g, ' '));
    }

    const fileNameLower = file.name.toLowerCase();

    if (file.type.startsWith('image/') || fileNameLower.endsWith('.png') || fileNameLower.endsWith('.jpg') || fileNameLower.endsWith('.jpeg')) {
      setReadingFile(true);
      setBanner('Обработка фото страницы...');
      try {
        const compressedBase64 = await compressAndUploadImage(file, 1024, 0.75);
        setDocImages(prev => [...prev, compressedBase64]);
        setBanner(`Фото страницы ${file.name} прикреплено для Vision AI!`);
      } catch (err) {
        setErrorMsg('Ошибка обработки фото: ' + err.message);
      } finally {
        setReadingFile(false);
      }
      return;
    }

    if (fileNameLower.endsWith('.pdf') || file.type === 'application/pdf') {
      setReadingFile(true);
      setBanner('Анализ структуры PDF...');
      try {
        const extractedText = await extractTextFromPdfFile(file);
        const cleanChars = extractedText.replace(/--- PAGE \d+ ---/g, '').trim();

        if (cleanChars.length > 80) {
          setDocText(extractedText);
          setBanner(`Извлечён текстовый слой из файла ${file.name}!`);
        } else {
          setBanner('Сканированный PDF без текста. Рендеринг страниц для Vision AI...');
          const pagePhotos = await renderPdfPagesToImages(file, 6);
          setDocImages(pagePhotos);
          setDocText(`[Сканированный PDF: ${file.name} — ${pagePhotos.length} стр.]\nVision AI распознает задания с фотографий страниц.`);
          setBanner(`${pagePhotos.length} стр. PDF преобразованы для Vision AI!`);
        }
      } catch (err) {
        setErrorMsg('Ошибка чтения PDF: ' + err.message);
      } finally {
        setReadingFile(false);
      }
      return;
    }

    setReadingFile(true);
    const reader = new FileReader();
    reader.onload = (event) => {
      setDocText(event.target.result);
      setBanner(`Файл ${file.name} успешно загружен!`);
      setReadingFile(false);
    };
    reader.onerror = () => {
      setErrorMsg('Ошибка чтения файла');
      setReadingFile(false);
    };
    reader.readAsText(file);
  };

  const handleRemoveImage = (idx) => {
    setDocImages(prev => prev.filter((_, i) => i !== idx));
  };

  const handleScanDocument = async () => {
    if (!docText.trim() && docImages.length === 0) {
      setErrorMsg('Вставьте текст из учебника или загрузите PDF / фото страниц.');
      return;
    }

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

      if (data.success && data.jsonText) {
        const parsed = prepareLesson(JSON.parse(data.jsonText));
        latestLessonRef.current = parsed;
        setBuilderSeedLesson(parsed);
        setJsonText(data.jsonText);
        storeDraft(data.jsonText);
        setMode('visual');
        setBanner('Учебник успешно преобразован в интерактивный урок!');
      } else {
        setErrorMsg(data.error || 'Ошибка сканирования документа.');
      }
    } catch (e) {
      setErrorMsg(e.message || 'Ошибка соединения при сканировании.');
    } finally {
      setScanningDoc(false);
    }
  };

  const tabs = [
    { id: 'topic_ai', label: 'Быстрая AI тема', icon: Zap },
    { id: 'scan_pdf', label: 'PDF / Учебник', icon: FileText },
    { id: 'visual', label: 'Lego Конструктор', icon: LayoutGrid },
    { id: 'json', label: 'JSON', icon: Code2 }
  ];

  return (
    <div className="space-y-6 max-w-6xl mx-auto w-full min-w-0">
      {draft && <div className="flex flex-wrap gap-4 rounded-xl bg-amber-50 p-4 text-sm">
        На этом устройстве есть черновик.
        <button type="button" className="font-bold text-indigo-700" onClick={() => {
          setJsonText(draft);
          setDraft(null);
          try {
            const value = parseEditor(draft);
            latestLessonRef.current = value;
            setBuilderSeedLesson(value);
            setMode('visual');
          } catch { setMode('json'); }
        }}>Восстановить</button>
        <button type="button" onClick={discardDraft}>Удалить черновик</button>
      </div>}
      {draftStatus && <p role="status" className="text-center text-xs text-slate-600">{draftStatus}</p>}
      <fieldset disabled={!!draft} className="min-w-0 space-y-6">
      {/* MODE TABS */}
      <div className="bg-white p-1.5 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap gap-1.5 max-w-2xl mx-auto">
        {tabs.map(tab => {
          const Icon = tab.icon;
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleModeSwitch(tab.id)}
              className={`flex-1 min-w-28 py-2.5 px-3 rounded-xl font-bold text-xs transition cursor-pointer flex items-center justify-center gap-1.5 ${
                active ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {builderSeedLesson?.pages && layoutWarnings(builderSeedLesson).length>0 && (
        <p role="status" className="p-3 text-sm text-amber-900 bg-amber-50 rounded-xl">
          Не удалось определить границы таблицы. Сохранён исходный текст. Проверьте страницу и блок · {layoutWarnings(builderSeedLesson).join(', ')}
        </p>
      )}
      {banner && (
        <div className="p-4 bg-emerald-600 text-white font-bold text-xs rounded-2xl flex justify-between items-center shadow-md animate-fade-in">
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner('')} className="text-white cursor-pointer p-1">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-4 bg-rose-600 text-white font-bold text-xs rounded-2xl flex justify-between items-center shadow-md animate-fade-in">
          <span>⚠️ {errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg('')} className="text-white cursor-pointer p-1">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {mode === 'topic_ai' && (
        <div className="bg-white p-6 sm:p-10 rounded-3xl border border-slate-200/90 shadow-soft max-w-2xl mx-auto space-y-6">
          <div className="border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5 mb-1">
              <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <Sparkles className="w-5 h-5" />
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                Генерация урока по теме
              </h2>
            </div>
            <p className="text-slate-500 text-xs leading-relaxed">
              Введите тему — AI создаст текст (230–260 слов), словарь, грамматику и готовые интерактивные задания на все 4 страницы.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                Тема урока (Topic) *
              </label>
              <input
                type="text"
                value={topicInput}
                onChange={e => setTopicInput(e.target.value)}
                placeholder="например: Twenty One Pilots, Job Interview, Travel in Rome..."
                className="w-full px-4 py-3 bg-slate-50 border border-slate-300 focus:bg-white focus:border-indigo-600 rounded-2xl text-sm font-bold text-slate-900 outline-none transition"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                  Уровень CEFR
                </label>
                <select
                  value={topicLevel}
                  onChange={e => setTopicLevel(e.target.value)}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-300 focus:bg-white focus:border-indigo-600 rounded-2xl text-xs font-bold text-slate-900 outline-none cursor-pointer"
                >
                  <option>A1</option><option>A2</option><option>B1</option><option>B2</option><option>C1</option><option>C2</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                  Формат
                </label>
                <select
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
              <label className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                Дополнительный текст или статья (Необязательно)
              </label>
              <textarea
                rows="4"
                value={optionalSourceText}
                onChange={e => setOptionalSourceText(e.target.value)}
                placeholder="Если у вас уже есть конкретный текст или транскрипт, вставьте его сюда..."
                className="w-full p-4 bg-slate-50 border border-slate-300 focus:bg-white focus:border-indigo-600 rounded-2xl text-xs font-sans text-slate-800 outline-none leading-relaxed"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="px-5 py-3 border border-slate-200 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={generating || !topicInput.trim()}
              onClick={handleGenerateFromTopic}
              className="px-7 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-2xl text-xs shadow-sm transition disabled:opacity-40 cursor-pointer flex items-center gap-2"
            >
              <Sparkles className="w-4 h-4" />
              <span>{generating ? 'AI создаёт урок...' : 'Сгенерировать урок'}</span>
            </button>
          </div>
        </div>
      )}

      {mode === 'scan_pdf' && (
        <div className="bg-white p-6 sm:p-10 rounded-3xl border border-slate-200/90 shadow-soft max-w-2xl mx-auto space-y-6 animate-fade-in">
          <div className="border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5 mb-1">
              <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <FileText className="w-5 h-5" />
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                PDF / Фото Учебника в Урок
              </h2>
            </div>
            <p className="text-slate-500 text-xs leading-relaxed">
              Загрузите PDF или фото страниц (.jpg/.png). Vision AI распознает задания, решит ответы и создаст интерактивный урок.
            </p>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                  Название учебника / Теста
                </label>
                <input
                  type="text"
                  value={docTopic}
                  onChange={e => setDocTopic(e.target.value)}
                  placeholder="например: Test 35: Advanced Vocabulary"
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-300 focus:bg-white rounded-2xl text-xs font-bold text-slate-900 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                  Уровень
                </label>
                <select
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
                      <img src={imgB64} alt="Page scan" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => handleRemoveImage(imgIdx)}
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
                <label className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider">
                  Содержимое учебника / Текст теста *
                </label>
                <label className="px-3.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-extrabold rounded-xl text-xs cursor-pointer transition inline-flex items-center gap-1.5 shadow-2xs">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{readingFile ? 'Рендеринг PDF...' : 'Загрузить PDF / Фото'}</span>
                  <input
                    type="file"
                    ref={pdfInputRef}
                    onChange={handleFileUpload}
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.json,.docx"
                    disabled={readingFile}
                    className="hidden"
                  />
                </label>
              </div>

              <textarea
                rows="10"
                value={docText}
                onChange={e => setDocText(e.target.value)}
                placeholder="Загрузите PDF / фото страниц или вставьте скопированный текст из учебника..."
                className="w-full p-4 bg-slate-50 border border-slate-300 focus:bg-white focus:border-indigo-600 rounded-2xl text-xs font-mono text-slate-900 outline-none leading-relaxed"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="px-5 py-3 border border-slate-200 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={scanningDoc || readingFile || (!docText.trim() && docImages.length === 0)}
              onClick={handleScanDocument}
              className="px-7 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-2xl text-xs shadow-sm transition disabled:opacity-40 cursor-pointer flex items-center gap-2"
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
            if (l !== latestLessonRef.current) storeDraft(JSON.stringify(l));
            latestLessonRef.current = l;
          }}
          onCancel={onCancel}
        />
      )}

      {mode === 'json' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center bg-white p-4 rounded-2xl border border-slate-200">
            <h2 className="text-base sm:text-xl font-bold text-slate-900">Прямое редактирование JSON</h2>
            <button
              type="button"
              onClick={() => {
                try {
                  saveLesson(parseEditor(jsonText));
                } catch (e) {
                  toast.error(e.message);
                }
              }}
              className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs cursor-pointer shadow-xs transition"
            >
              Сохранить урок
            </button>
          </div>
          <textarea
            rows="24"
            value={jsonText}
            onChange={e => {
              setJsonText(e.target.value);
              storeDraft(e.target.value);
              try {
                const parsed = parseEditor(e.target.value);
                latestLessonRef.current = parsed;
                setBuilderSeedLesson(parsed);
              } catch {}
            }}
            className="w-full p-4 font-mono text-xs bg-slate-900 text-emerald-400 rounded-2xl outline-none shadow-inner leading-relaxed"
          />
        </div>
      )}
      </fieldset>
    </div>
  );
};
