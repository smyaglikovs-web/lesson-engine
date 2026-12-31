import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Sparkles, X } from 'lucide-react';
import { apiFetch } from '../../utils/api.js';
import { BlockRenderer } from '../BlockRenderer.jsx';

const tasks = {
  listening:'Тест', true_false:'Верно / неверно', discussion:'Обсуждение',
  flashcards:'Карточки', matching:'Пары', gap_fill:'Пропуски', gap_fill_bank:'Банк слов',
  inline_select:'Выбор в тексте', sentence_reorder:'Порядок слов', categorization:'Сортировка',
  spinning_wheel:'Колесо вопросов', generate_grammar_card:'Правило', grammar_quiz:'Тест по грамматике',
  generate_text_passage:'Текст', table:'Таблица'
};
const media = ['audio','video','image','link'];
function material(b) {
  if (media.includes(b.type)) return [b.title,b.caption,b.description,b.transcript,
    b.tracks?.map(t=>t.transcript || t.text).join('\n')].filter(Boolean).join('\n');
  if (['heading','text'].includes(b.type)) return b.text;
  const {id,...content}=b;
  return JSON.stringify(content);
}

export function BuilderAiModal({ target, lesson, page, onClose, onApply }) {
  const {block,blockIdx}=target;
  const dialog=useRef(null);
  const canEdit=!media.includes(block.type);
  const [mode,setMode]=useState(canEdit ? 'revise' : 'add');
  const [instruction,setInstruction]=useState('');
  const [level,setLevel]=useState(lesson.level?.match(/[ABC][12]/)?.[0] || 'B1');
  const [selected,setSelected]=useState(['listening']);
  const [matchingType,setMatching]=useState('synonym');
  const [flashcardType,setCards]=useState('russian');
  const nearest=page.blocks.slice(0,blockIdx).reverse().find(b=>['audio','text','grammar_card','video'].includes(b.type) && material(b));
  const [source,setSource]=useState(['text','grammar_card',...media].includes(block.type) ? block.id : nearest?.id || block.id);
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState(null);
  const [answers,setAnswers]=useState({});
  const [error,setError]=useState('');
  const revise=mode==='revise';
  const options=lesson.pages.flatMap(p=>p.blocks.filter(b=>b.type!=='teacher_notes' || b.id===block.id)
    .map(b=>({id:b.id,title:p.title+' · '+String(b.title || b.question || b.text || b.instruction || b.prompt || b.type).slice(0,75),text:material(b)})));
  const context=source===':page' ? page.blocks.filter(b=>b.type!=='teacher_notes').map(material).join('\n') :
    source===':all' ? options.map(o=>o.text).join('\n') : options.find(o=>o.id===source)?.text;
  useEffect(()=>{
    const el=dialog.current;
    el.showModal();
    return ()=>el.close();
  },[]);
  async function generate(){
    setBusy(true);
    setError('');
    try {
      const data=await apiFetch('/api/ai/transform-block',{method:'POST',body:JSON.stringify({
        actions:revise ? ['revise'] : selected, level, instruction, matchingType, flashcardType,
        sourceBlock:revise ? block : {type:block.type,title:block.title},
        sourceText:context?.slice(0,12000) || lesson.title
      })});
      if(!data.newBlocks?.length) throw Error('Нет заданий для просмотра');
      setAnswers({});
      setResult({...data,newBlocks:data.newBlocks.map((b,i)=>({...b,id:revise && !i ? block.id : crypto.randomUUID()}))});
      dialog.current.scrollTop=0;
    } catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  return <dialog ref={dialog} onCancel={onClose} aria-label="Редактор с ИИ"
    className="backdrop:bg-slate-950/50 bg-white text-slate-900 rounded-2xl max-w-2xl w-[96vw] max-h-[92dvh] p-0">
    <div className="flex items-center justify-between px-5 py-4 border-b">
      <h2 className="font-bold flex items-center gap-2"><Sparkles size={18} className="text-indigo-600"/>
        {result?'Проверьте результат':'Редактор с ИИ'} · Блок {blockIdx+1}</h2>
      <button className="tool" aria-label="Закрыть без изменений" onClick={onClose}><X size={18}/></button>
    </div>
    {result ? <>
      <div className="p-4 space-y-4 bg-slate-50">
        <p className="text-sm text-slate-600">{result.model} · Пока ничего не изменено</p>
        {result.newBlocks.map(b=><BlockRenderer key={b.id} block={b} isTeacher value={answers[b.id]}
          onChange={value=>setAnswers(prev=>({...prev,[b.id]:value}))}/>)}
      </div>
      <div className="sticky bottom-0 flex justify-between p-4 gap-2 bg-white border-t">
        <button className="tool" onClick={()=>setResult(null)}><ArrowLeft size={16}/>Изменить запрос</button>
        <button className="lib-primary" onClick={()=>onApply(result.newBlocks,revise)}>{revise?'Заменить блок':'Добавить в урок'}</button>
      </div>
    </> : <fieldset disabled={busy} className="p-5 space-y-4 min-w-0 text-sm">
      {canEdit && <div className="flex gap-2">
        <button className="lib-tab" aria-pressed={revise} onClick={()=>setMode('revise')}>Изменить блок</button>
        <button className="lib-tab" aria-pressed={!revise} onClick={()=>setMode('add')}>Добавить после</button>
      </div>}
      <div className="flex gap-2">
        <label className="flex-1 min-w-0">Материал для ИИ
          <select className="w-full rounded-xl border p-2.5 mt-1" value={source} onChange={e=>setSource(e.target.value)}>
            <option value=":page">Текущая страница</option><option value=":all">Весь урок</option>
            {options.map(o=><option key={o.id} value={o.id}>{o.title}</option>)}
          </select>
        </label>
        <label>Уровень<select className="block rounded-xl border p-2.5 mt-1" value={level} onChange={e=>setLevel(e.target.value)}>
          {['A1','A2','B1','B2','C1','C2'].map(l=><option key={l}>{l}</option>)}
        </select></label>
      </div>
      {context?.length>12000 && <p className="text-amber-800">В контекст войдут первые 12 000 символов. Можно выбрать отдельную страницу.</p>}
      {!revise && <div className="space-y-3">
        <p className="font-semibold">Что добавить</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {Object.entries(tasks).map(([k,label])=><button key={k} aria-pressed={selected.includes(k)}
            className="tool border justify-start text-left px-3 py-2" onClick={()=>setSelected(old=>old.includes(k)?old.filter(x=>x!==k):[...old,k])}>{label}</button>)}
        </div>
        {selected.includes('matching') && <select className="lib-filter" value={matchingType} onChange={e=>setMatching(e.target.value)}>
          <option value="synonym">Синонимы</option><option value="antonym">Антонимы</option><option value="collocation">Сочетания</option><option value="russian">Перевод</option>
        </select>}
        {selected.includes('flashcards') && <select className="lib-filter" value={flashcardType} onChange={e=>setCards(e.target.value)}>
          <option value="russian">Перевод на русский</option><option value="definition">Определение на английском</option>
        </select>}
      </div>}
      <label className="block font-semibold">Инструкция {revise?'':'(необязательно)'}
        <textarea rows={3} maxLength={1200} className="w-full mt-1 border rounded-xl p-3 font-normal" value={instruction}
          onChange={e=>setInstruction(e.target.value)} placeholder="Например, упрости лексику и добавь два примера для занятия один на один"/>
      </label>
      {revise && <div className="flex flex-wrap gap-2">{['Сделай проще','Расширь примерами','Сократи','Исправь ошибки и пробелы'].map(v=>
        <button key={v} className="text-xs text-indigo-700 bg-indigo-50 rounded-lg px-2 py-1.5" onClick={()=>setInstruction(v)}>{v}</button>)}</div>}
      {error && <p role="alert" className="text-rose-700">{error}</p>}
      <button className="lib-primary w-full justify-center" disabled={busy || (revise ? !instruction.trim() : !selected.length)} onClick={generate}>
        {busy?'Готовлю вариант…':'Показать результат'}</button>
    </fieldset>}
  </dialog>;
}
