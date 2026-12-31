import {Inline,LessonText} from './LessonText.jsx';
import React, { useState, useRef, useEffect } from 'react';
import { getYouTubeEmbedUrl } from '../utils/youtube.js';
import { apiFetch } from '../utils/api.js';
import {fetchLongWav} from '../utils/longWavTransport.js';
import {LONG_AUDIO_TRANSPORT} from '../../audioWavPlan.js';
import { useFeedback } from './ui/FeedbackProvider.jsx';
import { DeviceVoiceControl } from './ui/DeviceVoiceControl.jsx';
import { imagePresentation } from '../utils/imageLayout.js';
import './image-layout.css';

export const BlockHeading = ({ block }) => {
  const level = block.level || 2;
  const styles = {
    1: 'text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mb-4',
    2: 'text-xl sm:text-2xl font-extrabold text-slate-800 mb-3',
    3: 'text-lg sm:text-xl font-bold text-slate-700 mb-2'
  };
  if (level === 1) return <h1 className={styles[1]}>{block.text}</h1>;
  if (level === 3) return <h3 className={styles[3]}>{block.text}</h3>;
  return <h2 className={styles[2]}>{block.text}</h2>;
};

// Interactive Reading Text with Safe Markdown + Select-to-Translate Popover
export const BlockText = ({ block }) => {
  const { toast } = useFeedback();
  const containerRef = useRef(null);
  const [lookup, setLookup] = useState(null); // { word, top, left, loading, translation, partOfSpeech, definition, example, saved }

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setLookup(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const speakWord = (text) => {
    if ('speechSynthesis' in window && text) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = 0.92;
      window.speechSynthesis.speak(u);
    }
  };

  const handleTextSelection = async () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;

    const selectedText = sel.toString().trim().replace(/^[.,!?;:"'()]+|[.,!?;:"'()]+$/g, '');
    if (!selectedText || selectedText.length > 48 || selectedText.split(/\s+/).length > 4) return;
    if (!containerRef.current) return;

    const range = sel.getRangeAt(0);
    if (!containerRef.current.contains(range.commonAncestorContainer)) return;

    const rect = range.getBoundingClientRect();
    const boxRect = containerRef.current.getBoundingClientRect();

    const top = Math.max(0, rect.bottom - boxRect.top + 8);
    const left = Math.min(Math.max(8, rect.left - boxRect.left), Math.max(8, boxRect.width - 260));

    setLookup({
      word: selectedText,
      top,
      left,
      loading: true,
      translation: '',
      partOfSpeech: '',
      definition: '',
      example: '',
      saved: false
    });

    try {
      const data = await apiFetch('/api/ai/lookup-word', {
        method: 'POST',
        body: JSON.stringify({
          word: selectedText,
          contextSentence: (block.text || '').slice(0, 300)
        })
      });

      setLookup(prev => prev && prev.word === selectedText ? {
        ...prev,
        loading: false,
        translation: data.translation || '',
        partOfSpeech: data.partOfSpeech || '',
        definition: data.definition || '',
        example: data.example || ''
      } : prev);
    } catch {
      setLookup(prev => prev && prev.word === selectedText ? { ...prev, loading: false } : prev);
    }
  };

  const handleSaveToDictionary = async () => {
    if (!lookup || lookup.saved) return;
    try {
      const studentId = localStorage.getItem('ls_student_id') || 'guest';
      await apiFetch('/api/dictionary/add', {
        method: 'POST',
        body: JSON.stringify({
          studentId,
          word: lookup.word,
          translation: lookup.translation || lookup.definition,
          example: lookup.example
        })
      });
      setLookup(prev => prev ? { ...prev, saved: true } : null);
      toast.success(`«${lookup.word}» добавлено в словарь!`);
    } catch {
      toast.error('Не удалось сохранить слово');
    }
  };

  return (
    <div ref={containerRef} className="relative group">
      <div
        onMouseUp={handleTextSelection}
        onDoubleClick={handleTextSelection}
        className="text-slate-700 text-base sm:text-[17px] leading-[1.75] mb-4 font-sans font-medium whitespace-pre-line selection:bg-indigo-100 selection:text-indigo-900"
        ><LessonText block={block}/></div>

      {lookup && (
        <div
          style={{ top: `${lookup.top}px`, left: `${lookup.left}px` }}
          className="pe-wordnote absolute z-40 w-64 bg-white rounded-2xl border border-slate-200 shadow-2xl p-3.5 space-y-2 animate-fade-in"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5">
                <strong className="text-sm font-extrabold text-slate-900">{lookup.word}</strong>
                {lookup.partOfSpeech && (
                  <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded">
                    {lookup.partOfSpeech}
                  </span>
                )}
              </div>
              {lookup.loading ? (
                <p className="text-xs text-slate-400 mt-1">Перевод...</p>
              ) : (
                <p className="text-xs font-extrabold text-indigo-700 mt-0.5">
                  {lookup.translation || 'Перевод не найден'}
                </p>
              )}
            </div>
            <button
              type="button"
              aria-label="Закрыть подсказку" onClick={() => setLookup(null)}
              className="text-slate-400 hover:text-slate-700 text-xs font-bold cursor-pointer"
            >
              ✕
            </button>
          </div>

          {!lookup.loading && lookup.definition && (
            <p className="text-[11px] text-slate-600 leading-snug">{lookup.definition}</p>
          )}

          <div className="flex items-center gap-1.5 pt-1">
            <button
              type="button"
              aria-label="Прослушать слово" onClick={() => speakWord(lookup.word)}
              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer transition"
            >
              🔊
            </button>
            <button
              type="button"
              disabled={lookup.loading || lookup.saved}
              onClick={handleSaveToDictionary}
              className={`flex-1 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                lookup.saved
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50'
              }`}
            >
              {lookup.saved ? '✓ В словаре' : '⭐ В словарь'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const BlockImage = ({ block, onEditMedia }) => {
  const [lightboxUrl, setLightboxUrl] = useState(null);

  useEffect(() => {
    if (!lightboxUrl) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setLightboxUrl(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxUrl]);

  const rawImages = Array.isArray(block.images) && block.images.length > 0
    ? block.images
    : (block.url ? [{ url: block.url, caption: block.caption || '' }] : []);

  const cleanImages = rawImages
    .map((img, i) => {
      if (typeof img === 'string') return { url: img.trim(), caption: block.caption || `Visual ${i + 1}` };
      if (img && typeof img === 'object' && img.url) return { url: String(img.url).trim(), caption: img.caption || block.caption || `Visual ${i + 1}` };
      return null;
    })
    .filter(img => Boolean(img && img.url));

  if (cleanImages.length === 0) return null;

  const { fit, size } = imagePresentation(block);

  const fallbackSvg = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAlIiBoZWlnaHQ9IjEwMCUiPjxyZWN0IHdpZHRoPSIxMDAlIiBoZWlnaHQ9IjEwMCUiIGZpbGw9IiNlMmU4ZjAiIC8+PHRleHQgeD0iNTAlIiB5PSI1MCUiIGZvbnQtZmFtaWx5PSJzYW5zLXNlcmlmIiBmb250LXNpemU9IjE0IiBmaWxsPSIjOTRhM2I4IiB0ZXh0LWFuY2hvcj0ibWlkZGxlIiBkeT0iLjNlbSI+SW1hZ2Ugbm90IGF2YWlsYWJsZTwvdGV4dD48L3N2Zz4=';

  return (
    <div className="pe-image-gallery my-6 space-y-3 relative group w-full min-w-0" data-image-fit={fit} data-image-size={size}>
      {block.caption && <h4 className="font-bold text-slate-800 text-base leading-snug">{block.caption}</h4>}

      <div className="pe-image-grid" data-single={cleanImages.length === 1}>
        {cleanImages.map((img, idx) => (
          <div
            key={idx}
            role="button"
            tabIndex={0}
            aria-label={`Увеличить изображение: ${img.caption || idx + 1}`}
            onClick={() => setLightboxUrl(img.url)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setLightboxUrl(img.url);
              }
            }}
            className="pe-photo group relative overflow-hidden rounded-2xl border border-slate-200 shadow-xs bg-slate-100 cursor-pointer hover:shadow-md transition focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <img
              src={img.url}
              alt={img.caption || `Visual ${idx + 1}`}
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={(e) => {
                if (!e.target.dataset.failed) {
                  e.target.dataset.failed = 'true';
                  e.target.src = fallbackSvg;
                }
              }}
              className="pe-photo-media"
            />
            {img.caption && (
              <div className="pe-photo-caption p-2.5 bg-white/95 backdrop-blur-xs text-xs font-semibold text-slate-700 text-center border-t border-slate-100">
                {img.caption}
              </div>
            )}
          </div>
        ))}
      </div>

      {onEditMedia && (
        <button
          type="button"
          onClick={() => onEditMedia(block.id, 'url', cleanImages[0]?.url || block.url)}
          className="mt-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold px-3 py-1.5 rounded-xl border border-slate-200 transition cursor-pointer"
        >
          🔗 Изменить ссылку на фото
        </button>
      )}

      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 bg-slate-900/80 backdrop-blur-xs z-50 flex items-center justify-center p-4 cursor-pointer"
        >
          <div className="relative max-w-4xl max-h-[90vh]">
            <img
              src={lightboxUrl}
              alt={cleanImages.find(img => img.url === lightboxUrl)?.caption || "Увеличенная фотография"}
              referrerPolicy="no-referrer"
              onError={(e) => { e.target.src = fallbackSvg; }}
              className="max-w-full max-h-[85vh] rounded-2xl shadow-2xl object-contain"
            />
            <button
              type="button"
              aria-label="Закрыть увеличенное изображение"
              onClick={() => setLightboxUrl(null)}
              className="absolute top-2 right-2 bg-slate-900/80 hover:bg-slate-900 text-white w-8 h-8 rounded-full font-bold flex items-center justify-center cursor-pointer shadow-md"
            >
              ✕
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const BlockVideo = ({ block, onEditMedia }) => {
  const embedUrl = getYouTubeEmbedUrl(block.url);
  const isYouTube = embedUrl && embedUrl.includes('youtube.com/embed');

  return (
    <div className="my-6 relative group w-full min-w-0">
      {block.title && <h4 className="font-semibold text-lg text-slate-800 mb-3">{block.title}</h4>}
      <div className="pe-video aspect-video w-full rounded-2xl overflow-hidden bg-slate-900 shadow-md">
        {isYouTube ? (
          <iframe
            src={embedUrl}
            title={block.title || 'Lesson Video'}
            className="w-full h-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        ) : (
          <video controls className="w-full h-full"><source src={block.url} type="video/mp4" /></video>
        )}
      </div>
      {onEditMedia && (
        <button
          type="button"
          onClick={() => onEditMedia(block.id, 'url', block.url)}
          className="mt-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold px-3 py-1.5 rounded-xl border border-slate-200 transition cursor-pointer"
        >
          🔗 Изменить ссылку на видео
        </button>
      )}
    </div>
  );
};

const speeds = [0.75, 0.9, 1, 1.25];
export const listeningSpeed = value => speeds.includes(value) ? value : 1;

export const ListeningPlayer = ({ src, transport, speed, onSpeedChange }) => {
  const ref = useRef(null), isLong=transport===LONG_AUDIO_TRANSPORT;
  const [prepared,setPrepared]=useState(null),[loadProgress,setLoadProgress]=useState(0),[retry,setRetry]=useState(0);
  const [failed,setFailed]=useState(false);
  const playable=isLong?(prepared?.source===src?prepared.url:null):src;
  useEffect(()=>{
    if(!isLong)return;
    const controller=new AbortController();let active=true,objectUrl;
    setPrepared(null);setLoadProgress(0);setFailed(false);
    fetchLongWav(src,{signal:controller.signal,onProgress:({loaded,total})=>{if(active)setLoadProgress(Math.round(100*loaded/total));}})
      .then(blob=>{if(!active)return;objectUrl=URL.createObjectURL(blob);setPrepared({source:src,url:objectUrl});})
      .catch(()=>{if(active&&!controller.signal.aborted)setFailed(true);});
    return ()=>{active=false;controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[src,isLong,retry]);
  useEffect(() => {
    if(ref.current){ref.current.defaultPlaybackRate = speed;ref.current.playbackRate = speed;}
  }, [speed,playable]);
  return (
    <div className="space-y-2">
      {playable&&<audio ref={ref} controls preload="metadata" src={playable} className="w-full h-10"
        onRateChange={e => { if (e.currentTarget.playbackRate !== speed) onSpeedChange(e.currentTarget.playbackRate); }}
        onError={() => setFailed(true)} onCanPlay={() => setFailed(false)} />}
      {isLong&&!playable&&!failed&&<p role="status" className="text-sm text-indigo-800">Загружается полная запись… {loadProgress}%</p>}
      {failed && <p role="alert" className="text-sm text-red-700">Не удалось загрузить запись.</p>}
      <div className="pe-rates flex flex-wrap gap-2">
        {speeds.map(rate => (
          <button key={rate} type="button" aria-pressed={rate === speed}
            className={rate === speed ? 'rounded-lg px-3 py-1 bg-indigo-600 text-white' : 'rounded-lg px-3 py-1 bg-white'}
            onClick={() => onSpeedChange(rate)}>{rate}×</button>
        ))}
        <button type="button" className="text-sm font-bold text-indigo-700" disabled={isLong&&!playable&&!failed} onClick={() => {
          if(isLong&&(!playable||failed)){setRetry(v=>v+1);return;}
          if(!ref.current)return;
          if (failed) ref.current.load();
          ref.current.currentTime = 0;
          ref.current.play().catch(() => setFailed(true));
        }}>↻ {isLong&&failed?'Повторить загрузку':'Повторить'}</button>
      </div>
    </div>
  );
};

export const BlockAudio = ({ block = {}, onEditMedia }) => {
  const [showTranscript, setShowTranscript] = useState(false);
  const [speed, setSpeed] = useState(listeningSpeed(block.playbackSpeed));
  const tracks = Array.isArray(block.tracks) && block.tracks.length > 0 ? block.tracks : null;
  const deviceOnly=block.mode==='device_voice'&&!block.url&&!tracks?.some(t=>t.audioUrl);

  const speakTrack = (text) => {
    if ('speechSynthesis' in window && text) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = 0.94;
      window.speechSynthesis.speak(u);
    }
  };

  return (
    <div className="pe-task pe-audio bg-white p-5 sm:p-7 rounded-2xl border border-slate-200/80 shadow-xs space-y-5 w-full min-w-0">
      <div className="flex justify-between items-start gap-3">
        <div className="flex items-center gap-3.5">
          <div className="pe-audio-icon w-11 h-11 bg-indigo-50 border border-indigo-100 rounded-2xl flex items-center justify-center text-indigo-600 text-lg font-bold shrink-0">
            🎙️
          </div>
          <div>
            <span className="pe-kicker px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-bold text-[10px] uppercase tracking-wider inline-block mb-1">
              Listening Audio{tracks&&tracks.length>1?` (${tracks.length} дорожки)`:''}
            </span>
            <h4 className="font-extrabold text-base sm:text-lg text-slate-900 leading-snug">
              {block.title || 'Audio Episode'}
            </h4>
          </div>
        </div>

        {onEditMedia && (
          <button
            type="button"
            onClick={() => onEditMedia(block.id, 'url', block.url)}
            className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold px-3 py-1.5 rounded-xl border border-slate-200 cursor-pointer transition shrink-0"
          >
            🔗 Edit Audio
          </button>
        )}
      </div>

      {deviceOnly ? <DeviceVoiceControl text={block.transcript||''} speed={speed}/> : tracks ? (
        <div className="space-y-3.5">
          {tracks.map((t) => (
            <div key={t.id} className="pe-track bg-slate-50/80 p-4 rounded-xl border border-slate-200/80 space-y-2.5">
              <div className="flex justify-between items-center gap-2">
                <span className="text-xs font-extrabold text-indigo-900">{t.title}</span>
                {!t.audioUrl && t.text && (block.mode==='device_voice'?<DeviceVoiceControl text={t.text} speed={speed}/>:
                  <button
                    type="button"
                    onClick={() => speakTrack(t.text)}
                    className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold cursor-pointer transition"
                  >
                    🔊 Голос устройства
                  </button>
                )}
              </div>

              {t.audioUrl && (
                <ListeningPlayer speed={speed} onSpeedChange={setSpeed} key={t.audioUrl} src={t.audioUrl} transport={t.audioTransport} />
              )}

              {t.text && <details className="text-sm leading-relaxed text-slate-700">
                <summary className="cursor-pointer font-semibold text-indigo-700">Транскрипт</summary>
                <p className="mt-2 whitespace-pre-wrap">{t.text}</p>
              </details>}
            </div>
          ))}
        </div>
      ) : block.url ? (
        <div className="pe-track space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
          <ListeningPlayer speed={speed} onSpeedChange={setSpeed} key={block.url} src={block.url} />
        </div>
      ) : (
        <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-500 italic">
          Аудио еще не сгенерировано.
        </div>
      )}

      {!tracks && block.transcript && (
        <div className="pt-1">
          <button
            type="button"
            aria-expanded={showTranscript} onClick={() => setShowTranscript(!showTranscript)}
            className="text-xs font-bold text-indigo-600 hover:text-indigo-700 transition flex items-center gap-1.5 cursor-pointer select-none"
          >
            <span>{showTranscript ? '▲ Скрыть транскрипт' : '▼ Показать транскрипт'}</span>
          </button>

          {showTranscript && (
            <div className="mt-3 p-4 bg-slate-50 rounded-xl text-xs sm:text-sm text-slate-800 whitespace-pre-line border border-slate-200 leading-relaxed">
              {block.transcript}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const BlockGrammarCard = ({ block }) => (
  <section className="bg-emerald-50/80 border border-emerald-200 p-5 sm:p-6 rounded-2xl space-y-4 w-full min-w-0 break-words">
    <div>
      <p className="text-xs font-semibold text-teal-700 mb-1">Grammar Bank</p>
      <h3 className="text-xl font-bold tracking-tight text-slate-900">{block.title}</h3>
    </div>
    {block.formula && <p className="p-3 bg-white/70 rounded-xl text-teal-950 font-semibold whitespace-pre-line"><Inline text={block.formula}/></p>}
    {block.explanation && <p className="text-slate-700 leading-relaxed whitespace-pre-line"><Inline text={block.explanation}/></p>}
    {Array.isArray(block.examples) && <ul className="divide-y divide-slate-100">
      {block.examples.flatMap(ex=>String(ex).split(/\s*•\s*/)).filter(Boolean).map((ex,idx)=>
        <li key={idx} className="py-2 leading-relaxed text-slate-800 whitespace-pre-line"><Inline text={ex}/></li>)}
    </ul>}
  </section>
);
