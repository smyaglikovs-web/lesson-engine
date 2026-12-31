import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Check, ChevronRight, CircleCheck, Headphones, Layers, ListChecks, MessageSquare, PenLine, RotateCcw, Volume2, X } from 'lucide-react';
import { answerVocabQuestion, createVocabSession, currentVocabQuestion, describePracticePack, nextVocabRound, reviewVocabMistakes, vocabSessionSummary } from '../utils/vocabPractice.js';
import { useFeedback } from './ui/FeedbackProvider.jsx';
import './vocabulary-paper.css';
import './vocab-practice-studio.css';

const MODE_INFO = {
  recognize: { label: 'Узнать слово', instruction: 'Выберите подходящее значение.', icon: ListChecks, tone: 'lavender' },
  listen: { label: 'Услышать', instruction: 'Прослушайте слово и выберите написание.', icon: Headphones, tone: 'peach' },
  recall: { label: 'Вспомнить', instruction: 'Напечатайте английское слово или выражение.', icon: Layers, tone: 'yellow' },
  write: { label: 'Написать на слух', instruction: 'Прослушайте и напишите слово или выражение.', icon: PenLine, tone: 'blue' },
  context: { label: 'В контексте', instruction: 'Напишите именно изученное слово в пропуске, не любой синоним.', icon: MessageSquare, tone: 'mint' },
};

function localEnglishVoice(synth) {
  const voices = synth?.getVoices?.() || [];
  return voices.find(v => v.localService === true && /^en[-_]US$/i.test(v.lang)) || voices.find(v => v.localService === true && /^en(?:[-_]|$)/i.test(v.lang)) || null;
}
function useLocalSpeech(questionId) {
  const [voice, setVoice] = useState(null);
  const [phase, setPhase] = useState('idle');
  const [error, setError] = useState('');
  const utterance = useRef(null);
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
  const stop = () => { if (utterance.current) { utterance.current = null; synth?.cancel(); } setPhase('idle'); };
  useEffect(() => {
    const refresh = () => setVoice(localEnglishVoice(synth)); refresh();
    synth?.addEventListener?.('voiceschanged', refresh);
    return () => { synth?.removeEventListener?.('voiceschanged', refresh); if (utterance.current) { utterance.current = null; synth?.cancel(); } };
  }, [synth]);
  useEffect(() => { stop(); setError(''); }, [questionId]);
  function speak(text, onHeard, onFailed) {
    const current = localEnglishVoice(synth);
    if (!current || typeof window.SpeechSynthesisUtterance !== 'function') { setVoice(current); setError('Локальный английский голос не найден.'); onFailed?.(); return; }
    if (phase === 'playing') { stop(); return; }
    try {
      setError(''); synth.cancel();
      const next = new window.SpeechSynthesisUtterance(text); next.voice = current; next.lang = current.lang; next.rate = 0.9;
      utterance.current = next; setPhase('playing');
      next.onstart = () => { if (utterance.current === next) onHeard?.(); };
      next.onend = () => { if (utterance.current === next) { utterance.current = null; setPhase('idle'); onHeard?.(); } };
      next.onerror = () => { if (utterance.current === next) { utterance.current = null; setPhase('idle'); setError('Не удалось воспроизвести локальный голос.'); onFailed?.(); } };
      synth.speak(next);
    } catch { stop(); setError('Не удалось запустить локальный голос.'); onFailed?.(); }
  }
  return { available: Boolean(voice && typeof window.SpeechSynthesisUtterance === 'function'), phase, error, speak, stop };
}

function PracticeExit({ onClick }) {
  return <button type="button" className="vs-exit" onClick={onClick}><ArrowLeft size={18} aria-hidden="true"/> Выйти из практики</button>;
}

function MistakeList({ words }) {
  if (!words.length) return null;
  return <div className="vs-review-list"><h3>Слова, которые стоит повторить</h3><ul>{words.map(item => <li key={item.id}><div><strong>{item.word}</strong>{item.translation && <span>{item.translation}</span>}</div><span className={item.needsReview ? 'vs-miss-tag' : 'vs-corrected-tag'}>{item.needsReview ? `Ошибок: ${item.misses}` : 'Исправлено в сессии'}</span></li>)}</ul></div>;
}

