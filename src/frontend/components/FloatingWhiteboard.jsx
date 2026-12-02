import React, { useState, useRef, useEffect } from 'react';
import { StickyNote, Minus, X, Eraser, Pencil, Type, Trash2, Send, Check } from 'lucide-react';

const MARKER_COLORS = [
  { id: 'black', hex: '#0f172a', name: 'Черный' },
  { id: 'blue', hex: '#2563eb', name: 'Синий' },
  { id: 'red', hex: '#dc2626', name: 'Красный' },
  { id: 'green', hex: '#16a34a', name: 'Зеленый' }
];

const NOTE_THEMES = [
  {
    id: 0,
    name: 'Желтый',
    dot: 'bg-amber-400',
    bg: 'bg-amber-50',
    border: 'border-amber-300',
    headerBg: 'bg-amber-200/80',
    textCol: 'text-amber-950',
    lineColor: 'rgba(180, 83, 9, 0.08)'
  },
  {
    id: 1,
    name: 'Розовый',
    dot: 'bg-pink-400',
    bg: 'bg-pink-50',
    border: 'border-pink-300',
    headerBg: 'bg-pink-200/80',
    textCol: 'text-pink-950',
    lineColor: 'rgba(190, 24, 93, 0.08)'
  },
  {
    id: 2,
    name: 'Голубой',
    dot: 'bg-sky-400',
    bg: 'bg-sky-50',
    border: 'border-sky-300',
    headerBg: 'bg-sky-200/80',
    textCol: 'text-sky-950',
    lineColor: 'rgba(2, 132, 199, 0.08)'
  }
];

