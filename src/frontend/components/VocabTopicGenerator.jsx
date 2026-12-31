import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, Sparkles, Square, WandSparkles } from 'lucide-react';
import { apiFetch } from '../utils/api.js';
import { TOPIC_COUNTS, TOPIC_BATCH_SIZE, topicRequestCount, generateTopicBatches, planTopicAppend } from '../utils/vocabTopic.js';
import { vocabProviderLabel, vocabProviderChain, vocabAttemptLimit } from '../utils/vocabProviders.js';

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const requestPhrase = n => n === 1 ? '1 бесплатного запроса' : `${n} бесплатных запросов`;
const waitLabel = seconds => { if(seconds < 60) return `${seconds} сек.`; const minutes = Math.ceil(seconds/60); return minutes < 60 ? `${minutes} мин.` : `${Math.floor(minutes/60)} ч. ${minutes%60 ? `${minutes%60} мин.` : ''}`.trim(); };

export function VocabTopicGenerator({ aiStatus, providers = [], disabled, currentLevel, draftExists, reviewedRows, canAppend, onReplace, onAppend, onBusyChange, onPreviewChange }) {
  const [topic, setTopic] = useState('');
  const [level, setLevel] = useState(currentLevel || 'B2');
  const [target, setTarget] = useState(20);
  const [consent, setConsent] = useState(false);
  const [preview, setPreview] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [message, setMessage] = useState('');
  const [routeTrace, setRouteTrace] = useState(null);
  const [error, setError] = useState('');
  const [applying, setApplying] = useState(false);
  const [retryUntil, setRetryUntil] = useState(0);
  const [now, setNow] = useState(Date.now);
  const active = useRef(null);
  const mounted = useRef(true);
  const applyBusy = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; active.current?.abort(); }; }, []);
  useEffect(() => { if (!retryUntil) return; const timer = setInterval(() => { const time = Date.now(); setNow(time); if (time >= retryUntil) setRetryUntil(0); }, 1000); return () => clearInterval(timer); }, [retryUntil]);
  const words = preview?.words || [];
  const withoutContextCount = words.filter(row => !row.example).length;
  const remainingRequests = topicRequestCount(target, words.length);
  const maxAttempts = vocabAttemptLimit(remainingRequests, providers.length);
  const providerChain = vocabProviderChain(providers);
  const providerCounts = preview?.providerCounts || {};
  const waitSeconds = Math.max(0, Math.ceil((retryUntil - now) / 1000));
  const canGenerate = !disabled && !generating && !applying && aiStatus === 'ready' && providers.length > 0 && topic.trim() && maxAttempts > 0 && !waitSeconds && consent;
  const lockParams = disabled || generating || applying || preview !== null;
  const append = planTopicAppend(reviewedRows || [], words);
  const appendAllowed = canAppend && level === currentLevel && append.fits && append.words.length > 0;

  function updateParam(setter, value) { setter(value); setConsent(false); setError(''); }
  function updatePreview(next) { setPreview(next); onPreviewChange?.(next?.words.length || 0); }
  function discard() {
    if (disabled || generating || applying) return;
    updatePreview(null); setConsent(false); setMessage(''); setError(''); setRouteTrace(null);
  }
  async function generate() {
    if (!canGenerate || active.current) return;
    const controller = new AbortController(); active.current = controller;
    let completed = words;
    let rejected = 0;
    let counts = {...providerCounts};
    const priorProviders = [...providers];
    const snapshot = { topic: topic.trim(), level, target };
    setGenerating(true); onBusyChange?.(true); setConsent(false); setError(''); setRetryUntil(0);
    setRouteTrace({ providerAttempts:0, maxProviderAttempts:maxAttempts, exhaustedProviders:[] });
    updatePreview({ ...snapshot, words: completed, providerCounts:counts });
    try {
      await generateTopicBatches({ ...snapshot, previous: completed, allowedProviders: priorProviders, maxRequests: remainingRequests, maxProviderAttempts: maxAttempts, signal: controller.signal,
        requestBatch: (body, signal) => apiFetch('/api/ai/vocab-generate', { method: 'POST', body: JSON.stringify(body), signal }),
        onRequest: (count, attempt, limit, route) => { if (mounted.current) { setRouteTrace(route); setMessage(`Пакет ${attempt} из ${limit}: до ${count} слов · ${vocabProviderChain(route.candidates)}`); } },
        onTrace: route => { if (mounted.current) setRouteTrace(route); },
        onBatch: (next, batch) => { completed = next; rejected += batch.rejectedCount; counts = {...counts,[batch.provider]:(counts[batch.provider]||0)+batch.acceptedCount}; if (mounted.current) updatePreview({ ...snapshot, words: next, providerCounts:counts }); },
      });
      if (mounted.current) {
        if (completed.length === target) setMessage(`Готово: ${completed.length} из ${target}. Проверьте предложения перед сохранением.`);
        else setMessage(`Получено ${completed.length} из ${target}. Не хватает ${target-completed.length}; достигнут разрешённый предел пакетов или обращений. ${rejected ? `Не принято позиций: ${rejected}. ` : ''}Можно перенести полученные слова или явно разрешить новые запросы.`);
      }
    } catch (err) {
      if (!mounted.current) return;
      setMessage(completed.length ? `Подтверждённый черновик: ${completed.length} из ${target}. Его можно использовать сейчас или продолжить позже.` : 'Список ещё не создан. Текущий материал не изменён.');
      if (controller.signal.aborted) setError('Генерация остановлена. Новых запросов не будет; текущий мог уже уйти в бесплатный сервис.');
      else if (err.status === 429) {
        const seconds = Number(err.data?.retryAfterSeconds);
        if (Number.isFinite(seconds) && seconds > 0) { const start = Date.now(); setNow(start); setRetryUntil(start + Math.min(Math.ceil(seconds), 86400) * 1000); }
        setError('Доступные бесплатные лимиты исчерпаны. Принятые пакеты сохранены в черновике. Платные сервисы не вызваны.');
      } else if (err.data?.code === 'invalid_vocab_batch') setError(`${err.message || 'Бесплатные сервисы не вернули ни одного пригодного слова.'} Работа остановлена; автоматического повтора не будет.`);
      else setError(err.message || 'Не удалось создать слова. Автоматического повтора не будет.');
    } finally {
      active.current = null;
      if (mounted.current) { setGenerating(false); onBusyChange?.(false); }
    }
  }
  async function apply(replace) {
    if (disabled || generating || applying || applyBusy.current || !words.length || (!replace && !appendAllowed)) return;
    applyBusy.current = true; setApplying(true);
    try {
      const accepted = await (replace ? onReplace({ topic: preview.topic, level: preview.level, words }) : onAppend(append.words));
      if (mounted.current && accepted) { updatePreview(null); setConsent(false); setMessage(''); setError(''); setRouteTrace(null); }
    } finally { applyBusy.current = false; if (mounted.current) setApplying(false); }
  }

  return <section className="vs-sheet vs-topic-generator" aria-labelledby="vocab-topic-heading">
    <div className="vs-topic-head"><div className="vs-topic-icon"><WandSparkles size={25} aria-hidden="true"/></div><div><p className="vs-eyebrow">AI / новый набор</p><h2 id="vocab-topic-heading">Создать набор по теме</h2><p>Задайте тему и уровень. Бесплатный ИИ предложит английские слова, русский перевод и примеры; вы проверите их и сами сохраните.</p></div><span className="vs-topic-badge">Только Free</span></div>
    <fieldset className="vs-topic-params" disabled={lockParams} aria-label="Параметры нового набора">
      <label htmlFor="vocab-generate-topic">Тема или ситуация<input id="vocab-generate-topic" maxLength={120} value={topic} onChange={e => updateParam(setTopic, e.target.value)} placeholder="Например, Small talk at work"/></label>
      <label htmlFor="vocab-generate-level">Уровень CEFR<select id="vocab-generate-level" value={level} onChange={e => updateParam(setLevel, e.target.value)}>{LEVELS.map(value => <option key={value}>{value}</option>)}</select></label>
      <fieldset className="vs-topic-quantity"><legend>Сколько слов</legend><div>{TOPIC_COUNTS.map(count => <label key={count} data-selected={target === count}><input type="radio" name="vocab-topic-count" value={count} checked={target === count} onChange={() => updateParam(setTarget, count)}/><span>{count}</span></label>)}</div></fieldset>
    </fieldset>
    {aiStatus !== 'ready' && <p className="vs-alert" role="status">{aiStatus === 'loading' ? 'Проверяем настройки бесплатных сервисов…' : 'Подтверждённые бесплатные сервисы недоступны. Ниже можно вставить свой список или собрать слова вручную.'}</p>}
    {aiStatus === 'ready' && providers.length > 0 && <div className="vs-provider-plan"><strong>{providerChain}</strong><span>{providers.length > 1 ? 'Автоматически переключаемся, если бесплатный сервис исчерпан или не ответил.' : 'Единственный подтверждённый бесплатный сервис в настройках.'} Лимиты проверяются при обращении; платные модели не используются.</span></div>}
    {remainingRequests > 0 && maxAttempts > 0 && !generating && <div className="vs-topic-consent"><label className="vs-consent"><input type="checkbox" checked={consent} disabled={disabled || applying || aiStatus !== 'ready' || !topic.trim() || Boolean(waitSeconds)} onChange={e => setConsent(e.target.checked)}/><span>Разрешаю до {requestPhrase(maxAttempts)}{providers.length > 1 ? ': ' : ' '}{providerChain} для этой темы. Отправляются только тема, уровень и уже предложенные ИИ слова; не вводите личные данные учеников.</span></label><p className="vs-help">{!topic.trim() && "Сначала укажите тему. "}До {remainingRequests} пакетов по {TOPIC_BATCH_SIZE} слов{providers.length > 1 ? ` и резерв до ${providers.length-1} обращений на переключение` : ''}. Принятые слова остаются в черновике; сверх разрешённого числа запросов не будет.</p></div>}
    <div className="vs-topic-actions">{(remainingRequests > 0 || generating) && <button type="button" className="vp-primary" disabled={!canGenerate} onClick={generate}><Sparkles size={18}/>{generating ? 'Создаём слова…' : words.length ? 'Продолжить генерацию' : 'Создать черновик слов'} <ArrowRight size={17}/></button>}{generating && <button type="button" className="vp-secondary" onClick={() => active.current?.abort()}><Square size={15}/> Остановить</button>}{!generating && preview && <button type="button" className="vp-plain" disabled={disabled || applying} onClick={discard}>{words.length ? 'Отбросить этот черновик' : 'Изменить параметры'}</button>}</div>
    {waitSeconds > 0 && <p className="vs-help">Следующий запрос можно разрешить через {waitLabel(waitSeconds)} Он не запустится автоматически.</p>}
    {preview && <div className="vs-topic-progress" role="status"><div><strong>{words.length} / {target}</strong><span>{message || 'Готовим черновик'}</span></div><progress aria-label="Получено слов" max={target} value={words.length}/></div>}
    {routeTrace && <div className="vs-provider-trace" role="status"><span>Бесплатных обращений: <strong>{routeTrace.providerAttempts} / {routeTrace.maxProviderAttempts}</strong></span>{routeTrace.provider && <span>Последний ответ: <strong>{vocabProviderLabel(routeTrace.provider)}</strong></span>}{routeTrace.exhaustedProviders?.length > 0 && <span>Пропускаем недоступные: <strong>{vocabProviderChain(routeTrace.exhaustedProviders)}</strong></span>}</div>}
    {error && <p role="alert" className="vs-alert vs-alert--error">{error}</p>}
    {words.length > 0 && <section className="vs-topic-preview" aria-labelledby="vocab-topic-preview-heading"><div className="vs-topic-preview-head"><div><h3 id="vocab-topic-preview-heading">Предложенные слова</h3><p>Это ещё не сохранённый набор. Прочитайте предложения, затем перенесите в редактируемую таблицу.</p></div><span>{words.length} · {level}</span></div>{Object.keys(providerCounts).length > 0 && <div className="vs-provider-results" aria-label="Источники слов">{Object.entries(providerCounts).map(([provider,count]) => <span key={provider}>{vocabProviderLabel(provider)} <strong>{count}</strong></span>)}</div>}<ol className="vs-topic-preview-list">{words.map((word, i) => <li key={word.word}><span>{String(i + 1).padStart(2, '0')}</span><div><strong>{word.word}</strong><small>{word.translation}</small><p>{word.example || <span className="vs-topic-missing-example">Нет подходящего примера · добавьте в таблице</span>}</p></div></li>)}</ol>{withoutContextCount > 0 && <p className="vs-alert" role="status">У {withoutContextCount} слов нет подтверждённого примера. Добавьте контекст вручную в таблице; до этого для них не создаются задания на пропуск в примере.</p>}<p className="vs-help">{draftExists ? 'Ваш исходный список и ручные правки пока не изменены.' : 'После переноса вы сможете изменить каждое слово, перевод и пример.'}</p><div className="vs-topic-actions">{!draftExists ? <button type="button" className="vp-primary" disabled={disabled || generating || applying} onClick={() => apply(true)}>Перенести {words.length} слов в таблицу <ArrowDown size={18}/></button> : <><button type="button" className="vp-secondary" disabled={disabled || generating || applying || !appendAllowed} onClick={() => apply(false)}>Добавить {append.words.length} новых слов</button><button type="button" className="vp-primary" disabled={disabled || generating || applying} onClick={() => apply(true)}>Заменить текущий черновик</button></>}</div>{draftExists && (!canAppend || level !== currentLevel || !append.fits || append.duplicateCount > 0) && <p className="vs-help">{!canAppend ? 'Для добавления сначала разберите исходник и завершите проверку таблицы. ' : level !== currentLevel ? 'Для добавления уровни текущего и нового набора должны совпадать. ' : !append.fits ? 'Добавление превысит 40 слов; уменьшите текущий список или замените черновик. ' : ''}{append.duplicateCount > 0 && `При добавлении пропускаются совпадающие английские слова: ${append.duplicateCount}.`}</p>}</section>}
  </section>;
}
