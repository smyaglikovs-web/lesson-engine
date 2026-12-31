import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X, Eye, GraduationCap, BookOpen, Layers3 } from 'lucide-react';
import { normalizeBlockType, NumberedBlock } from './BlockRenderer.jsx';

export function LessonPreview({ lesson, onClose, initialIndex = 0, allowTeacherView = false }) {
  const dialog = useRef(null);
  const [index, setIndex] = useState(() => Math.max(0, Math.min(initialIndex, (lesson.pages?.length || 1) - 1)));
  const [teacherView, setTeacherView] = useState(false);
  const [answers, setAnswers] = useState({});
  const page = lesson.pages?.[index];
  const pageCount = lesson.pages?.length || 0;
  const isTeacher = allowTeacherView && teacherView;
  const visibleBlocks = (page?.blocks || []).map((block, position) => ({ block, position }))
    .filter(({ block }) => isTeacher || normalizeBlockType(block.type) !== 'teacher_notes');
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={dialog} onCancel={onClose} aria-label="Предпросмотр урока"
      className="studio-preview">
      <div className="studio-preview-hero">
        <div className="min-w-0">
          <div className="studio-preview-tag"><Eye size={16}/> Предпросмотр · Ответы не сохраняются</div>
          <h2>{lesson.title || 'Урок'}</h2>
        </div>
        <button aria-label="Закрыть" onClick={onClose} className="studio-preview-close"><X size={21}/></button>
      </div>
      {allowTeacherView && <div role="group" aria-label="Роль в предпросмотре" className="studio-preview-roles">
        <span>Вид урока:</span>
        {[[false, 'Ученик'], [true, 'Учитель']].map(([teacher, label]) => (
          <button type="button" key={label} aria-pressed={teacherView === teacher}
            onClick={() => setTeacherView(teacher)}
            className="studio-preview-role">
            {teacher ? <BookOpen size={16}/> : <GraduationCap size={16}/>} {label}
          </button>
        ))}
      </div>}
      <div className="studio-preview-progress">
        <div><span className="studio-kicker">Маршрут урока</span><strong>Страница {index+1} из {pageCount || 1}</strong></div>
        <div className="studio-preview-track" role="progressbar" aria-label="Страница урока" aria-valuemin={0} aria-valuemax={pageCount || 1} aria-valuenow={pageCount ? index+1:0}>
          <div style={{width: `${pageCount ? (index+1)/pageCount*100 : 0}%`}} />
        </div>
      </div>
      <div key={index} className="studio-preview-main">
        <div className="studio-preview-stage">
          <span>{String(index+1).padStart(2,'0')}</span>
          <h3>{page?.title || 'Часть урока'}</h3>
          <Layers3 size={21} aria-hidden="true"/>
        </div>
        {visibleBlocks.length === 0 && <p className="p-6 text-center text-sm text-slate-600">На этой странице пока нет блоков для просмотра.</p>}
        {visibleBlocks.map(({block, position: i}) => {
          const key = index + '-' + i;
          return <NumberedBlock pages={lesson.pages} index={index} position={i} key={key} block={block} isTeacher={isTeacher} value={answers[key]}
            onChange={value => setAnswers(prev => ({ ...prev, [key]: value }))} />;
        })}
      </div>
      <div className="studio-preview-footer">
        <button aria-label="Предыдущая страница" disabled={!index} className="studio-preview-nav" onClick={() => setIndex(index - 1)}><ChevronLeft/></button>
        <select className="studio-preview-select" aria-label="Страница урока" value={index} onChange={e => setIndex(Number(e.target.value))}>
          {lesson.pages?.map((p, i) => <option key={i} value={i}>{i+1} · {p.title || 'Страница'}</option>)}
        </select>
        <button aria-label="Следующая страница" disabled={index+1 >= (lesson.pages?.length || 0)} className="studio-preview-nav" onClick={() => setIndex(index+1)}><ChevronRight/></button>
      </div>
    </dialog>
  );
}