export const FloatingWhiteboard = ({
  isTeacher = false,
  whiteboardState = {},
  onUpdate,
  onClose
}) => {
  const [minimized, setMinimized] = useState(false);
  const [activeNoteIdx, setActiveNoteIdx] = useState(whiteboardState?.activeNoteIdx || 0);

  const [notes, setNotes] = useState(() => {
    if (Array.isArray(whiteboardState?.notes) && whiteboardState.notes.length === 3) {
      return whiteboardState.notes;
    }
    return [
      { drawing: whiteboardState?.drawing || '', text: whiteboardState?.text || '', mode: whiteboardState?.mode || 'draw' },
      { drawing: '', text: '', mode: 'draw' },
      { drawing: '', text: '', mode: 'draw' }
    ];
  });

  const [activeColor, setActiveColor] = useState('#0f172a');
  const [isEraser, setIsEraser] = useState(false);
  const [lineWidth] = useState(3.5);
  const [publishSuccess, setPublishSuccess] = useState(false);

  const [position, setPosition] = useState({ x: 24, y: 92 });
  const isDraggingRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0, posX: 0, posY: 0 });

  const canvasRef = useRef(null);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef({ x: 0, y: 0 });

  const currentTheme = NOTE_THEMES[activeNoteIdx] || NOTE_THEMES[0];
  const currentNote = notes[activeNoteIdx] || notes[0];

  const restoreCanvasFromDataUrl = (dataUrl) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (dataUrl) {
      const img = new Image();
      img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      img.src = dataUrl;
    }
  };

  useEffect(() => {
    if (minimized || currentNote.mode === 'text') return;
    restoreCanvasFromDataUrl(currentNote.drawing || '');
  }, [activeNoteIdx, currentNote.mode, minimized]);

  useEffect(() => {
    if (!isTeacher && whiteboardState?.notes) {
      setNotes(whiteboardState.notes);
      const nextIdx = whiteboardState.activeNoteIdx ?? 0;
      setActiveNoteIdx(nextIdx);
      const remoteNote = whiteboardState.notes[nextIdx];
      if (remoteNote?.mode !== 'text') {
        restoreCanvasFromDataUrl(remoteNote?.drawing || '');
      }
    }
  }, [whiteboardState, isTeacher]);

  const handlePointerDownHeader = (e) => {
    // CRITICAL FIX: never capture pointer if user clicked a button (_ or X)
    if (e.target.closest('button')) return;

    isDraggingRef.current = true;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      posX: position.x,
      posY: position.y
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMoveHeader = (e) => {
    if (!isDraggingRef.current) return;
    const deltaX = e.clientX - dragStartRef.current.x;
    const deltaY = e.clientY - dragStartRef.current.y;
    const maxX = Math.max(0, (window.innerWidth || 800) - 360);
    const maxY = Math.max(0, (window.innerHeight || 600) - 400);

    setPosition({
      x: Math.min(maxX, Math.max(10, dragStartRef.current.posX + deltaX)),
      y: Math.min(maxY, Math.max(64, dragStartRef.current.posY + deltaY))
    });
  };

  const handlePointerUpHeader = (e) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
  };

  const getCanvasCoords = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    const clientX = e.clientX !== undefined ? e.clientX : (e.touches && e.touches[0]?.clientX) || 0;
    const clientY = e.clientY !== undefined ? e.clientY : (e.touches && e.touches[0]?.clientY) || 0;

    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY
    };
  };

  const startDrawing = (e) => {
    if (!isTeacher) return;
    isDrawingRef.current = true;
    const coords = getCanvasCoords(e);
    lastPointRef.current = coords;

    const ctx = canvasRef.current.getContext('2d');
    ctx.save();
    if (isEraser) ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(coords.x, coords.y, isEraser ? 10 : lineWidth / 2, 0, 2 * Math.PI);
    ctx.fillStyle = activeColor;
    ctx.fill();
    ctx.restore();
  };

  const draw = (e) => {
    if (!isDrawingRef.current || !isTeacher) return;
    const coords = getCanvasCoords(e);
    const ctx = canvasRef.current.getContext('2d');

    ctx.save();
    if (isEraser) ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
    ctx.lineTo(coords.x, coords.y);
    ctx.strokeStyle = activeColor;
    ctx.lineWidth = isEraser ? 22 : lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();

    lastPointRef.current = coords;
  };

  const stopDrawing = () => {
    if (!isDrawingRef.current || !isTeacher) return;
    isDrawingRef.current = false;

    if (canvasRef.current) {
      const dataUrl = canvasRef.current.toDataURL('image/png');
      setNotes(prev => prev.map((n, i) => i === activeNoteIdx ? { ...n, drawing: dataUrl } : n));
    }
  };

  const handleClearCanvas = () => {
    if (!isTeacher) return;
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    setNotes(prev => prev.map((n, i) => i === activeNoteIdx ? { ...n, drawing: '', text: n.mode === 'text' ? '' : n.text } : n));
  };

  const handleTextChange = (val) => {
    setNotes(prev => prev.map((n, i) => i === activeNoteIdx ? { ...n, text: val } : n));
  };

  const handleSwitchNoteTab = (newIdx) => {
    if (canvasRef.current && isTeacher && currentNote.mode !== 'text') {
      const currentData = canvasRef.current.toDataURL('image/png');
      setNotes(prev => prev.map((n, i) => i === activeNoteIdx ? { ...n, drawing: currentData } : n));
    }
    setActiveNoteIdx(newIdx);
  };

  const handlePublishToStudent = () => {
    if (!isTeacher || !onUpdate) return;

    let currentDrawing = currentNote.drawing;
    if (canvasRef.current && currentNote.mode !== 'text') {
      currentDrawing = canvasRef.current.toDataURL('image/png');
    }

    const updatedNotes = notes.map((n, i) =>
      i === activeNoteIdx ? { ...n, drawing: currentDrawing } : n
    );
    setNotes(updatedNotes);

    onUpdate({
      isOpen: true,
      publishedAt: Date.now(),
      activeNoteIdx,
      notes: updatedNotes,
      drawing: currentDrawing,
      text: currentNote.text,
      mode: currentNote.mode || 'draw',
      color: activeColor
    });

    setPublishSuccess(true);
    setTimeout(() => setPublishSuccess(false), 2000);
  };

  if (minimized) {
    return (
      <div style={{ left: `${position.x}px`, top: `${position.y}px` }} className="fixed z-50 animate-fade-in select-none flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className={`px-3.5 py-2 ${currentTheme.bg} hover:brightness-95 text-slate-900 font-bold text-xs rounded-2xl shadow-xl flex items-center gap-2 border ${currentTheme.border} transition cursor-pointer`}
        >
          <span className={`w-2.5 h-2.5 rounded-full ${currentTheme.dot}`} />
          <span>Заметка #{activeNoteIdx + 1}</span>
        </button>
        <button
          type="button"
          onClick={onClose}
          className="w-8 h-8 rounded-full bg-white border border-slate-200 text-slate-600 hover:bg-rose-500 hover:text-white hover:border-rose-500 shadow-md flex items-center justify-center cursor-pointer transition"
          title="Закрыть доску"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      style={{ left: `${position.x}px`, top: `${position.y}px` }}
      className="fixed z-50 w-84 sm:w-92 flex flex-col items-center animate-fade-in select-none drop-shadow-2xl"
    >
      {/* TABS */}
      <div className="flex items-center gap-1 mb-1 self-start pl-2">
        {NOTE_THEMES.map((theme, i) => (
          <button
            key={theme.id}
            type="button"
            onClick={() => handleSwitchNoteTab(i)}
            className={`px-3 py-1.5 rounded-t-xl text-xs font-bold transition cursor-pointer border-t border-x flex items-center gap-1.5 ${
              activeNoteIdx === i
                ? `${theme.bg} ${theme.border} ${theme.textCol} shadow-xs`
                : 'bg-white/90 border-slate-200 text-slate-500 hover:bg-white'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${theme.dot}`} />
            <span className="text-[11px]">#{i + 1}</span>
          </button>
        ))}
      </div>

      {/* SQUARE STICKY NOTE */}
      <div className={`relative w-full aspect-square ${currentTheme.bg} rounded-2xl border ${currentTheme.border} shadow-2xl flex flex-col justify-between overflow-hidden`}>
        <div
          onPointerDown={handlePointerDownHeader}
          onPointerMove={handlePointerMoveHeader}
          onPointerUp={handlePointerUpHeader}
          className={`${currentTheme.headerBg} px-3.5 py-2.5 flex items-center justify-between cursor-grab active:cursor-grabbing border-b border-black/5`}
        >
          <div className="flex items-center gap-2 pointer-events-none">
            <StickyNote className={`w-3.5 h-3.5 ${currentTheme.textCol}`} />
            <span className={`font-bold text-[11px] ${currentTheme.textCol} uppercase tracking-wider`}>
              {isTeacher ? `Заметка #${activeNoteIdx + 1}` : 'Доска учителя'}
            </span>
          </div>

          <div className="flex items-center gap-1 relative z-20">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); setMinimized(true); }}
              className="w-7 h-7 rounded-lg bg-black/10 hover:bg-black/20 text-slate-800 flex items-center justify-center cursor-pointer transition"
              title="Свернуть"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); if (onClose) onClose(); }}
              className="w-7 h-7 rounded-lg bg-black/10 hover:bg-rose-500 hover:text-white text-slate-800 flex items-center justify-center cursor-pointer transition"
              title="Закрыть"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div
          className="flex-1 w-full relative touch-none overflow-hidden"
          style={{
            backgroundImage: `repeating-linear-gradient(transparent, transparent 23px, ${currentTheme.lineColor} 24px)`
          }}
        >
          {currentNote.mode === 'text' ? (
            <textarea
              rows="9"
              value={currentNote.text}
              disabled={!isTeacher}
              onChange={(e) => handleTextChange(e.target.value)}
              placeholder={isTeacher ? 'Записывайте правила, слова или подсказки...' : 'Здесь появятся заметки учителя...'}
              className="w-full h-full p-4 bg-transparent text-slate-900 text-sm outline-none leading-6 resize-none font-medium"
            />
          ) : (
            <canvas
              ref={canvasRef}
              width={360}
              height={360}
              onMouseDown={startDrawing}
              onMouseMove={draw}
              onMouseUp={stopDrawing}
              onMouseLeave={stopDrawing}
              onTouchStart={startDrawing}
              onTouchMove={draw}
              onTouchEnd={stopDrawing}
              className={`w-full h-full block ${isTeacher ? 'cursor-crosshair' : 'cursor-default'}`}
            />
          )}

          {!isTeacher && (
            <div className="absolute bottom-2 right-3 text-[10px] font-bold text-slate-500 bg-white/85 px-2 py-0.5 rounded-md border border-slate-200">
              Live Sync ✓
            </div>
          )}
        </div>
      </div>

      {isTeacher && (
        <div className="w-full mt-2 bg-white/95 backdrop-blur-md p-2.5 rounded-2xl border border-slate-200 shadow-xl flex flex-col gap-2">
          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <div className="flex items-center gap-1.5">
              {MARKER_COLORS.map(c => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => { setActiveColor(c.hex); setIsEraser(false); }}
                  style={{ backgroundColor: c.hex }}
                  className={`w-5 h-5 rounded-full transition cursor-pointer ${
                    !isEraser && activeColor === c.hex
                      ? 'ring-2 ring-indigo-600 ring-offset-2 scale-110'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                  title={c.name}
                />
              ))}

              <button
                type="button"
                onClick={() => setIsEraser(!isEraser)}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition cursor-pointer flex items-center gap-1 ${
                  isEraser ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>Ластик</span>
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  const newMode = currentNote.mode === 'text' ? 'draw' : 'text';
                  setNotes(prev => prev.map((n, i) => i === activeNoteIdx ? { ...n, mode: newMode } : n));
                }}
                className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[11px] font-bold transition cursor-pointer flex items-center gap-1"
              >
                {currentNote.mode === 'text' ? <><Pencil className="w-3 h-3" /><span>Рисовать</span></> : <><Type className="w-3 h-3" /><span>Текст</span></>}
              </button>

              <button
                type="button"
                onClick={handleClearCanvas}
                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                title="Очистить"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={handlePublishToStudent}
            className={`w-full py-2 rounded-xl text-xs font-bold shadow-xs transition cursor-pointer flex items-center justify-center gap-1.5 ${
              publishSuccess
                ? 'bg-emerald-600 text-white'
                : 'bg-indigo-600 hover:bg-indigo-700 text-white'
            }`}
          >
            {publishSuccess ? <><Check className="w-3.5 h-3.5" /><span>Отправлено ученику</span></> : <><Send className="w-3.5 h-3.5" /><span>Поделиться с учеником</span></>}
          </button>
        </div>
      )}
    </div>
  );
};
