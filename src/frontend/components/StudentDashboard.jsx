import React, { useEffect, useState } from 'react';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Award, BookOpen, Check, ChevronRight, ClipboardList, Clock3, Home, LibraryBig, MessagesSquare, Radio, Sparkles } from 'lucide-react';
import { DictionaryView } from './DictionaryView.jsx';
import { apiFetch } from '../utils/api.js';
import { StudentAssignments,TelegramStudentLink } from './ManagedStudents.jsx';
import { AssignedVocabCollections } from './AssignedVocabCollections.jsx';
import './student-design.css';
import { StudentLessonBooking } from './LessonBooking.jsx';

// D1 returns UTC timestamps without an offset. Count practice on the learner's local day.
function submissionDate(raw) {
  if (!raw) return null;
  const stamp = String(raw).replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d(?:\.\d+)?)$/, '$1T$2Z');
  const date = new Date(stamp);
  return Number.isNaN(date.getTime()) ? null : date;
}

function resultOf(hw) {
  const total = Number(hw.total_questions);
  const score = Number(hw.score);
  return total > 0 && hw.score != null && Number.isFinite(score) && score >= 0 && score <= total
    ? Math.round(score / total * 100) : null;
}

// A submission's title is joined from the lesson. If the lesson was deleted,
// keep its submission visible without suggesting a replay of a missing lesson.
const canReplay = hw => Boolean(hw?.lesson_id && hw.lesson_title);

// Original paper collage: ruled notebook pages, cut-out headline, sticky note and ink doodles.
// Decorative lettering is not a lesson or an advertisement; it is hidden from assistive technology.
function ConversationArt() {
  return (
    <svg className="sd-hero-art" viewBox="0 0 300 308" aria-hidden="true" focusable="false">
      <g transform="translate(53 23) rotate(-8 94 124)">
        <path d="M8 3H190L187 252 174 247 164 255 149 250 137 256 124 250 114 254 98 248 84 255 71 249 57 254 43 247 30 254 14 248 5 253Z" fill="#171b30" opacity=".8" transform="translate(5 8)"/>
        <path d="M8 3H190L187 252 174 247 164 255 149 250 137 256 124 250 114 254 98 248 84 255 71 249 57 254 43 247 30 254 14 248 5 253Z" fill="#fff9e8" stroke="#171b30" strokeWidth="2"/>
        <g stroke="#c5cee9" strokeWidth="1.15">
          {[27,45,63,81,99,117,135,153,171,189,207,225,243].map(y => <path key={y} d={`M13 ${y}H181`}/>)}
        </g>
        <path d="M35 10V245" stroke="#ff6a58" strokeWidth="1.2"/>
        <g fill="#2338db" stroke="#b3bde0" strokeWidth=".7">
          {[22,49,76,103,130,157,184,211,238].map(y => <circle key={y} cx="14" cy={y} r="3.2"/>)}
        </g>
      </g>
      <g transform="translate(18 48) rotate(-10 116 62)">
        <path d="M3 9 224 3 230 22 222 40 228 60 222 81 231 102 216 123 126 116 106 151 97 120 4 120 0 101 7 80 0 59 6 37Z" fill="#171b30" transform="translate(4 5)"/>
        <path d="M3 9 224 3 230 22 222 40 228 60 222 81 231 102 216 123 126 116 106 151 97 120 4 120 0 101 7 80 0 59 6 37Z" fill="#f2cc67" stroke="#171b30" strokeWidth="2.1"/>
        <g fill="#171b30" opacity=".68"><path d="M20 26h127v6H20Z"/><path d="M20 106h75v2H20Zm145 0h44v2h-44Z"/></g>
        <text x="16" y="92" textLength="198" lengthAdjust="spacingAndGlyphs" fontFamily="Georgia, serif" fontSize="57" fontWeight="900" fill="#171b30">HELLO!</text>
        <path d="M22 98Q95 91 169 99" stroke="#ed826c" strokeWidth="4" fill="none" strokeLinecap="round"/>
        <g transform="translate(157 -7) rotate(9 28 11)">
          <path d="M0 1 54 0 56 23 0 22Z" fill="#c2b1ee" stroke="#171b30" strokeWidth="1.5"/>
          <path d="M12 5 10 18M25 5 23 18M38 5 36 18" stroke="#fff9e8" strokeWidth="1.4" opacity=".75"/>
        </g>
      </g>
      <g transform="translate(125 163) rotate(11 74 52)">
        <path d="M3 1 147 0 150 17 146 40 151 60 147 101 110 101 105 129 75 102 3 103 0 83 5 63 0 46Z" fill="#171b30" transform="translate(4 6)"/>
        <path d="M3 1 147 0 150 17 146 40 151 60 147 101 110 101 105 129 75 102 3 103 0 83 5 63 0 46Z" fill="#ed826c" stroke="#171b30" strokeWidth="2.2"/>
        <path d="M16 20 132 14 136 68 18 76Z" fill="#fff9e8" stroke="#171b30" strokeWidth="1.5"/>
        <text x="24" y="62" fontFamily="Georgia, serif" fontSize="46" fontWeight="700" fontStyle="italic" fill="#171b30">Hi!</text>
        <path d="M95 50q11-19 27-19M103 61q14-5 24-1M100 38q3-11 0-17" stroke="#2338db" strokeWidth="3.5" strokeLinecap="round" fill="none"/>
        <path d="M21 88q48-8 71-2" stroke="#171b30" strokeWidth="2.5" fill="none" strokeLinecap="round"/>
      </g>
      <g transform="translate(13 193) rotate(-14 42 39)">
        <path d="M0 1H80L78 80 69 75 62 81 52 77 44 82 32 76 22 80 13 76 2 82Z" fill="#171b30" transform="translate(4 5)"/>
        <path d="M0 1H80L78 80 69 75 62 81 52 77 44 82 32 76 22 80 13 76 2 82Z" fill="#a9c5a5" stroke="#171b30" strokeWidth="2"/>
        <text x="13" y="49" fontFamily="Georgia,serif" fontSize="40" fontWeight="700" fill="#171b30">Aa</text>
        <path d="M11 56q27-5 55 0M49 63l16 8m-11 0 12 0-4-10" stroke="#171b30" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
      </g>
      <g stroke="#fff9e8" fill="none" strokeWidth="3.2" strokeLinecap="round">
        <path d="M265 31v18m-9-9h18M10 151l3 11m-7-5 12-1M260 151l15-11m-13-4 4 17"/>
      </g>
      <path d="m257 45 4 15 14 4-14 4-4 15-4-15-14-4 14-4Z" fill="#c2b1ee" stroke="#171b30" strokeWidth="1.7" transform="translate(26 -5) scale(.8)"/>
    </svg>
  );
}