export const VocabPracticeView = ({ title = 'Vocabulary Trainer', level, words, onExit, sessionKey }) => {
  const { confirm } = useFeedback();
  const [session, setSession] = useState(null);
  const [preset, setPreset] = useState('quick');
  const pack = useMemo(() => describePracticePack(words), [words]);
  const [answer, setAnswer] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [error, setError] = useState('');
  const [hasHeard, setHasHeard] = useState(false);
  const answering = useRef(false);
  const questionRef = useRef(null);
  const feedbackRef = useRef(null);
  const summaryRef = useRef(null);
  const question = useMemo(() => session ? currentVocabQuestion(session) : null, [session]);
  const stats = useMemo(() => session ? vocabSessionSummary(session) : null, [session]);
  const shown = feedback?.question || question;
  const speech = useLocalSpeech(feedback ? '' : question?.id);
  const mode = shown ? MODE_INFO[shown.mode] : null;
  const audioModes = ['listen', 'write'].filter(key => speech.available && pack.modeCounts?.[key]);
  const quickTextModes = ['recognize', 'recall'].filter(key => pack.modeCounts?.[key]);
  const quickModes = quickTextModes.length ? quickTextModes : pack.modeCounts?.context ? ['context'] : audioModes;
  const fullModes = Object.keys(MODE_INFO).filter(key => pack.modeCounts?.[key] && (!['listen','write'].includes(key) || speech.available));
  const selectedModes = preset === 'audio' ? audioModes : preset === 'full' ? fullModes : quickModes;
  const hasAudio = Boolean(question?.audioText);
  const readyToAnswer = !feedback && Boolean(question) && Boolean(answer.trim()) && (!hasAudio || hasHeard);
  const unresolved = stats?.mistakeWords.filter(item => item.needsReview) || [];
  const finished = Boolean(stats?.completed && !feedback);

  // A new question never inherits the previous answer. Audio is opt-in and
  // stopping a question cancels any in-flight local speech.
  useEffect(() => { if (!feedback) { setAnswer(''); setHasHeard(false); setError(''); } }, [question?.id, feedback]);
  useEffect(() => {
    const target = feedback ? feedbackRef.current : finished ? summaryRef.current : questionRef.current;
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }, [feedback, question?.id, finished]);

  function begin() {
    if (!selectedModes.length) return;
    try { setSession(createVocabSession(words, { roundSize: 10, modes: selectedModes })); setError(''); }
    catch (e) { setError(e.message || 'Не удалось подготовить раунд.'); }
  }
  async function exit() {
    if (session?.attempts?.length && !finished && !(await confirm({ title: 'Выйти из тренировки?', message: 'Эта личная сессия не отправляется преподавателю. При выходе ответы и повторения текущей сессии не сохранятся.', confirmText: 'Выйти', cancelText: 'Продолжить' }))) return;
    speech.stop(); onExit?.();
  }
  function playQuestion() {
    if (!question?.audioText || !speech.available) return;
    speech.speak(question.audioText, () => setHasHeard(true), () => setHasHeard(false));
  }
  function submit({ revealed = false, skipped = false } = {}) {
    if (answering.current || feedback || !session || !question || (!revealed && !skipped && !readyToAnswer)) return;
    answering.current = true;
    try {
      speech.stop();
      const result = answerVocabQuestion(session, { questionId: question.id, answer, revealed, skipped });
      setSession(result.session); setFeedback({ question, result: result.result, answer }); setError('');
    } catch (e) { setError(e.message || 'Не удалось проверить ответ.'); }
    finally { answering.current = false; }
  }
  function advance() { speech.stop(); setFeedback(null); setHasHeard(false); setAnswer(''); setError(''); }
  function switchRound(kind) {
    if (!session || !finished) return;
    const next = kind === 'review' ? reviewVocabMistakes(session) : nextVocabRound(session);
    if (!next) return;
    speech.stop(); setSession(next); setFeedback(null); setAnswer(''); setError(''); setHasHeard(false);
  }

  if (!pack.wordCount) return <section className="vp-root vs-root vs-student"><PracticeExit onClick={exit}/><div className="vs-sheet vs-empty-practice"><BookOpen size={32} aria-hidden="true"/><h1>Пока нет слов для практики</h1><p>Проверьте список или вернитесь к словарю. Ничего не отправлялось.</p><button className="vp-primary" type="button" onClick={exit}>Вернуться <ArrowRight size={18}/></button></div></section>;

  if (!session) return <section className="vp-root vs-root vs-student" aria-labelledby="practice-start-title">
    <header className="vs-practice-top"><PracticeExit onClick={exit}/><div className="vs-session-note"><span/> Личная сессия · без отправки ответов</div></header>
    <header className="vs-start-hero vs-sheet"><div><p className="vs-eyebrow"><span/> Практика слов / {level || 'CEFR'}</p><h1 id="practice-start-title">{title}</h1><p>Выберите темп. Не нужно проходить весь набор сразу — после каждого раунда можно остановиться или повторить сложные слова.</p></div><div className="vs-start-count"><strong>{pack.wordCount}</strong><span>слов · {pack.roundCount} раундов</span></div></header>
    <section className="vs-sheet vs-start-options" aria-labelledby="practice-pace-label"><h2 id="practice-pace-label">Как будем практиковаться?</h2><div className="vs-pace-grid" role="group" aria-label="Режим тренировки">{[
      { id:'quick', title:'Быстрый раунд', description:quickTextModes.length?'Узнать и вспомнить перевод. Короткий темп.':pack.modeCounts?.context?'Пропуски в примерах.':'Доступные упражнения на слух.', modes:quickModes, icon:Layers, tone:'yellow' },
      { id:'full', title:'Развёрнутая практика', description:'Все доступные режимы: значения, написание, контекст и звук.', modes:fullModes, icon:BookOpen, tone:'lavender' },
      { id:'audio', title:'На слух', description:speech.available?'Узнать написание и напечатать слово после локальной озвучки.':'Нужен локальный английский голос устройства.', modes:audioModes, icon:Headphones, tone:'peach' },
    ].map(({id,title:label,description,modes,icon:Icon,tone})=><button type="button" key={id} className="vs-pace-card" data-tone={tone} aria-pressed={preset===id} disabled={!modes.length} onClick={()=>setPreset(id)}><span className="vs-mode-icon"><Icon size={23} aria-hidden="true"/></span><strong>{label}</strong><small>{description}</small><span className="vs-pace-count">{modes.length ? `До ${Math.min(10,pack.wordCount)*modes.length} проверок в раунде` : 'Недоступно'}</span></button>)}</div>
      {!speech.available && <p className="vs-alert">Локальный английский голос не найден. Режимы на слух недоступны на этом устройстве; текстовые упражнения остаются доступными.{pack.bareCount ? ` Слов без перевода: ${pack.bareCount}. Для них можно использовать контекст, если есть подходящий пример, или озвучку на другом устройстве.` : ''}</p>}
      {preset==='quick'&&quickTextModes.length>0&&pack.bareCount>0&&<p className="vs-help">Быстрый раунд использует переведённые слова. Для других подходящих слов выберите развёрнутую практику или аудирование.</p>}
      <div className="vs-start-actions"><div><strong>Раунд из 10 слов</strong><p>Последняя группа может быть короче; число заданий зависит от материала.</p></div><button type="button" className="vp-primary" disabled={!selectedModes.length} onClick={begin}>Начать раунд <ArrowRight size={19}/></button></div>{error&&<p role="alert" className="vs-alert vs-alert--error">{error}</p>}
    </section><footer className="vs-practice-footer">Личная практика · ответы не сохраняются после выхода и не отправляются преподавателю.</footer>
  </section>;

  const percent = stats.total ? Math.round(stats.answered * 100 / stats.total) : 0;
  return <section className="vp-root vs-root vs-student" aria-labelledby="practice-title">
    <header className="vs-practice-top"><PracticeExit onClick={exit}/><div className="vs-session-note"><span/> Личная сессия · без отправки ответов</div></header>
    <div className="vs-practice-heading"><div><p className="vs-eyebrow"><span/> Практика слов / {level || 'CEFR'}</p><h1 id="practice-title">{title}</h1></div><div className="vs-round-chip"><strong>{stats.roundNumber}<span>/{stats.roundCount}</span></strong><small>{stats.isReview ? 'Повторение' : 'Раунд'}</small></div></div>
    <div className="vs-practice-grid">
      <div className="vs-practice-main">
        {!finished && shown && mode ? <article className="vs-question-card vs-sheet" data-tone={mode.tone} aria-labelledby="question-heading" ref={questionRef} tabIndex={-1}>
          <div className="vs-question-meta"><span className="vs-question-type"><mode.icon size={20} aria-hidden="true"/> {mode.label}</span><span>{stats.isReview ? 'Повторение' : `Раунд ${stats.roundNumber}/${stats.roundCount}`} · {shown.retry ? 'Повторение слова' : `Вопрос ${feedback ? stats.answered : stats.answered + 1} / ${stats.total}`}</span></div>
          <div className="vs-question-content">
            <p className="vs-question-instruction">{mode.instruction}</p>
            {shown.context ? <h2 id="question-heading" className="vs-context-question">{shown.context.before}<span className="vs-context-gap" aria-label="Пропуск">_______</span>{shown.context.after}</h2> : shown.audioText ? <h2 id="question-heading" className="vs-listen-title">Внимательно послушайте.</h2> : <h2 id="question-heading">{shown.prompt}</h2>}
          </div>
          {!feedback && <form className="vs-answer-form" onSubmit={e => { e.preventDefault(); submit(); }}>
            {hasAudio && <div className="vs-listen-control"><button type="button" className="vs-listen-button" disabled={!speech.available} onClick={playQuestion}><Volume2 size={26} aria-hidden="true"/><span>{speech.phase === 'playing' ? 'Остановить' : hasHeard ? 'Прослушать ещё раз' : 'Прослушать слово'}</span></button><div><strong>Локальный голос устройства</strong><small>{speech.available ? 'Звук воспроизводится только по нажатию.' : 'Локальный английский голос недоступен. Можно пропустить аудиозадание без оценки.'}</small></div>{speech.error && <p role="alert" className="vs-alert vs-alert--error">{speech.error}</p>}</div>}
            {question.options ? <fieldset className="vs-option-grid" aria-label="Варианты ответа" disabled={hasAudio && !hasHeard}>
              {question.options.map((option, i) => <label className="vs-option" key={option.id} data-selected={answer === option.id}><input type="radio" name={`choice-${question.id}`} value={option.id} checked={answer === option.id} onChange={() => setAnswer(option.id)}/><span className="vs-option-letter" aria-hidden="true">{String.fromCharCode(65 + i)}</span><strong>{option.label}</strong><span className="vs-option-check" aria-hidden="true">{answer === option.id && <Check size={17}/>}</span></label>)}
            </fieldset> : <label className="vs-answer-label" htmlFor="vocab-practice-answer">Ваш ответ<input id="vocab-practice-answer" value={answer} maxLength={1000} disabled={hasAudio && !hasHeard} onChange={e => setAnswer(e.target.value)} placeholder="Напишите слово или выражение" autoComplete="off" autoCapitalize="none" spellCheck={false}/></label>}
            {error && <p role="alert" className="vs-alert vs-alert--error">{error}</p>}
            <div className="vs-question-actions"><button className="vp-primary" type="submit" disabled={!readyToAnswer}>Проверить ответ <ArrowRight size={19}/></button><button type="button" className="vp-secondary" disabled={hasAudio && !hasHeard} onClick={() => submit({ revealed: true })}>Показать ответ</button><button type="button" className="vp-plain" onClick={() => submit({ skipped: true })}>Пропустить без оценки</button></div>
          </form>}
          {feedback && <div className="vs-feedback" ref={feedbackRef} tabIndex={-1} data-result={feedback.result.correct === null ? 'skipped' : feedback.result.correct ? 'correct' : 'incorrect'} role="status" aria-live="polite">
            <div className="vs-feedback-top"><span className="vs-feedback-mark">{feedback.result.correct === true ? <Check size={26}/> : feedback.result.correct === false ? <RotateCcw size={23}/> : <ChevronRight size={24}/>}</span><div><h3>{feedback.result.correct === true ? 'Верно.' : feedback.result.correct === null ? 'Пропущено без оценки.' : feedback.result.revealed ? 'Вот правильный вариант.' : 'Стоит повторить.'}</h3><p>{feedback.result.willRetry ? 'Это слово встретится ещё раз после других заданий.' : feedback.result.correct === false ? 'Слово добавлено в список повторения этой сессии.' : feedback.result.correct === true ? 'Ответ совпал с ключом упражнения.' : 'Этот вопрос не включён в точность ответов.'}</p></div></div>
            <div className="vs-feedback-word"><strong>{feedback.result.word}</strong>{feedback.result.translation && <span>{feedback.result.translation}</span>}{feedback.result.example && <p>{feedback.result.example}</p>}</div>
            {feedback.result.correct !== true && feedback.result.expected?.length > 0 && <p className="vs-expected">Правильный вариант: <strong>{feedback.result.expected.join(' / ')}</strong></p>}
            <button type="button" className="vp-primary vs-next" onClick={advance}>{stats.completed ? 'К итогам раунда' : 'Следующее задание'} <ArrowRight size={19}/></button>
          </div>}
        </article> : <section className="vs-sheet vs-round-summary" aria-labelledby="round-summary-heading" ref={summaryRef} tabIndex={-1}>
          <div className="vs-summary-top"><span className="vs-summary-icon"><CircleCheck size={31} strokeWidth={1.7} aria-hidden="true"/></span><div><p className="vs-eyebrow">{stats.isReview ? 'Повторение завершено' : 'Итоги раунда'}</p><h2 id="round-summary-heading">{stats.answered ? 'Раунд завершён.' : 'Нет подходящих заданий.'}</h2><p>{stats.answered ? 'Это результаты текущего прохождения, не оценка владения языком.' : 'Добавьте переводы, примеры или включите локальный голос для других упражнений.'}</p></div></div>
          <div className="vs-summary-metrics"><div data-tone="mint"><strong>{stats.isReview ? stats.reviewCorrect : stats.correct}</strong><span>верно</span></div><div data-tone="peach"><strong>{stats.isReview ? stats.reviewIncorrect : stats.incorrect}</strong><span>нужно повторить</span></div><div data-tone="lavender"><strong>{stats.isReview ? stats.reviewSkipped : stats.skipped}</strong><span>пропущено</span></div></div>
          {!stats.isReview && stats.retryCount > 0 && <p className="vs-help">Дополнительных попыток: {stats.retryCount}. Из них верных: {stats.reviewCorrect}. Они не меняют точность с первой попытки.</p>}
          <MistakeList words={stats.mistakeWords}/>
          <div className="vs-round-actions">{unresolved.length > 0 && <button type="button" className="vp-primary" onClick={() => switchRound('review')}><RotateCcw size={19}/> Повторить сложные слова ({unresolved.length})</button>}{stats.hasNextRound && <button type="button" className={unresolved.length ? 'vp-secondary' : 'vp-primary'} onClick={() => switchRound('next')}>Следующий раунд <ArrowRight size={19}/></button>}<button type="button" className="vp-secondary" onClick={exit}>Завершить практику <ArrowLeft size={17}/></button></div>
        </section>}
      </div>
      <aside className="vs-practice-aside" aria-labelledby="progress-heading">
        <section className="vs-sheet vs-progress-card"><span className="vs-mini-tag">Ваш маршрут</span><h2 id="progress-heading">{stats.isReview ? 'Повторение' : 'Раунд'} {stats.roundNumber}</h2><div className="vs-progress-track" role="progressbar" aria-label="Прогресс раунда" aria-valuemin={0} aria-valuemax={Math.max(1, stats.total)} aria-valuenow={stats.answered}><span style={{width: `${percent}%`}}/></div><p><strong>{stats.answered}</strong> / {stats.total} заданий · {stats.uniqueWords} слов</p><p className="vs-help">План может меняться: ошибочное слово повторяется после других.</p></section>
        <section className="vs-sheet vs-session-stats" aria-label="Фактические результаты раунда"><div><span>{stats.isReview ? 'В повторении' : 'С первой попытки'}</span><strong>{stats.isReview ? stats.reviewCorrect : stats.correct}</strong><small>верных ответов</small></div><div><span>Повторить</span><strong>{unresolved.length}</strong><small>слов с ошибками</small></div><div><span>Пропущено</span><strong>{stats.isReview ? stats.reviewSkipped : stats.skipped}</strong><small>без оценки</small></div></section>
        <section className="vs-aside-note"><span aria-hidden="true">Aa.</span><p>Ошибки — часть практики. Сравните ответ с ключом и возвращайтесь к трудным словам. Результаты этой вкладки не являются отметкой учителя.</p></section>
      </aside>
    </div>
    <footer className="vs-practice-footer">Личная практика · ответы не сохраняются после выхода и не отправляются преподавателю.</footer>
  </section>;
};
