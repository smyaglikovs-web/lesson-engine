import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, ArrowUpRight, Check, Eraser, GripHorizontal, Layers, Minus, Pencil, RefreshCw, Radio, StickyNote, Trash2, Type, Undo2, X } from 'lucide-react';
import { createBoardPublisher } from './FloatingWhiteboard.sync.js';
import './floating-whiteboard.css';

const SHEETS = [
  { title: 'Лимонный', tab: '#ffe14c', paper: '#fff8c9' },
  { title: 'Коралловый', tab: '#ff795f', paper: '#ffe9de' },
  { title: 'Сиреневый', tab: '#b59aff', paper: '#f1e7ff' }
];
const INKS = [
  { color: '#202238', name: 'Чернильный' }, { color: '#2545db', name: 'Кобальт' },
  { color: '#bc2e34', name: 'Кармин' }, { color: '#19764c', name: 'Зелёный' }
];
const clamp = (n, low, high) => Math.max(low, Math.min(n, Math.max(low, high)));
const sheetIdx = i => Number.isInteger(i) ? clamp(i, 0, 2) : 0;
const readNote = n => ({ ...(n || {}), drawing: typeof n?.drawing === 'string' ? n.drawing : '', text: typeof n?.text === 'string' ? n.text : '', mode: n?.mode === 'text' ? 'text' : 'draw' });
const readSheets = state => Array.from({ length: 3 }, (_, i) => readNote(Array.isArray(state?.notes) ? state.notes[i] : i === 0 ? state : null));
const initialPosition = () => ({ x: Math.max(8, window.innerWidth - Math.min(544, window.innerWidth - 20) - 24), y: Math.min(90, window.innerHeight * .11) });
const pad = i => String(i + 1).padStart(2, '0');

const IconButton = ({label, children, ...props}) => <button type="button" className="wb-icon" aria-label={label} title={label} {...props}>{children}</button>;

