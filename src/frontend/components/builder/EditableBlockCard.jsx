import { needsReview } from '../../../gradingMode.js';
import { AudioBlockEditor } from './AudioBlockEditor.jsx';
import { discussionMarker } from '../../../gradingMode.js';
import React, { useState } from 'react';
import { BlockImage, BlockVideo } from '../BlockMedia.jsx';
import { imagePresentation, IMAGE_FIT_OPTIONS, IMAGE_SIZE_OPTIONS } from '../../utils/imageLayout.js';
import { compressAndUploadImage } from '../../utils/youtube.js';
import { normalizeBlockType } from '../BlockRenderer.jsx';
import { apiFetch } from '../../utils/api.js';
import { useFeedback } from '../ui/FeedbackProvider.jsx';

function cleanVttToSentences(vttText = '') {
  if (!vttText) return '';
  return vttText
    .replace(/^WEBVTT.*/gi, '')
    .replace(/Kind:.*/gi, '')
    .replace(/Language:.*/gi, '')
    .replace(/\d{2}:\d{2}:\d{2}\.\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}\.\d{3}.*/g, '')
    .replace(/\d{2}:\d{2}\.\d{3}\s*-->\s*\d{2}:\d{2}\.\d{3}.*/g, '')
    .replace(/\d{2}:\d{2}\s*-->\s*\d{2}:\d{2}.*/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\[music\]/gi, '')
    .replace(/\[applause\]/gi, '')
    .replace(/\[\w+\]/gi, '')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const TextBlockEditor = ({ block, onChange }) => {
  const field = React.useRef(null);
  function emphasize(mark) {
    const {value,selectionStart:a,selectionEnd:b} = field.current;
    onChange({...block,text:value.slice(0,a)+mark+(value.slice(a,b)||'слово')+mark+value.slice(b)});
    field.current.focus();
    requestAnimationFrame(()=>field.current?.setSelectionRange(a+mark.length,(a===b ? a+5 : b)+mark.length));
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 text-sm">
        <select aria-label="Стиль блока" value={block.tone||''} onChange={e=>onChange({...block,tone:e.target.value})}>
          <option value="">Авто</option><option value="plain">Текст</option><option value="discussion">Обсуждение</option><option value="note">Подсказка</option>
        </select>
        {[['**','Жирный'],['*','Курсив'],['==','Маркер'],['~~','Зачеркнуть']].map(([m,t])=>
          <button key={m} className="rounded border px-2 py-1" type="button" onClick={()=>emphasize(m)}>{t}</button>)}
      </div>
      <textarea ref={field}
        rows="6"
        value={block.text || ''}
        onChange={e => onChange({ ...block, text: e.target.value })}
        placeholder="Введите текст истории или статьи..."
        className="w-full p-3.5 border border-slate-200 rounded-xl text-slate-700 text-sm outline-none focus:ring-2 focus:ring-indigo-500 leading-relaxed font-sans"
      />
    </div>
  );
};

const GrammarCardEditor = ({ block, onChange }) => {
  const examples = Array.isArray(block.examples) ? block.examples : [];
  const updateExample = (idx, val) => onChange({ ...block, examples: examples.map((ex, i) => i === idx ? val : ex) });
  const addExample = () => onChange({ ...block, examples: [...examples, 'Example sentence'] });
  const removeExample = (idx) => onChange({ ...block, examples: examples.filter((_, i) => i !== idx) });

  return (
    <div className="space-y-4 bg-gradient-to-r from-indigo-50/70 to-blue-50/70 p-5 rounded-3xl border border-indigo-100">
      <div className="space-y-3">
        <input
          type="text"
          value={block.title || ''}
          onChange={e => onChange({ ...block, title: e.target.value })}
          placeholder="Название правила..."
          className="p-2.5 border rounded-xl text-sm font-bold w-full bg-white"
        />
        <input
          type="text"
          value={block.formula || ''}
          onChange={e => onChange({ ...block, formula: e.target.value })}
          placeholder="Формула (напр. Subject + had + V3)..."
          className="p-2.5 border rounded-xl text-xs font-mono w-full bg-white text-indigo-900 font-bold"
        />
        <textarea
          rows="2"
          value={block.explanation || ''}
          onChange={e => onChange({ ...block, explanation: e.target.value })}
          placeholder="Объяснение правила..."
          className="p-2.5 border rounded-xl text-xs w-full leading-relaxed bg-white font-medium"
        />
        <div className="space-y-1.5">
          <label className="text-[10px] font-bold text-slate-500 uppercase">Примеры в контексте:</label>
          {examples.map((ex, i) => (
            <div key={i} className="flex gap-2 items-center">
              <input
                type="text"
                value={ex}
                onChange={e => updateExample(i, e.target.value)}
                className="p-2 border rounded-xl text-xs flex-1 bg-white font-medium"
              />
              {examples.length > 1 && (
                <button type="button" onClick={() => removeExample(i)} className="text-rose-500 font-bold px-2 cursor-pointer">✕</button>
              )}
            </div>
          ))}
        </div>
        <button type="button" onClick={addExample} className="px-3.5 py-1.5 bg-indigo-600 text-white rounded-xl text-xs font-bold cursor-pointer">
          + Добавить пример
        </button>
      </div>
    </div>
  );
};

