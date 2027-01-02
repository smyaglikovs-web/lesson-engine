import React, { useEffect, useMemo, useState } from 'react';
import { Award, BookOpenCheck, GraduationCap, Search, Users } from 'lucide-react';
import { studentAccuracy, averageAccuracy, compareAccuracy } from '../utils/studentProgress.js';
import { apiFetch } from '../utils/api.js';
import { ManagedStudentCards } from './ManagedStudents.jsx';
import { TeacherLessonBooking } from './LessonBooking.jsx';

const count = n => Number(n) || 0;
const dateNumber = value => {
  const raw = String(value || '').replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d(?:\.\d+)?)$/, '$1T$2Z');
  return new Date(raw).getTime() || 0;
};
const dateLabel = value => {
  const date = dateNumber(value);
  return date ? new Date(date).toLocaleDateString('ru-RU', {day:'2-digit', month:'short', year:'numeric'}) : '—';
};

export const StudentsView = ({user}) => {
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('recent');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    apiFetch('/api/students')
      .then(data => {
        if (!Array.isArray(data)) throw new Error('Сервер вернул неверный формат списка.');
        if (current) setStudents(data);
      })
      .catch(e => { if (current) setError(e.message || 'Не удалось загрузить список учеников'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [attempt]);

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const found = students.filter(s => !query || String(s.name || '').toLocaleLowerCase().includes(query));
    return found.sort((a,b) => sortBy === 'name'
      ? String(a.name || '').localeCompare(String(b.name || ''),'ru')
      : sortBy === 'accuracy' ? compareAccuracy(a,b)
      : sortBy === 'works' ? count(b.totalSubmissions) - count(a.totalSubmissions)
      : dateNumber(b.lastActive) - dateNumber(a.lastActive));
  }, [students,search,sortBy]);
  const totalCompletedHw = students.reduce((acc,s) => acc + count(s.totalSubmissions),0);
  const overallAvg=averageAccuracy(students);

  return (
    <div className="paper-section">
      <header className="paper-page-heading">
        <p className="library-kicker"><span aria-hidden="true"/> Рабочая студия / Ученики</p>
        <h1>Ученики и <em>прогресс</em><span aria-hidden="true">.</span></h1>
        <p>Управляйте личными кабинетами. Журнал ниже включает и прежние гостевые работы.</p>
      </header>
      <ManagedStudentCards user={user}/>
      <TeacherLessonBooking key={user?.id}/>
      {!error && <div className="paper-stats" aria-busy={loading}>
        {[
          {label:'Участников журнала',value:students.length,icon:Users,tone:'lavender'},
          {label:'Сдано работ',value:totalCompletedHw,icon:BookOpenCheck,tone:'green'},
          {label:'Средняя точность',value:overallAvg === null ? '—' : overallAvg+'%',icon:Award,tone:'yellow'},
        ].map(({label,value,icon:Icon,tone}) => <div key={label} className="paper-stat-note" data-tone={tone}>
          <div className="paper-stamp-icon" aria-hidden="true"><Icon size={22}/></div>
          <strong>{loading ? '…' : value}</strong>
          <p>{label}</p>
        </div>)}
      </div>}
      <section className="paper-list-sheet" aria-labelledby="student-list-heading">
        <div className="paper-list-top">
          <h2 id="student-list-heading">Журнал работ</h2>
          <div className="paper-list-filters">
            <label className="library-search"><Search size={18}/><input aria-label="Поиск по имени ученика" type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Имя ученика" className="w-full min-w-0 bg-transparent outline-none py-3 text-sm"/></label>
            <select className="paper-control" aria-label="Сортировка учеников" value={sortBy} onChange={e=>setSortBy(e.target.value)}>
              <option value="recent">Последняя активность</option>
              <option value="name">По имени</option>
              <option value="accuracy">По точности</option>
              <option value="works">По числу работ</option>
            </select>
          </div>
          {!loading && !error && <p className="paper-result-count" role="status">Найдено {filtered.length} из {students.length}</p>}
        </div>
        {loading ? <p className="paper-message" role="status">Загружаем журнал работ…</p> :
          error ? <div className="paper-message paper-error" role="alert"><p>Не удалось загрузить список учеников. {error}</p><button className="paper-primary" onClick={()=>setAttempt(n=>n+1)}>Попробовать ещё раз</button></div> :
          !filtered.length ? <div className="paper-message"><GraduationCap size={30} aria-hidden="true"/><h3>{students.length ? 'Никого не найдено' : 'Здесь появятся первые работы'}</h3><p>{students.length ? 'Попробуйте другое имя.' : 'После сдачи учеником задания его результаты появятся в журнале.'}</p>{students.length>0&&<button className="paper-primary" onClick={()=>setSearch('')}>Сбросить поиск</button>}</div> :
          <table className="paper-student-table" role="table">
            <thead role="rowgroup"><tr role="row"><th scope="col">Ученик</th><th scope="col">Работы</th><th scope="col">Баллы</th><th scope="col">Точность</th><th scope="col">Активность</th></tr></thead>
            <tbody role="rowgroup">{filtered.map((s, idx)=>{
              const accuracy=studentAccuracy(s);
              return <tr key={String(s.name)+'-'+String(s.lastActive)+'-'+idx} role="row">
                <td role="cell" className="paper-student-identity"><span className="paper-avatar" aria-hidden="true">{Array.from(s.name||'?')[0]?.toUpperCase()}</span><strong>{s.name || 'Ученик'}</strong></td>
                <td role="cell" data-label="Работы">{count(s.totalSubmissions)}</td>
                <td role="cell" data-label="Баллы" className="tabular-nums">{Number(s.possiblePoints)>0?`${count(s.earnedPoints)} / ${count(s.possiblePoints)}`:'Без оценивания'}</td>
                <td role="cell" data-label="Точность"><span className="paper-score" data-good={accuracy!==null&&accuracy>=80}>{accuracy===null?'—':accuracy+'%'}</span></td>
                <td role="cell" data-label="Активность" className="paper-date">{dateLabel(s.lastActive)}</td>
              </tr>;
            })}</tbody>
          </table>}
      </section>
    </div>
  );
};