export function FloatingWhiteboard({ isTeacher = false, whiteboardState = {}, onUpdate, onClose, connected = null, focusRequest = 0, closeRequest = 0, onCloseCancelled }) {
  const [notes, setNotes] = useState(() => readSheets(whiteboardState));
  const [index, setIndex] = useState(() => sheetIdx(whiteboardState?.activeNoteIdx));
  const [position, setPosition] = useState(initialPosition);
  const [minimized, setMinimized] = useState(false);
  const [ink, setInk] = useState(INKS[0].color);
  const [eraser, setEraser] = useState(false);
  const [weight, setWeight] = useState(4);
  const [drawingNow, setDrawingNow] = useState(false);
  const [closing, setClosing] = useState(false);
  const [publish, setPublish] = useState('idle');
  const [confirm, setConfirm] = useState('');
  const [canUndo, setCanUndo] = useState(false);
  const board = useRef(null), canvas = useRef(null), drag = useRef(null), stroke = useRef(null);
  const rendered = useRef(null);
  const publisher = useRef(null), notesRef = useRef(notes), indexRef = useRef(index), closingRef = useRef(false);
  const liveProps = useRef({ onUpdate, onClose, ink }); liveProps.current={onUpdate,onClose,ink};
  const sessionStartedAt = useRef(Math.max(Date.now(), Number(whiteboardState?.publishedAt || 0) + 1));
  const openSessionId = useRef(''), lastTimestamp = useRef(Number(whiteboardState?.publishedAt) || 0), lastFrame = useRef(0);
  const history = useRef([[], [], []]), keepFocus = useRef(null), firstControl = useRef(null);
  const note = notes[index], theme = SHEETS[index], textMode = note.mode === 'text';

  useEffect(() => {
    keepFocus.current = document.activeElement;
    firstControl.current?.focus({ preventScroll: true });
    return () => { if (keepFocus.current?.isConnected) keepFocus.current.focus({ preventScroll: true }); };
  }, []);
  // The host mounts the teacher editor only after loading room state. Opening is itself a live event.
  useEffect(() => {
    if (!isTeacher) return;
    if (!openSessionId.current) openSessionId.current = globalThis.crypto?.randomUUID?.() || ('board-' + Date.now() + '-' + Math.random().toString(36).slice(2));
    const q = createBoardPublisher({
      getSnapshot: () => {
        const pages = notesRef.current, i = indexRef.current, n = pages[i];
        lastTimestamp.current = Math.max(Date.now(), lastTimestamp.current + 1);
        return { isOpen:!closingRef.current, sessionStartedAt:sessionStartedAt.current, openSessionId:openSessionId.current, publishedAt:lastTimestamp.current, activeNoteIdx:i,
          notes:pages, drawing:n.drawing, text:n.text, mode:n.mode, color:liveProps.current.ink };
      },
      send: data => liveProps.current.onUpdate?.(data),
      onPhase:setPublish,
      onAcknowledged: snapshot => { if (!snapshot.isOpen && closingRef.current) liveProps.current.onClose?.(); }
    });
    publisher.current=q; q.change(true);
    const online = () => q.retry();
    window.addEventListener('online', online);
    return () => { q.dispose(); publisher.current=null; window.removeEventListener('online',online); };
  },[isTeacher]);
  // Only react to a new publication, not every heartbeat; a learner can browse the three published notes.
  const remoteKey = isTeacher ? '' : whiteboardState?.publishedAt
    ? String(whiteboardState.publishedAt) + ':' + sheetIdx(whiteboardState.activeNoteIdx)
    : JSON.stringify([whiteboardState?.activeNoteIdx ?? 0, whiteboardState?.notes || [whiteboardState?.drawing, whiteboardState?.text, whiteboardState?.mode]]);
  useEffect(() => {
    if (isTeacher) return;
    if (whiteboardState?.notes || whiteboardState?.drawing || whiteboardState?.text) {
      setNotes(readSheets(whiteboardState)); setIndex(sheetIdx(whiteboardState.activeNoteIdx));
    }
  }, [isTeacher, remoteKey]);
  useEffect(() => {
    if (minimized || textMode || !canvas.current) return;
    const c = canvas.current, ctx = c.getContext('2d');
    if (rendered.current?.canvas === c && rendered.current.src === note.drawing) return;
    ctx.clearRect(0, 0, c.width, c.height);
    rendered.current = { canvas:c, src:'' };
    if (!note.drawing) return;
    let active = true;
    const img = new Image();
    img.onload = () => {
      if (!active || stroke.current || canvas.current !== c) return;
      const scale = Math.min(c.width/img.width, c.height/img.height), w=img.width*scale, h=img.height*scale;
      ctx.drawImage(img,(c.width-w)/2,(c.height-h)/2,w,h);
      rendered.current = { canvas:c, src:note.drawing };
    };
    img.src = note.drawing;
    return () => { active = false; };
  }, [index, note.drawing, textMode, minimized]);
  useEffect(() => {
    const fit = () => {
      const r = board.current?.getBoundingClientRect();
      if (r) setPosition(p => ({ x: clamp(p.x, 6, window.innerWidth-r.width-8), y: clamp(p.y, 6, window.innerHeight-r.height-8) }));
    };
    fit(); window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit);
  }, [minimized, confirm, textMode]);
  function edit(update, immediate = false) {
    if (closingRef.current) return;
    const next = notesRef.current.map((n, i) => i === indexRef.current ? {...n, ...update} : n);
    notesRef.current=next; setNotes(next); setConfirm(''); publisher.current?.change(immediate);
  }
  function changeIndex(i) {
    if (index === i || closingRef.current) return;
    indexRef.current=i; setIndex(i); setCanUndo(!!history.current[i].length); setConfirm(''); if (isTeacher) publisher.current?.change(true);
  }
  useEffect(() => {
    if (!isTeacher || publish === 'sent' || publish === 'idle') return;
    const warn = event => { event.preventDefault(); event.returnValue=''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isTeacher, publish]);
  const previousFocusRequest = useRef(focusRequest), previousCloseRequest = useRef(closeRequest);
  useEffect(() => {
    if (previousFocusRequest.current === focusRequest) return;
    previousFocusRequest.current=focusRequest;setMinimized(false);
    const frame=requestAnimationFrame(()=>firstControl.current?.focus({preventScroll:true}));
    return ()=>cancelAnimationFrame(frame);
  },[focusRequest]);
  useEffect(() => {
    if(previousCloseRequest.current===closeRequest)return;
    previousCloseRequest.current=closeRequest;askClose();
  },[closeRequest]);
  function pressHeader(e) {
    if (e.target.closest('button') || e.button !== 0 || !e.isPrimary) return;
    drag.current = { id: e.pointerId, x: e.clientX-position.x, y: e.clientY-position.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function moveHeader(e) {
    const d = drag.current, r = board.current?.getBoundingClientRect();
    if (!d || d.id !== e.pointerId || !r) return;
    setPosition({ x:clamp(e.clientX-d.x, 6, innerWidth-r.width-8), y:clamp(e.clientY-d.y,6,innerHeight-r.height-8) });
  }
  function coord(e) { const c = canvas.current, r = c.getBoundingClientRect();return [(e.clientX-r.left)*c.width/r.width, (e.clientY-r.top)*c.height/r.height]; }
  function drawSegment(from, to) {
    const ctx = canvas.current.getContext('2d'), radius = eraser ? 13 : weight/2;
    ctx.save();ctx.globalCompositeOperation = eraser ? 'destination-out' : 'source-over';
    ctx.fillStyle = ctx.strokeStyle = ink;ctx.lineWidth = radius*2;ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    if (from) { ctx.moveTo(...from);ctx.lineTo(...to);ctx.stroke(); }
    else { ctx.arc(...to,radius,0,Math.PI*2);ctx.fill(); }
    ctx.restore();
  }
  function remember(drawing) { const h=history.current[index];h.push(drawing); if(h.length>12) h.shift();setCanUndo(true); }
  function startStroke(e) {
    if (!isTeacher || e.button !== 0 || !e.isPrimary || stroke.current || (note.drawing && rendered.current?.src !== note.drawing)) return;
    e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);
    const pt=coord(e);lastFrame.current=Date.now(); remember(note.drawing);stroke.current = { id:e.pointerId, pt };setDrawingNow(true);drawSegment(null,pt);
  }
  function saveInk(immediate=false) {
    const src=canvas.current.toDataURL('image/png'); rendered.current={canvas:canvas.current,src}; edit({drawing:src},immediate);
  }
  function moveStroke(e) {
    if(stroke.current?.id !== e.pointerId)return;
    const pt=coord(e); drawSegment(stroke.current.pt,pt); stroke.current.pt=pt;
    if (Date.now()-lastFrame.current>=450) { lastFrame.current=Date.now(); saveInk(true); }
  }
  function endStroke(e) {
    if(stroke.current?.id !== e.pointerId)return;
    stroke.current=null;setDrawingNow(false); saveInk();
  }
  function undo() { const h=history.current[index];if(!h.length)return; edit({drawing:h.pop()});setCanUndo(!!h.length); }
  function clearSheet() { if(textMode) edit({text:''});else {remember(note.drawing);edit({drawing:''});} }
  function askClose() {
    if (!isTeacher || publish==='superseded'){ onClose?.(); return; }
    if (closingRef.current) return;
    if (stroke.current && canvas.current) { stroke.current=null;setDrawingNow(false);saveInk(); }
    closingRef.current=true;setClosing(true);setMinimized(false);setConfirm('');publisher.current?.change(true);
  }
  function cancelClose() {
    closingRef.current=false;setClosing(false);onCloseCancelled?.();publisher.current?.change(true);
  }
  function saveLocalCopy() {
    const file = new Blob([JSON.stringify({activeNoteIdx:indexRef.current,notes:notesRef.current},null,2)],{type:'application/json'});
    const url = URL.createObjectURL(file), a=document.createElement('a');
    a.href=url; a.download='Paper-Studio-board-draft.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  function setMode(mode) { if(note.mode !== mode) edit({mode},true); }
  const pos = {left:position.x, top:position.y, '--sheet':theme.paper, '--tab':theme.tab};

  if (minimized) return <aside ref={board} style={pos} className="paper-wb wb-compact" aria-label="Свёрнутая доска">
    <button type="button" className="wb-reopen" onClick={()=>setMinimized(false)}><Layers size={17}/> Доска · {pad(index)} <ArrowUpRight size={16}/></button>
    <button type="button" className="wb-icon" aria-label="Закрыть доску" onClick={askClose}><X size={16}/></button>
  </aside>;

  return <section ref={board} className="paper-wb wb-window" style={pos} role="dialog" aria-modal="false" aria-label="Доска учителя" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation(); if(confirm)setConfirm('');else if(!closing)setMinimized(true);} }}>
    <header className="wb-header" onPointerDown={pressHeader} onPointerMove={moveHeader} onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}>
      <div className="wb-brand"><span className="wb-brand-label">PAPER STUDIO</span><h2>Доска <em>учителя</em><b>.</b></h2></div>
      <GripHorizontal className="wb-grip" size={19} aria-hidden="true"/>
      <div className="wb-window-tools"><button type="button" className="wb-icon wb-dock" aria-label="Переместить доску к другому краю" title="Переместить к другому краю" onClick={()=>setPosition(p=>({...p,x:p.x > window.innerWidth/4 ? 12 : Math.max(8,window.innerWidth-(board.current?.offsetWidth||544)-16)}))}><ArrowLeftRight size={16}/></button><button ref={firstControl} type="button" className="wb-icon" aria-label="Свернуть доску" title="Свернуть" onClick={()=>setMinimized(true)}><Minus size={17}/></button><button type="button" className="wb-icon" aria-label="Закрыть доску" title="Закрыть" onClick={askClose} disabled={closing && publish!=='superseded'}><X size={17}/></button></div>
    </header>
    <div className="wb-scroll" inert={closing || publish==='superseded' ? '' : undefined}>
      <nav className="wb-tabs" aria-label="Листы доски">{SHEETS.map((s,i)=><button type="button" key={s.title} style={{'--swatch':s.tab}} onClick={()=>changeIndex(i)} aria-pressed={i===index} aria-label={'Лист '+(i+1)+', '+s.title}><StickyNote size={14}/><span>Лист {pad(i)}</span>{i===index && <span className="wb-pin" aria-hidden="true"/>}</button>)}</nav>
      {isTeacher && <div className="wb-tools" role="group" aria-label="Инструменты доски">
        <button type="button" aria-pressed={!textMode&&!eraser} onClick={()=>{setMode('draw');setEraser(false);}}><Pencil size={16}/><span>Маркер</span></button>
        <button type="button" aria-pressed={textMode} onClick={()=>setMode('text')}><Type size={17}/><span>Текст</span></button>
        <button type="button" aria-pressed={!textMode&&eraser} onClick={()=>{setMode('draw');setEraser(true);}}><Eraser size={16}/><span>Ластик</span></button>
        <span className="wb-spacer"/>
        <IconButton label="Отменить штрих" disabled={textMode||!canUndo} onClick={undo}><Undo2 size={16}/></IconButton>
        <IconButton label={textMode?'Очистить текст':'Очистить рисунок'} disabled={!(textMode?note.text:note.drawing)} onClick={()=>setConfirm('clear')}><Trash2 size={16}/></IconButton>
      </div>}
      <div className={'wb-paper'+(textMode?' wb-ruled':' wb-grid')}>
        <div className="wb-sheet-heading"><span className="wb-sheet-number">{pad(index)}<small> / 03</small></span><span className="wb-sheet-type">{textMode?'ПОЛЕ ДЛЯ ТЕКСТА':'ПОЛЕ ДЛЯ СКЕТЧЕЙ'}</span><span className="wb-tape" aria-hidden="true"/></div>
        <div className="wb-workarea">
          {textMode ? <textarea aria-label="Текст листа" readOnly={!isTeacher} value={note.text} onChange={e=>edit({text:e.target.value})} spellCheck={false} placeholder={isTeacher?'Новые слова, правило или пример…':'На этом листе пока нет текста.'}/> : <>
            <canvas ref={canvas} width="640" height="420" aria-label="Полотно для рисунка" data-editable={isTeacher} onPointerDown={startStroke} onPointerMove={moveStroke} onPointerUp={endStroke} onPointerCancel={endStroke} onLostPointerCapture={endStroke}/>
            {!note.drawing && !drawingNow && <div className="wb-empty"><span className="wb-empty-art" aria-hidden="true"><i>Aa</i><b><Pencil size={25}/></b></span><strong>Чистый лист</strong><small>{isTeacher?'Рисуйте маркером или выберите «Текст».':'Здесь появится рисунок преподавателя.'}</small></div>}
          </>}
        </div>
      </div>
      {isTeacher && !textMode && <div className="wb-ink-row" role="group" aria-label="Настройки маркера"><span className="wb-micro">Цвет</span><div className="wb-colors">{INKS.map(c=><button type="button" key={c.color} style={{'--ink':c.color}} aria-label={'Цвет: '+c.name} title={c.name} aria-pressed={!eraser&&ink===c.color} onClick={()=>{setInk(c.color);setEraser(false);}}>{!eraser&&ink===c.color&&<Check size={12}/>}</button>)}</div><label className="wb-width"><span>Штрих</span><select value={weight} onChange={e=>{setWeight(+e.target.value);setEraser(false);}}><option value="2">Тонкий</option><option value="4">Средний</option><option value="8">Толстый</option></select></label></div>}
    </div>
    {confirm==='clear' && <div className="wb-confirm" role="alert"><strong>{textMode?'Очистить текст на этом листе?':'Очистить рисунок на этом листе?'}</strong><div><button type="button" onClick={()=>setConfirm('')}>Отмена</button><button type="button" onClick={clearSheet}>Очистить</button></div></div>}
    <footer className="wb-foot"><div className="wb-foot-copy"><span className="wb-status" role="status"><i data-state={!isTeacher && connected===false?'error':publish}/>{!isTeacher?(connected===false?'Нет связи с классом':'Доска преподавателя'):publish==='superseded'?'Доска открыта в другом окне':publish==='error'?'Нет подтверждения от сервера':closing?'Закрываем доску…':publish==='sent'?'Синхронизировано':'Синхронизация…'}</span><small>{isTeacher?(publish==='superseded'?'Эта локальная копия больше не отправляется.':publish==='error'?'Изменения здесь. Пробуем ещё раз.':'Рисунки и текст видны ученику автоматически.'):(connected===false?'Показан последний полученный лист.':'Листы обновляются во время урока.')}</small></div>
    {isTeacher && publish==='superseded' ? <div className="wb-actions"><button type="button" className="wb-retry" onClick={saveLocalCopy}>Скачать копию</button><button type="button" className="wb-retry" onClick={askClose}>Закрыть</button></div>:isTeacher && publish==='error' ? <div className="wb-actions">{closing && <button type="button" className="wb-retry" onClick={cancelClose}>Не закрывать</button>}<button type="button" className="wb-retry" onClick={()=>publisher.current?.retry()}><RefreshCw size={14}/> Повторить</button></div>:<span className="wb-live"><Radio size={15}/> ДОСКА 1:1</span>}</footer>
  </section>;
}