const TeacherNotesEditor = ({ block, onChange }) => (
  <div className="space-y-3 bg-amber-50/80 p-4 rounded-2xl border border-amber-200">
    <div className="flex items-center gap-2">
      <span className="text-base">👨‍🏫</span>
      <h5 className="font-extrabold text-amber-950 text-xs uppercase tracking-wider">
        Заметки для Учителя (Скрыты от учеников)
      </h5>
    </div>
    <div>
      <label className="block text-[10px] font-bold text-amber-900 uppercase mb-1">🎯 Цель этапа (Stage Aim):</label>
      <input
        type="text"
        value={block.aim || ''}
        onChange={e => onChange({ ...block, aim: e.target.value })}
        placeholder="например: To practice target collocations in context..."
        className="w-full p-2.5 bg-white border border-amber-300 rounded-xl text-xs font-medium"
      />
    </div>
    <div>
      <label className="block text-[10px] font-bold text-amber-900 uppercase mb-1">💬 Речевой скрипт для учителя:</label>
      <textarea
        rows="3"
        value={block.speech || ''}
        onChange={e => onChange({ ...block, speech: e.target.value })}
        placeholder="например: Look at these sentences and discuss what you notice..."
        className="w-full p-2.5 bg-white border border-amber-300 rounded-xl text-xs font-medium"
      />
    </div>
  </div>
);

const InlineSelectEditor = ({ block, onChange }) => (
  <div className="space-y-3">
    <input
      type="text"
      value={block.instruction || ''}
      onChange={e => onChange({ ...block, instruction: e.target.value })}
      placeholder="Инструкция к заданию..."
      className="p-2 border rounded-xl text-xs w-full"
    />
    <div className="space-y-1">
      <label className="block text-[10px] font-bold text-indigo-900 uppercase">
        Предложения с выбором (отметьте правильный ответ звёздочкой *):
      </label>
      <textarea
        rows="5"
        value={block.text || ''}
        onChange={e => onChange({ ...block, text: e.target.value })}
        placeholder="1. We can [stop over* | set off] at Brussels.&#10;2. I like traveling [off the beaten path* | steer clear of]."
        className="w-full p-3 border border-indigo-200 rounded-xl text-xs font-mono bg-slate-900 text-emerald-400 outline-none focus:ring-2 focus:ring-indigo-500 leading-relaxed"
      />
    </div>
  </div>
);

const SpinningWheelEditor = ({ block, onChange }) => {
  const rawItems = Array.isArray(block.items) ? block.items.join('\n') : '';
  const [draft,setDraft] = useState(null);

  return (
    <div className="space-y-4 bg-purple-50/60 p-5 rounded-3xl border border-purple-200">
      <div className="flex items-center gap-2">
        <span className="text-base">🎡</span>
        <h5 className="font-extrabold text-purple-950 text-xs uppercase tracking-wider">Колесо Вопросов и Слов</h5>
      </div>

      <input
        type="text"
        value={block.title || ''}
        onChange={e => onChange({ ...block, title: e.target.value })}
        placeholder="Заголовок колеса..."
        className="w-full p-2.5 bg-white border rounded-xl text-xs font-bold"
      />
      <div>
        <label className="block text-[10px] font-bold text-purple-900 uppercase mb-1">
          Вопросы или слова для вращения (по одному на строке):
        </label>
        <textarea
          rows="6"
          value={draft ?? rawItems}
          onBlur={()=>setDraft(null)}
          onChange={e => {
            setDraft(e.target.value);
            const list = e.target.value.split('\n').map(s => s.trim()).filter(Boolean);
            onChange({ ...block, items: list });
          }}
          placeholder="Question 1...&#10;Question 2...&#10;Question 3..."
          className="w-full p-2.5 bg-white border border-purple-200 rounded-xl text-xs font-sans"
        />
      </div>
      <label className="flex items-center gap-2 text-xs font-bold text-purple-950 cursor-pointer pt-1">
        <input
          type="checkbox"
          checked={block.eliminateMode !== false}
          onChange={e => onChange({ ...block, eliminateMode: e.target.checked })}
          className="w-4 h-4 accent-purple-600 rounded"
        />
        <span>Удалять выпавший вопрос из колеса после ответа</span>
      </label>
    </div>
  );
};