function PracticeWeek({ history }) {
  const submittedDays = new Set(history.map(h => submissionDate(h.created_at)?.toDateString()).filter(Boolean));
  const today = new Date();
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(today);
    date.setDate(today.getDate() + i - 6);
    return { date, active: submittedDays.has(date.toDateString()) };
  });
  const count = days.filter(d => d.active).length;
  return (
    <section className="sd-week" aria-labelledby="practice-title">
      <div className="sd-week-header">
        <div><p className="sd-kicker">Последние 7 дней</p><h2 id="practice-title">Ритм практики</h2></div>
        <div className="sd-week-number"><strong>{count}</strong><span> / 7</span></div>
      </div>
      <ol className="sd-practice-days">
        {days.map(({ date, active }, i) => <li key={date.toDateString()} data-active={active} data-today={i === 6}>
          <span className="sr-only">{date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}: {active ? 'есть работа' : 'нет работ'}{i === 6 ? ', сегодня' : ''}</span>
          <span aria-hidden="true">{date.toLocaleDateString('ru-RU', { weekday: 'short' })}</span>
          <div aria-hidden="true">{active ? <Check size={18} strokeWidth={3}/> : date.getDate()}</div>
        </li>)}
      </ol>
      <p className="sd-week-note">{count > 0 ? 'Отмечены дни, в которые ты сдал задание.' : 'Сдай задание, и появится первая отметка.'}</p>
    </section>
  );
}

function Metric({ color, icon: Icon, label, value, note }) {
  return (
    <article className={'sd-metric sd-metric--' + color}>
      <div className="sd-metric-top"><span>{label}</span><Icon size={22} aria-hidden="true"/></div>
      <strong className={typeof value === 'string' && value.length > 6 ? 'sd-metric-text' : ''}>{value}</strong>
      <p>{note}</p>
    </article>
  );
}

