import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { NumberedBlock } from './BlockRenderer.jsx';

export function LessonPreview({ lesson, onClose }) {
  const dialog = useRef(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState({});
  const page = lesson.pages?.[index];
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={dialog} onCancel={onClose} aria-label="Предпросмотр урока"
      className="w-[96vw] max-w-4xl rounded-3xl bg-slate-50 text-slate-900 p-0 backdrop:bg-slate-950/50">
      <div className="flex items-center justify-between gap-3 bg-white p-4 border-b">
        <div className="min-w-0">
          <p className="text-xs text-indigo-700 font-bold">Предпросмотр · Ответы не сохраняются</p>
          <h2 className="font-bold truncate">{lesson.title}</h2>
        </div>
        <button aria-label="Закрыть" onClick={onClose} className="p-2 rounded-full hover:bg-slate-100"><X size={20}/></button>
      </div>
      <div key={index} className="h-[64vh] overflow-auto p-3 sm:p-5 space-y-3">
        {(page?.blocks || []).map((block, i) => {
          const key = index + '-' + i;
          return <NumberedBlock pages={lesson.pages} index={index} position={i} key={key} block={block} isTeacher={false} value={answers[key]}
            onChange={value => setAnswers(prev => ({ ...prev, [key]: value }))} />;
        })}
      </div>
      <div className="p-3 bg-white flex gap-2 justify-between items-center border-t">
        <button aria-label="Предыдущая страница" disabled={!index} className="p-2 disabled:opacity-30" onClick={() => setIndex(index - 1)}><ChevronLeft/></button>
        <select className="min-w-0 bg-slate-50 p-2 rounded-xl text-sm" aria-label="Страница урока" value={index} onChange={e => setIndex(Number(e.target.value))}>
          {lesson.pages?.map((p, i) => <option key={i} value={i}>{i+1} · {p.title || 'Страница'}</option>)}
        </select>
        <button aria-label="Следующая страница" disabled={index+1 >= (lesson.pages?.length || 0)} className="p-2 disabled:opacity-30" onClick={() => setIndex(index+1)}><ChevronRight/></button>
      </div>
    </dialog>
  );
}