const VideoBlockEditor = ({ block, onChange }) => {
  const { toast } = useFeedback();
  const [fetchingSubtitles, setFetchingSubtitles] = useState(false);
  const [subtitleStatus, setSubtitleStatus] = useState('');

  const handleUrlChange = async (newUrl) => {
    onChange({ ...block, url: newUrl });
    if (newUrl.includes('youtube.com') || newUrl.includes('youtu.be')) {
      try {
        const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(newUrl)}&format=json`);
        if (res.ok) {
          const data = await res.json();
          if (data.title) onChange({ ...block, url: newUrl, title: data.title });
        }
      } catch {}
    }
  };

  const handleTranscriptInput = (e) => {
    let textVal = e.target.value;
    if (textVal.includes('-->') || textVal.includes('WEBVTT')) {
      textVal = cleanVttToSentences(textVal);
    }
    onChange({ ...block, transcript: textVal });
  };

  const handleAutoFetchSubtitles = async () => {
    if (!block.url) {
      toast.info('Сначала вставьте ссылку на YouTube');
      return;
    }
    setFetchingSubtitles(true);
    setSubtitleStatus('⌛ Извлечение субтитров...');

    let transcript = null;
    try {
      const data = await apiFetch('/api/youtube/transcript', {
        method: 'POST',
        body: JSON.stringify({ url: block.url })
      });
      if (data.success && data.transcript) {
        transcript = cleanVttToSentences(data.transcript);
      }
    } catch {}

    setFetchingSubtitles(false);

    if (transcript) {
      onChange({ ...block, transcript });
      setSubtitleStatus(`✅ Субтитры загружены! (${transcript.split(' ').length} слов)`);
    } else {
      setSubtitleStatus('ℹ️ Субтитры не найдены автоматически — вставьте текст вручную.');
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <input
          type="text"
          value={block.title || ''}
          onChange={e => onChange({ ...block, title: e.target.value })}
          placeholder="Video Title..."
          className="p-2.5 border rounded-xl text-xs font-semibold"
        />
        <input
          type="text"
          value={block.url || ''}
          onChange={e => handleUrlChange(e.target.value)}
          placeholder="YouTube URL..."
          className="p-2.5 border rounded-xl text-xs font-mono"
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex justify-between items-center">
          <label className="text-[10px] font-bold text-slate-500 uppercase">
            📝 Транскрипт видео (используется AI Ассистентом)
          </label>
          <button
            type="button"
            disabled={fetchingSubtitles || !block.url}
            onClick={handleAutoFetchSubtitles}
            className="px-3 py-1 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 rounded-lg text-xs font-bold transition disabled:opacity-40 cursor-pointer"
          >
            {fetchingSubtitles ? '⌛ Extracting...' : '🪄 Fetch Subtitles'}
          </button>
        </div>

        {subtitleStatus && (
          <p className="text-xs font-semibold text-indigo-600 bg-indigo-50/80 p-2 rounded-lg border border-indigo-100">
            {subtitleStatus}
          </p>
        )}

        <textarea
          rows="5"
          value={block.transcript || ''}
          onChange={handleTranscriptInput}
          placeholder="Вставьте субтитры или текст видео..."
          className="w-full p-2.5 border rounded-xl text-xs font-sans bg-slate-50 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500 leading-relaxed"
        />
      </div>

      {block.url && <BlockVideo block={block} />}
    </div>
  );
};

const ImageBlockEditor = ({ block, onChange, lessonTitle = '', sourceText = '' }) => {
  const { toast, prompt } = useFeedback();
  const [promptInput, setPromptInput] = useState('');
  const [imageStyle, setImageStyle] = useState('cinematic, photorealistic, 4k, natural lighting');

  const [uploadingImage, setUploadingImage] = useState(false);
  const [showLessonPreview, setShowLessonPreview] = useState(false);
  const { fit, size } = imagePresentation(block);

  const images = Array.isArray(block.images) && block.images.length ? block.images.map(image=>typeof image==='string'?{url:image,caption:''}:image) : (block.url ? [{ url: block.url, caption: block.caption || '' }] : []);

  const updateImg = (idx, field, val) => {
    const updated = images.map((img, i) => i === idx ? { ...img, [field]: val } : img);
    onChange({ ...block, images: updated, url: updated[0]?.url || '' });
  };

  // The legacy hosted image endpoint is not verified for free/private use.
  // Existing lesson URLs still render; creating a new image remains manual.
  const copyImagePrompt=async()=>{
    try{await navigator.clipboard.writeText([promptInput.trim(),imageStyle].filter(Boolean).join(', '));toast.success('Промпт скопирован');}
    catch{toast.info('Скопируйте текст промпта вручную.');}
  };

  const handleAutoSuggestPrompt = () => {
    if (lessonTitle) {
      setPromptInput(`Atmospheric visual scene illustrating the theme of ${lessonTitle}`);
    } else if (sourceText) {
      setPromptInput(`Detailed visual scene of ${sourceText.slice(0, 50).replace(/[#*]/g, '').trim()}`);
    } else {
      setPromptInput('Engaging educational scene for English language learners');
    }
  };

  const handleAddUrl = async () => {
    const rawUrl = await prompt({
      title: 'Добавить изображение по ссылке',
      placeholder: 'https://example.com/photo.jpg',
      confirmText: 'Добавить'
    });
    if (!rawUrl || !rawUrl.trim()) return;

    let cleanUrl = rawUrl.trim();
    if (cleanUrl.includes('google.com/imgres') || cleanUrl.includes('imgurl=')) {
      try {
        const urlObj = new URL(cleanUrl);
        const realImg = urlObj.searchParams.get('imgurl');
        if (realImg) cleanUrl = decodeURIComponent(realImg);
      } catch {}
    }

    const updated = [...images, { url: cleanUrl, caption: '' }];
    onChange({ ...block, images: updated, url: cleanUrl });
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingImage(true);
    try {
      const compressedBase64 = await compressAndUploadImage(file);
      const updated = [...images, { url: compressedBase64, caption: file.name }];
      onChange({ ...block, images: updated, url: updated[0]?.url || '' });
      toast.success('Фото загружено!');
    } catch (err) {
      toast.error('Ошибка загрузки фото: ' + err.message);
    } finally {
      setUploadingImage(false);
    }
  };

  const removeImg = (idx) => {
    const updated = images.filter((_, i) => i !== idx);
    onChange({ ...block, images: updated, url: updated[0]?.url || '' });
  };

  return (
    <div className="space-y-4">
      <div className="bg-gradient-to-r from-indigo-50/80 via-purple-50/60 to-pink-50/60 p-4 rounded-2xl border border-indigo-100 space-y-3 shadow-2xs">
        <p className="text-xs text-slate-600 leading-relaxed">Автогенерация внешних изображений временно недоступна: бесплатность и хранение данных сервиса не подтверждены. Промпт можно копировать локально; загрузите свою картинку или вставьте готовую ссылку. Старые изображения остаются без изменений.</p>
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xl">🎨</span>
            <label className="block text-[11px] font-extrabold text-indigo-900 uppercase tracking-wider">
              AI Image Generator (FLUX / SDXL)
            </label>
          </div>
          <button
            type="button"
            onClick={handleAutoSuggestPrompt}
            className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 bg-white px-2.5 py-1 rounded-lg border border-indigo-200 transition cursor-pointer shadow-2xs"
          >
            🪄 Предложить по теме
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={promptInput}
            onChange={e => setPromptInput(e.target.value)}
            placeholder="Опишите картинку на английском..."
            className="flex-1 p-2.5 bg-white border border-slate-200 focus:border-indigo-500 rounded-xl text-xs font-medium text-slate-800 outline-none"
          />

          <select
            value={imageStyle}
            onChange={e => setImageStyle(e.target.value)}
            className="p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none cursor-pointer"
          >
            <option value="cinematic, photorealistic, 4k, natural lighting">📸 Фотореализм</option>
            <option value="colorful digital art illustration, clean, modern">🎨 Иллюстрация</option>
            <option value="vintage watercolor painting, artistic, soft lighting">🖌️ Акварель</option>
            <option value="editorial documentary photo, National Geographic style">📰 Репортаж</option>
          </select>

          <button
            type="button"
            disabled={!promptInput.trim()}
            onClick={copyImagePrompt}
            className="px-5 py-2.5 bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 hover:opacity-95 text-white font-extrabold rounded-xl text-xs shadow-xs transition disabled:opacity-40 cursor-pointer flex items-center justify-center gap-1.5 shrink-0"
          >
            Скопировать промпт
          </button>
        </div>
      </div>

      <input
        type="text"
        value={block.caption || ''}
        onChange={e => onChange({ ...block, caption: e.target.value })}
        placeholder="Общая подпись для галереи..."
        className="p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold w-full outline-none focus:border-indigo-500"
      />

      <section className="rounded-2xl border border-slate-200 bg-white p-3 space-y-2" aria-label="Отображение фото в уроке">
        <h4 className="font-bold text-sm text-slate-800">Отображение фото в уроке</h4>
        <div className="pe-image-editor-controls">
          <label>Размер
            <select aria-label="Размер фото в уроке" value={size} onChange={e => onChange({ ...block, imageSize: e.target.value })}>
              {IMAGE_SIZE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label>Кадр
            <select aria-label="Кадрирование фото в уроке" value={fit} onChange={e => onChange({ ...block, imageFit: e.target.value })}>
              {IMAGE_FIT_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
        </div>
        <p className="text-xs text-slate-600">По умолчанию фото показывается полностью, без обрезки и растяжения. Размер ограничивает ширину и высоту; на телефоне фото уменьшается автоматически. Изображение всегда можно увеличить.</p>
        {images.length > 0 && <button type="button" className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700"
          aria-expanded={showLessonPreview} onClick={() => setShowLessonPreview(v => !v)}>{showLessonPreview ? 'Скрыть вид в уроке' : 'Показать вид в уроке'}</button>}
        {showLessonPreview && images.length > 0 && <BlockImage block={block} />}
      </section>

      {images.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          {images.map((img, i) => (
            <div key={i} className="p-2.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-2 relative group shadow-2xs">
              <div className="w-full h-32 relative bg-slate-100 rounded-xl overflow-hidden flex items-center justify-center border border-slate-200">
                <img src={img.url} alt={img.caption || "Visual"} referrerPolicy="no-referrer" loading="lazy" className="pe-editor-thumbnail w-full h-full object-contain" />
              </div>
              <input
                type="text"
                value={img.caption || ''}
                onChange={e => updateImg(i, 'caption', e.target.value)}
                placeholder="Подпись..."
                className="p-1.5 border border-slate-200 rounded-lg text-xs w-full bg-white outline-none"
              />
              <button
                type="button"
                onClick={() => removeImg(i)}
                className="absolute top-1.5 right-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs w-6 h-6 rounded-full font-bold shadow-md cursor-pointer transition flex items-center justify-center"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-2 flex-wrap items-center">
        <button
          type="button"
          onClick={handleAddUrl}
          className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer transition flex items-center gap-1"
        >
          🔗 Добавить по ссылке
        </button>
        <label className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-xl text-xs font-bold cursor-pointer transition flex items-center gap-1">
          {uploadingImage ? '⌛ Сжатие фото...' : '📁 Загрузить с устройства'}
          <input type="file" accept="image/*" onChange={handleFileUpload} disabled={uploadingImage} className="hidden" />
        </label>
      </div>
    </div>
  );
};

const SentenceReorderEditor = ({ block, onChange }) => {
  const sentences = Array.isArray(block.sentences) && block.sentences.length > 0
    ? block.sentences
    : (block.sentence ? [block.sentence] : ['Consistent practice builds conversational fluency.']);

  const updateSentence = (idx, text) => {
    const updated = sentences.map((s, i) => i === idx ? text : s);
    onChange({ ...block, sentences: updated, sentence: updated[0] || '' });
  };

  const addSentence = () => {
    const updated = [...sentences, 'New target sentence to unscramble.'];
    onChange({ ...block, sentences: updated, sentence: updated[0] || '' });
  };

  const removeSentence = (idx) => {
    if (sentences.length <= 1) return;
    const updated = sentences.filter((_, i) => i !== idx);
    onChange({ ...block, sentences: updated, sentence: updated[0] || '' });
  };

  return (
    <div className="space-y-4">
      <input
        type="text"
        value={block.instruction || ''}
        onChange={e => onChange({ ...block, instruction: e.target.value })}
        placeholder="Инструкция..."
        className="p-2 border rounded-xl text-xs w-full"
      />

      <div className="space-y-3">
        <div className="flex justify-between items-center flex-wrap gap-2">
          <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
            Предложения для сборки ({sentences.length}):
          </label>
          <span className="text-[11px] text-indigo-600 font-bold bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-100">
            Длинные фразы автоматически группируются по 2 слова
          </span>
        </div>

        {sentences.map((sent, i) => {
          const words = String(sent || '').trim().split(' ').filter(Boolean);
          return (
            <div key={i} className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
              <div className="flex gap-2 items-center">
                <span className="w-6 h-6 rounded-lg bg-indigo-100 text-indigo-700 font-bold text-xs flex items-center justify-center shrink-0">
                  {i + 1}
                </span>
                <input
                  type="text"
                  value={sent}
                  onChange={e => updateSentence(i, e.target.value)}
                  placeholder="Целевое предложение..."
                  className="p-2 border rounded-xl text-xs flex-1 bg-white font-bold text-slate-800"
                />
                {sentences.length > 1 && (
                  <button type="button" onClick={() => removeSentence(i)} className="text-rose-500 font-bold px-2 cursor-pointer">✕</button>
                )}
              </div>

              {words.length > 0 && (
                <div className="flex flex-wrap gap-1 pl-8">
                  {words.map((w, wIdx) => (
                    <span key={wIdx} className="px-2 py-0.5 bg-white border border-slate-200 rounded-md text-[10px] font-bold text-indigo-700 shadow-2xs">
                      {w}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={addSentence}
          className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 cursor-pointer transition shadow-2xs"
        >
          + Добавить предложение
        </button>
      </div>
    </div>
  );
};

const CategorizationEditor = ({ block, onChange }) => {
  const categories = block.categories || ['Категория 1', 'Категория 2'];
  const items = block.items || [];

  const updateCategory = (idx, val) => onChange({ ...block, categories: categories.map((c, i) => i === idx ? val : c) });
  const addCategory = () => onChange({ ...block, categories: [...categories, `Категория ${categories.length + 1}`] });
  const removeCategory = idx => {
    if (items.some(it=>Number(it.categoryIndex)===idx)) return;
    onChange({...block,categories:categories.filter((_,i)=>i!==idx),
      items:items.map(it=>it.categoryIndex>idx ? {...it,categoryIndex:it.categoryIndex-1} : it)});
  };

  const updateItem = (idx, field, val) => onChange({ ...block, items: items.map((it, i) => i === idx ? { ...it, [field]: val } : it) });
  const addItem = () => onChange({
    ...block,
    items: [...items, { id: `it-${crypto.randomUUID().slice(0, 6)}`, text: 'Новое слово', categoryIndex: 0 }]
  });
  const removeItem = (idx) => onChange({ ...block, items: items.filter((_, i) => i !== idx) });

  return (
    <div className="space-y-4">
      <input
        type="text"
        value={block.instruction || ''}
        onChange={e => onChange({ ...block, instruction: e.target.value })}
        placeholder="Инструкция..."
        className="p-2 border rounded-xl text-xs w-full"
      />

      <div className="space-y-2 bg-indigo-50/50 p-3.5 rounded-2xl border border-indigo-100">
        <label className="text-[10px] font-bold text-indigo-900 uppercase tracking-wider">Категории (Коробки):</label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {categories.map((cat, idx) => (
            <div key={idx} className="flex gap-1.5 items-center">
              <input
                type="text"
                value={cat}
                onChange={e => updateCategory(idx, e.target.value)}
                className="p-2 border rounded-xl text-xs font-bold flex-1 bg-white"
              />
              {categories.length > 2 && (
                <button type="button" disabled={items.some(it=>Number(it.categoryIndex)===idx)} title="Сначала перенесите слова из категории" onClick={() => removeCategory(idx)} className="disabled:opacity-30 text-rose-500 font-bold px-2 cursor-pointer">✕</button>
              )}
            </div>
          ))}
        </div>
        <button type="button" onClick={addCategory} className="px-3 py-1 bg-indigo-600 text-white rounded-lg text-xs font-bold cursor-pointer">+ Добавить категорию</button>
      </div>

      <div className="space-y-2">
        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Слова для сортировки:</label>
        <div className="space-y-2">
          {items.map((it, idx) => (
            <div key={it.id || idx} className="flex gap-2 items-center bg-slate-50 p-2 rounded-xl border">
              <input
                type="text"
                value={it.text || ''}
                onChange={e => updateItem(idx, 'text', e.target.value)}
                placeholder="Слово..."
                className="p-2 border rounded-lg text-xs flex-1 bg-white font-bold"
              />
              <select
                value={it.categoryIndex ?? 0}
                onChange={e => updateItem(idx, 'categoryIndex', Number(e.target.value))}
                className="p-2 border rounded-lg text-xs bg-white font-semibold cursor-pointer"
              >
                {categories.map((cat, cIdx) => (
                  <option key={cIdx} value={cIdx}>{cat}</option>
                ))}
              </select>
              <button type="button" onClick={() => removeItem(idx)} className="text-rose-500 font-bold px-2 cursor-pointer">✕</button>
            </div>
          ))}
        </div>
        <button type="button" onClick={addItem} className="px-3.5 py-1.5 bg-indigo-600 text-white rounded-xl text-xs font-bold cursor-pointer">+ Добавить слово</button>
      </div>
    </div>
  );
};

const LinkBlockEditor = ({ block, onChange }) => (
  <div className="space-y-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
    <div className="flex items-center gap-2">
      <span className="text-base">🔗</span>
      <h5 className="font-extrabold text-slate-900 text-xs uppercase tracking-wider">Веб-ссылка и Окно Просмотра</h5>
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <input
        type="text"
        value={block.title || ''}
        onChange={e => onChange({ ...block, title: e.target.value })}
        placeholder="Заголовок ресурса (напр. BBC Article)..."
        className="p-2.5 bg-white border rounded-xl text-xs font-bold"
      />
      <input
        type="text"
        value={block.url || ''}
        onChange={e => onChange({ ...block, url: e.target.value })}
        placeholder="URL адрес (https://...)..."
        className="p-2.5 bg-white border rounded-xl text-xs font-mono"
      />
    </div>
    <input
      type="text"
      value={block.description || ''}
      onChange={e => onChange({ ...block, description: e.target.value })}
      placeholder="Описание или инструкция для ученика..."
      className="w-full p-2 bg-white border rounded-xl text-xs font-medium"
    />
    <div className="flex gap-4 items-center text-xs font-bold text-slate-700 pt-1">
      <span>Режим открытия:</span>
      <label className="flex items-center gap-1.5 cursor-pointer">
        <input
          type="radio"
          name={`link-mode-${block.id}`}
          checked={block.displayMode !== 'new_tab'}
          onChange={() => onChange({ ...block, displayMode: 'modal' })}
          className="accent-indigo-600"
        />
        <span>Плавающее окно</span>
      </label>
      <label className="flex items-center gap-1.5 cursor-pointer">
        <input
          type="radio"
          name={`link-mode-${block.id}`}
          checked={block.displayMode === 'new_tab'}
          onChange={() => onChange({ ...block, displayMode: 'new_tab' })}
          className="accent-indigo-600"
        />
        <span>Новая вкладка</span>
      </label>
    </div>
  </div>
);

export const EditableBlockCard = ({
  block,
  onChange,
  lesson,
  pages = [],
  extractLessonContext,
  sourceText = '',
  lessonTitle = '',
  level = 'B1'
}) => {
  if (!block || typeof block !== 'object') {
    return <p className="text-xs text-slate-400 font-medium">Invalid block data.</p>;
  }

  const type = normalizeBlockType(block.type);

  if (type === 'heading') {
    return (
      <div className="flex gap-2 items-center">
        <select
          value={block.level || 2}
          onChange={e => onChange({ ...block, level: Number(e.target.value) })}
          className="p-2 border rounded-xl text-xs font-bold bg-slate-50 cursor-pointer"
        >
          <option value={1}>H1 (Заголовок 1)</option>
          <option value={2}>H2 (Заголовок 2)</option>
          <option value={3}>H3 (Подзаголовок)</option>
        </select>
        <input
          type="text"
          value={block.text || ''}
          onChange={e => onChange({ ...block, text: e.target.value })}
          placeholder="Текст заголовка..."
          className="w-full p-2.5 border border-slate-200 rounded-xl font-bold text-slate-800 text-base outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>
    );
  }

  if (type === 'text') return <TextBlockEditor block={block} onChange={onChange} />;
  if (type === 'grammar_card') return <GrammarCardEditor block={block} onChange={onChange} />;
  if (type === 'teacher_notes') return <TeacherNotesEditor block={block} onChange={onChange} />;
  if (type === 'inline_select') return <InlineSelectEditor block={block} onChange={onChange} />;
  if (type === 'spinning_wheel') return <SpinningWheelEditor block={block} onChange={onChange} />;

  if (type === 'image') {
    return (
      <ImageBlockEditor
        block={block}
        onChange={onChange}
        lessonTitle={lessonTitle || lesson?.title || lesson?.topic || ''}
        sourceText={sourceText}
      />
    );
  }

  if (type === 'video') return <VideoBlockEditor block={block} onChange={onChange} />;

  if (type === 'audio') {
    return (
      <AudioBlockEditor
        block={block}
        onChange={onChange}
        lesson={lesson}
        pages={pages || lesson?.pages || []}
        sourceText={sourceText}
        lessonTitle={lessonTitle || lesson?.title || lesson?.topic || ''}
        level={level || lesson?.level || 'B1'}
        extractLessonContext={extractLessonContext}
      />
    );
  }

  if (type === 'link') return <LinkBlockEditor block={block} onChange={onChange} />;
  if (type === 'sentence_reorder') return <SentenceReorderEditor block={block} onChange={onChange} />;
  if (type === 'categorization') return <CategorizationEditor block={block} onChange={onChange} />;

  if (type === 'flashcards') {
    const cards = Array.isArray(block.cards) ? block.cards : [];
    const updateCard = (idx, field, val) => onChange({ ...block, cards: cards.map((c, i) => i === idx ? { ...c, [field]: val } : c) });
    const addCard = () => onChange({ ...block, cards: [...cards, { front: 'Word', back: 'Translation', example: '' }] });
    const removeCard = (idx) => onChange({ ...block, cards: cards.filter((_, i) => i !== idx) });

    return (
      <div className="space-y-3">
        <input
          type="text"
          value={block.title || ''}
          onChange={e => onChange({ ...block, title: e.target.value })}
          placeholder="Заголовок карточек..."
          className="p-2 border rounded-xl text-xs font-bold w-full"
        />
        <div className="space-y-2">
          {cards.map((c, i) => (
            <div key={i} className="flex flex-col sm:flex-row gap-2 items-center bg-slate-50 p-2.5 rounded-xl border border-slate-200">
              <input
                type="text"
                value={c.front || ''}
                onChange={e => updateCard(i, 'front', e.target.value)}
                placeholder="Слово..."
                className="p-2 border rounded-lg text-xs w-full sm:w-1/3 font-bold bg-white"
              />
              <input
                type="text"
                value={c.back || ''}
                onChange={e => updateCard(i, 'back', e.target.value)}
                placeholder="Перевод..."
                className="p-2 border rounded-lg text-xs w-full sm:w-1/3 bg-white text-indigo-700 font-semibold"
              />
              <input
                type="text"
                value={c.example || ''}
                onChange={e => updateCard(i, 'example', e.target.value)}
                placeholder="Пример в предложении..."
                className="p-2 border rounded-lg text-xs w-full sm:w-1/3 italic bg-white"
              />
              <button type="button" onClick={() => removeCard(i)} className="text-rose-500 font-bold px-2 cursor-pointer">✕</button>
            </div>
          ))}
        </div>
        <button type="button" onClick={addCard} className="px-3.5 py-1.5 bg-indigo-600 text-white rounded-xl text-xs font-bold cursor-pointer">+ Добавить карточку</button>
      </div>
    );
  }

  if (type === 'multiple_choice') {
    const rawOptions = Array.isArray(block.options) ? block.options : ['Option A', 'Option B'];
    const options = rawOptions.map(opt => typeof opt === 'object' && opt !== null ? (opt.text || opt.option || JSON.stringify(opt)) : String(opt));

    const updateOpt = (idx, val) => onChange({ ...block, options: options.map((o, i) => i === idx ? val : o) });
    const addOpt = () => onChange({ ...block, options: [...options, 'New Option'] });
    const removeOpt = (idx) => {
      const current = Number(block.correct);
      const correct = needsReview(block) || current === idx ? null : current > idx ? current - 1 : current;
      onChange({ ...block, correct, options: options.filter((_, i) => i !== idx) });
    };

    return (
      <div className="space-y-3">
        <input
          type="text"
          value={block.question || ''}
          onChange={e => onChange({ ...block, question: e.target.value })}
          placeholder="Вопрос теста..."
          className="p-2.5 border rounded-xl text-sm font-bold w-full"
        />
        <div className="space-y-2">
          <label className="text-[10px] font-bold text-slate-400 uppercase">Варианты ответа</label>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name={'correct-'+block.id}
            checked={needsReview(block)} onChange={() => onChange({...block, correct:null})}/>Обсуждение без оценки</label>
          {options.map((opt, i) => (
            <div key={i} className="flex gap-2 items-center">
              <input
                type="radio"
                name={`correct-${block.id}`}
                checked={!needsReview(block) && Number(block.correct) === i}
                onChange={() => onChange({ ...block, correct: i, explanation: discussionMarker.test(block.explanation) ? '' : block.explanation })}
                className="w-4 h-4 accent-indigo-600 cursor-pointer"
              />
              <input
                type="text"
                value={opt}
                onChange={e => updateOpt(i, e.target.value)}
                className="p-2 border rounded-xl text-xs flex-1 bg-white font-medium"
              />
              {options.length > 2 && (
                <button type="button" onClick={() => removeOpt(i)} className="text-rose-500 font-bold px-2 cursor-pointer">✕</button>
              )}
            </div>
          ))}
        </div>
        <button type="button" onClick={addOpt} className="px-3 py-1 bg-indigo-600 text-white rounded-lg text-xs font-bold cursor-pointer">+ Добавить вариант</button>
      </div>
    );
  }

  if (type === 'gap_fill') {
    return (
      <div className="space-y-2">
        <input
          type="text"
          value={block.instruction || ''}
          onChange={e => onChange({ ...block, instruction: e.target.value })}
          placeholder="Инструкция..."
          className="p-2 border rounded-xl text-xs w-full"
        />
        <textarea
          rows="4"
          value={block.text || ''}
          onChange={e => {
            const textVal = e.target.value;
            const matches = [...textVal.matchAll(/\[(.*?)\]/g)]
              .map(m => m[1].trim())
              .filter(w => !/^[-_.\s]+$/.test(w));
            onChange({ ...block, text: textVal, answers: matches });
          }}
          placeholder="Предложения с пропусками в скобках:&#10;1. Yesterday she [went] to school."
          className="p-2.5 border rounded-xl text-sm font-medium w-full font-mono leading-relaxed"
        />
        <p className="text-[11px] text-slate-400">
          {block.text?.trimStart().startsWith('|') && <span className="block text-slate-600">Каждая строка начинается и заканчивается |. Разделяйте ячейки знаком |. Введите [?] для ручной проверки или [ответ] для автоматической.</span>}
          Распознанные ответы: <strong className="text-indigo-600 font-bold">{needsReview(block) ? 'Проверяет преподаватель' : block.answers?.join(', ') || 'нет'}</strong>
        </p>
      </div>
    );
  }

  if (type === 'gap_fill_bank') {
    const distractors = Array.isArray(block.distractors) ? block.distractors : [];
    return (
      <div className="space-y-3">
        <input
          type="text"
          value={block.instruction || ''}
          onChange={e => onChange({ ...block, instruction: e.target.value })}
          placeholder="Инструкция..."
          className="p-2 border rounded-xl text-xs w-full"
        />
        <textarea
          rows="3"
          value={block.text || ''}
          onChange={e => onChange({ ...block, text: e.target.value })}
          placeholder="Текст с правильными словами в скобках [word]..."
          className="p-2.5 border rounded-xl text-sm font-medium w-full leading-relaxed"
        />
        <input
          type="text"
          value={distractors.join(', ')}
          onChange={e => onChange({ ...block, distractors: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })}
          placeholder="Лишние слова (через запятую): barrier, hesitation..."
          className="p-2 border rounded-xl text-xs w-full text-amber-800 bg-amber-50/50"
        />
      </div>
    );
  }

  if (type === 'matching') {
    const pairs = Array.isArray(block.pairs) ? block.pairs : [];
    const updatePair = (idx, field, val) => onChange({ ...block, pairs: pairs.map((p, i) => i === idx ? { ...p, [field]: val } : p) });
    const addPair = () => onChange({ ...block, pairs: [...pairs, { left: 'Word', right: 'Definition' }] });
    const removePair = (idx) => onChange({ ...block, pairs: pairs.filter((_, i) => i !== idx) });

    return (
      <div className="space-y-3">
        <input
          type="text"
          value={block.instruction || ''}
          onChange={e => onChange({ ...block, instruction: e.target.value })}
          placeholder="Инструкция..."
          className="p-2 border rounded-xl text-xs w-full"
        />
        <div className="space-y-2">
          {pairs.map((p, i) => (
            <div key={i} className="flex gap-2 items-center bg-slate-50 p-2.5 rounded-xl border border-slate-200">
              <input
                type="text"
                value={p.left || ''}
                onChange={e => updatePair(i, 'left', e.target.value)}
                placeholder="Слово..."
                className="p-2 border rounded-lg text-xs flex-1 font-bold bg-white"
              />
              <span className="text-slate-400">➔</span>
              <input
                type="text"
                value={p.right || ''}
                onChange={e => updatePair(i, 'right', e.target.value)}
                placeholder="Пара..."
                className="p-2 border rounded-lg text-xs flex-1 font-bold text-indigo-700 bg-white"
              />
              <button type="button" onClick={() => removePair(i)} className="text-rose-500 font-bold px-2 cursor-pointer">✕</button>
            </div>
          ))}
        </div>
        <button type="button" onClick={addPair} className="px-3.5 py-1.5 bg-indigo-600 text-white rounded-xl text-xs font-bold cursor-pointer">+ Добавить пару</button>
      </div>
    );
  }

  if (type === 'open_input') {
    return (
      <div className="space-y-2">
        <textarea
          rows="3"
          value={block.prompt || ''}
          onChange={e => onChange({ ...block, prompt: e.target.value })}
          placeholder="Вопрос для обсуждения или эссе..."
          className="p-2.5 border rounded-xl text-sm font-bold w-full"
        />
      </div>
    );
  }

  return (
    <div className="p-3 bg-slate-50 rounded-xl text-xs space-y-1">
      <span className="font-bold text-slate-600">Содержимое блока:</span>
      <textarea
        rows="3"
        value={block.text || block.content || JSON.stringify(block)}
        onChange={e => onChange({ ...block, text: e.target.value })}
        className="w-full p-2 bg-white border rounded-lg"
      />
    </div>
  );
};