function Submission({ hw, onOpenLesson, index }) {
  const date = submissionDate(hw.created_at);
  const pct = resultOf(hw);
  return (
    <article className="sd-submission">
      <div className={'sd-work-mark sd-work-mark--' + (index % 3)} aria-hidden="true"><BookOpen size={22}/></div>
      <div className="sd-submission-main">
        <div className="sd-submission-meta">
          {hw.lesson_level && <span className="sd-level">{hw.lesson_level}</span>}
          {date && <time dateTime={date.toISOString()}> {date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' })}</time>}
        </div>
        <h3>{hw.lesson_title || 'Урок'}</h3>
        {pct !== null
          ? <div className="sd-work-result"><div className="sd-result-track" aria-hidden="true"><span style={{ width: pct + '%' }}/></div><strong>{hw.score} / {hw.total_questions} · {pct}%</strong></div>
          : <p className="sd-work-pending"><Clock3 size={15} aria-hidden="true"/> На проверке</p>}
        {canReplay(hw) && <button type="button" className="sd-repeat" onClick={() => onOpenLesson(hw.lesson_id)}>Повторить урок <ArrowUpRight size={16} aria-hidden="true"/></button>}
      </div>
    </article>
  );
}

export const StudentDashboard = ({ user, onOpenLesson, onJoinRoom, onLaunchVocabTrainer, onOpenAssignment }) => {
  const [tab, setTab] = useState('dashboard');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [historyState, setHistoryState] = useState({ owner: null, status: 'loading', rows: [] });
  const [attempt, setAttempt] = useState(0);
  const studentName = user?.name || 'Ученик';
  const studentId = user?.id;
  // Even between a render and its effect, a different user's history must not be visible.
  const historyVisible = historyState.owner === studentId;
  const history = historyVisible ? historyState.rows : [];
  const loading = !historyVisible || historyState.status === 'loading';
  const loadError = historyVisible && historyState.status === 'error';

  useEffect(() => {
    let current = true;
    setHistoryState({ owner: studentId, status: 'loading', rows: [] });
    apiFetch('/api/student/history')
      .then(data => {
        if (!Array.isArray(data)) throw new Error('Invalid history response');
        if (current) setHistoryState({ owner: studentId, status: 'ready', rows: data });
      })
      .catch(() => { if (current) setHistoryState({ owner: studentId, status: 'error', rows: [] }); });
    return () => { current = false; };
  }, [studentId, attempt]);

  const handleJoinByCode = e => {
    e.preventDefault();
    let cleanId = roomCodeInput.trim();
    if (!cleanId) return;
    if (cleanId.includes('room=')) {
      try { cleanId = new URL(cleanId, window.location.origin).searchParams.get('room') || cleanId; } catch {}
    }
    onJoinRoom?.(cleanId);
  };

  const graded = history.filter(h => resultOf(h) !== null);
  const avg = graded.length ? Math.round(graded.reduce((acc,h) => acc + Number(h.score) / Number(h.total_questions) * 100, 0) / graded.length) : null;
  const latest = history.find(canReplay);
  const tabs = [
    { id: 'dashboard', label: 'Обзор', icon: Home },
    ...(user?.managedStudent?[{id:'assignments',label:'Задания',icon:ClipboardList}]:[]),
    { id: 'history', label: user?.managedStudent?'Работы':'Мои работы', icon: BookOpen },
    { id: 'dictionary', label: 'Словарь', icon: LibraryBig },
  ];
  return (
    <div className="sd-dashboard">
      <div className="sd-top">
        <p className="sd-page-label"><span aria-hidden="true"/> Моё учебное пространство</p>
        <div role="group" aria-label="Раздел кабинета" className="sd-tabs" data-managed={Boolean(user?.managedStudent)}>
          {tabs.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>
              <Icon size={17} aria-hidden="true"/><span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {tab === 'dashboard' && <div className="sd-bento-top">
        <section className="sd-hero" aria-labelledby="sd-welcome">
          <div className="sd-hero-copy">
            <p className="sd-hero-label"><Sparkles size={16} aria-hidden="true"/> Каждый день — новый разговор</p>
            <h1 id="sd-welcome">Твой язык.<br/><span className="sd-hero-underlined">Твой темп.</span></h1>
            <p className="sd-hero-greeting">Привет, <strong>{studentName}</strong>!</p>
            <p className="sd-hero-description">Повторяй уроки, практикуй слова и говори увереннее.</p>
            <button type="button" className="sd-hero-action" onClick={() => latest ? onOpenLesson(latest.lesson_id) : setTab('dictionary')}>
              {latest ? 'Повторить последний урок' : 'Тренировать слова'} <ArrowRight size={19} aria-hidden="true"/>
            </button>
            {latest && <p className="sd-hero-recent" title={latest.lesson_title}>Продолжить: {latest.lesson_title}</p>}
          </div>
          <ConversationArt/>
        </section>

        <section className="sd-join" aria-labelledby="join-heading">
          <div className="sd-join-top">
            <span className="sd-live-label"><Radio size={16} aria-hidden="true"/> Занятие 1 на 1</span>
            <span className="sd-join-symbol" aria-hidden="true"><MessagesSquare size={28} strokeWidth={1.8}/></span>
          </div>
          <h2 id="join-heading">Войти <br/>в класс</h2>
          <p>Получил приглашение от преподавателя? Время встретиться.</p>
          <form onSubmit={handleJoinByCode}>
            <label htmlFor="student-room-code">Код или ссылка от учителя</label>
            <input id="student-room-code" type="text" value={roomCodeInput}
              onChange={e => setRoomCodeInput(e.target.value)} placeholder="Вставь приглашение"
              autoCapitalize="none" spellCheck={false} autoComplete="off"/>
            <button type="submit" className="sd-join-action" disabled={!roomCodeInput.trim()}>Присоединиться <ArrowRight size={18} aria-hidden="true"/></button>
          </form>
        </section>
      </div>}

      {tab==='dashboard'&&user?.managedStudent&&<StudentLessonBooking key={studentId}/>}
      {(tab === 'dashboard'||tab==='assignments') && user?.managedStudent && <StudentAssignments studentId={studentId} onOpenAssignment={onOpenAssignment}/>}
      {tab==='dashboard'&&user?.managedStudent&&user?.telegramEnabled&&<><AssignedVocabCollections key={studentId} studentId={studentId}/><TelegramStudentLink studentId={studentId} telegramOrigin={user?.telegramOrigin===true}/></>}
      {tab==='assignments'?null:tab === 'dictionary'
        ? <section className="sd-dictionary"><DictionaryView onLaunchTrainer={onLaunchVocabTrainer}/></section> :
        <>
          {loading ? <div role="status" className="sd-notice">Загрузка твоих работ…</div> :
           loadError ? <div role="alert" className="sd-notice sd-notice--error">
             <strong>Не удалось загрузить твои работы.</strong>
             <button type="button" onClick={() => setAttempt(n => n + 1)}>Повторить попытку <ArrowRight size={16}/></button>
           </div> :
           <>
             {tab === 'dashboard' && <div className="sd-bento-progress">
               <PracticeWeek history={history}/>
               <Metric color="lime" icon={BookOpen} label="Работ в истории"
                 value={history.length} note={history.length === 100 ? 'Последние 100 работ' : 'Сданные задания'}/>
               <Metric color="lavender" icon={Award} label="Средний результат"
                 value={avg === null ? 'Пока нет оценок' : avg + '%'}
                 note={graded.length ? 'Работ с баллами: ' + graded.length : 'Появится после проверки'}/>
             </div>}
             <section className="sd-activity" aria-labelledby="sd-activity-title">
               <div className="sd-section-heading">
                 <div><p className="sd-kicker">Твой маршрут</p><h2 id="sd-activity-title">{tab === 'history' ? 'Все сданные работы' : 'Недавние работы'}</h2></div>
                 {tab === 'dashboard' && history.length > 0 &&
                   <button type="button" className="sd-text-action" onClick={() => setTab('history')}>Все работы <ChevronRight size={18} aria-hidden="true"/></button>}
                 {tab === 'history' && <span className="sd-small-chip">{history.length} в истории</span>}
               </div>
               {history.length ? <div className="sd-work-grid">
                 {(tab === 'history' ? history : history.slice(0, 4)).map((hw, index) =>
                   <Submission key={hw.id} hw={hw} onOpenLesson={onOpenLesson} index={index}/>)}
               </div> : <div className="sd-empty">
                 <div className="sd-empty-mark" aria-hidden="true"><BookOpen size={30}/><Sparkles size={21}/></div>
                 <div><h3>Здесь появится первая работа</h3><p>После сдачи задания ты увидишь результат и сможешь повторить урок.</p></div>
                 {tab === 'history' && <button className="sd-text-action" type="button" onClick={() => setTab('dashboard')}>К обзору <ArrowRight size={16}/></button>}
               </div>}
             </section>
           </>}
           {tab === 'dashboard' && <section className="sd-word-card" aria-labelledby="sd-word-title">
             <div className="sd-word-art" aria-hidden="true">
               <span className="sd-word-card-back"/><span className="sd-word-card-front">Aa<ArrowDownRight size={20}/></span>
             </div>
             <div><p className="sd-kicker">Самостоятельная практика</p><h2 id="sd-word-title">Слова, которые остаются с тобой</h2>
               <p>Открой личный словарь, повтори карточки и запусти тренажёр.</p></div>
             <button type="button" className="sd-secondary-action" onClick={() => setTab('dictionary')}>Открыть словарь <ArrowRight size={18}/></button>
           </section>}
        </>}
    </div>
  );
};
