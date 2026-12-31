import { createAnswerQueue } from '../utils/answerQueue.js';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Timer, Play, Pause, RotateCcw, Users, Link2, StickyNote,
  Menu, X, ChevronLeft, ChevronRight, Check, Radio, Flag,
  LogOut, PenTool, Star, Plus, Minus, Layers
} from 'lucide-react';
import { NumberedBlock } from './BlockRenderer.jsx';
import { triggerConfetti, playVictorySound, playReactionSound } from '../utils/sounds.js';
import { FloatingWhiteboard } from './FloatingWhiteboard.jsx';
import { apiFetch } from '../utils/api.js';
import { useFeedback } from './ui/FeedbackProvider.jsx';

export const RoomView = ({ activeLesson, roomId, isTeacher, onExitRoom }) => {
  const { toast, confirm } = useFeedback();

  // Navigation Indices
  const [currentSlideIdx, setCurrentSlideIdx] = useState(0);
  const [broadcastSlideIdx, setBroadcastSlideIdx] = useState(0);
  const currentSlideIdxRef = useRef(currentSlideIdx);
  currentSlideIdxRef.current = currentSlideIdx;

  // Student Identity & Progress
  const [studentId, setStudentId] = useState('');
  const [studentName, setStudentName] = useState('');
  const [hasStarted, setHasStarted] = useState(isTeacher);

  // Unified Live Co-Op Answers
  const [roomAnswers, setRoomAnswers] = useState({});
  const [isCompleted, setIsCompleted] = useState(false);
  const [finalScore, setFinalScore] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Classroom Telemetry
  const [participants, setParticipants] = useState({});
  const [onlineCount, setOnlineCount] = useState(0);
  const [notepadText, setNotepadText] = useState('');
  const [showNotepad, setShowNotepad] = useState(false);
  const [xpAward, setXpAward] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Built-in Classroom Timer
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [showTimerMenu, setShowTimerMenu] = useState(false);
  const timerWrapperRef = useRef(null);

  // Live Teacher Reactions
  const [floatingReactions, setFloatingReactions] = useState([]);
  const lastReactionIdRef = useRef(0);

  // Synchronized Floating Whiteboard
  const [showWhiteboard, setShowWhiteboard] = useState(false);
  const lastSeenPublishedAtRef = useRef(0);
  const lastResetEpochRef = useRef(null);
  const lastStateDigestRef = useRef('');

  const [whiteboardState, setWhiteboardState] = useState({
    isOpen: false,
    activeNoteIdx: 0,
    notes: [
      { drawing: '', text: '', mode: 'draw' },
      { drawing: '', text: '', mode: 'draw' },
      { drawing: '', text: '', mode: 'draw' }
    ],
    publishedAt: 0
  });

  const [sync, setSync] = useState('saved');
  const [connected, setConnected] = useState(null);
  const queue = useMemo(() => createAnswerQueue(async (blockId, answer) => {
    const data = await apiFetch(`/api/rooms/${roomId}/answer`, {
      method: 'POST', timeoutMs: 8000,
      body: JSON.stringify({ studentId: isTeacher ? 'teacher' : studentId, blockId, answer })
    });
    if (!data?.success) throw new Error('Ответ не сохранён');
  }, setSync), [roomId, isTeacher, studentId]);
  useEffect(() => () => queue.clear(), [queue]);

  const isHomeworkMode = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return !isTeacher && (params.has('homework') || params.has('trainer'));
  }, [isTeacher]);

  const slides = useMemo(() => {
    if (!activeLesson) return [{ id: 's1', title: 'Introduction', blocks: [] }];
    const rawPages = activeLesson.pages;

    if (Array.isArray(rawPages) && rawPages.length > 0) {
      if (rawPages[0] && rawPages[0].type && !Array.isArray(rawPages[0].blocks)) {
        return [{ id: 's1', title: activeLesson.topic || 'Part 1', blocks: rawPages }];
      }
      return rawPages.map((p, idx) => ({
        id: p.id || `s${idx + 1}`,
        title: p.title || `Part ${idx + 1}`,
        blocks: Array.isArray(p.blocks) ? p.blocks : (Array.isArray(p.items) ? p.items : [])
      }));
    }

    if (Array.isArray(activeLesson.blocks) && activeLesson.blocks.length > 0) {
      return [{ id: 's1', title: activeLesson.topic || 'Part 1', blocks: activeLesson.blocks }];
    }

    return [{ id: 's1', title: 'Part 1', blocks: [] }];
  }, [activeLesson]);

  const totalSlides = slides.length;
  const safeSlideIdx = Math.max(0, Math.min(currentSlideIdx, totalSlides - 1));
  const activeSlide = slides[safeSlideIdx] || { blocks: [] };
  const isSyncNeeded = isTeacher && currentSlideIdx !== broadcastSlideIdx;
  const progressPct = Math.round(((safeSlideIdx + 1) / Math.max(1, totalSlides)) * 100);

  // Close timer popover when clicking outside
  useEffect(() => {
    if (!showTimerMenu) return;
    const onDocClick = (e) => {
      if (timerWrapperRef.current && !timerWrapperRef.current.contains(e.target)) {
        setShowTimerMenu(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [showTimerMenu]);

  // Timer Countdown Tick
  useEffect(() => {
    if (!timerRunning || timerSeconds <= 0) return;
    const id = setInterval(() => {
      setTimerSeconds(prev => {
        if (prev <= 1) {
          setTimerRunning(false);
          playReactionSound('👍');
          toast.info('⏰ Время вышло!');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning, timerSeconds, toast]);

  const startPresetTimer = (mins) => {
    setTimerSeconds(mins * 60);
    setTimerRunning(true);
    setShowTimerMenu(false);
  };

  const formatTimer = (secs) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  // Student Identity & Local Cache
  useEffect(() => {
    let sId = localStorage.getItem('ls_student_id');
    if (!sId) {
      sId = 'stu_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
      localStorage.setItem('ls_student_id', sId);
    }
    setStudentId(sId);

    const savedName = localStorage.getItem(`ls_name_${roomId}`) || localStorage.getItem('ls_student_name');
    if (savedName) {
      setStudentName(savedName);
      setHasStarted(true);
    }

    lastResetEpochRef.current = null;
    lastStateDigestRef.current = '';
    setRoomAnswers({});
    const savedAnswers = localStorage.getItem(`ls_ans_${roomId}`);
    if (savedAnswers) {
      try {
        setRoomAnswers(JSON.parse(savedAnswers));
      } catch {}
    }
  }, [roomId]);

  // Student Heartbeat
  useEffect(() => {
    if (isTeacher || !roomId || !studentId || !hasStarted || isHomeworkMode) return;

    const pingHeartbeat = () => {
      fetch(`/api/rooms/${roomId}/heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId, studentName: studentName || 'Student' })
      }).catch(() => {});
    };

    pingHeartbeat();
    const interval = setInterval(pingHeartbeat, 4000);
    return () => clearInterval(interval);
  }, [roomId, studentId, studentName, isTeacher, hasStarted, isHomeworkMode]);

  // Live Co-Op Polling
  useEffect(() => {
    if (!roomId || isHomeworkMode) return;

    let active = true;
    let loading = false;
    const fetchState = async () => {
      if (loading) return;
      loading = true;
      const revision = queue.revision;
      try {
        const data = await apiFetch(`/api/rooms/${roomId}/state`, { timeoutMs: 7000 });
        if (!active) return;
        setConnected(true);
        if (revision !== queue.revision && data.resetEpoch === lastResetEpochRef.current) return;

        const digest = JSON.stringify({
          bp: data.broadcastPage,
          np: data.notepad,
          sa: data.sharedAnswers,
          pt: data.participants,
          oc: data.onlineCount,
          wb: data.whiteboard?.publishedAt,
          rx: data.reaction?.id,
          re: data.resetEpoch
        });

        if (digest === lastStateDigestRef.current) return;
        lastStateDigestRef.current = digest;

        setOnlineCount(data.onlineCount || 0);
        setParticipants(data.participants || {});
        setBroadcastSlideIdx(data.broadcastPage ?? 0);
        if (data.notepad !== undefined) setNotepadText(data.notepad);

        const epoch = data.resetEpoch || 0;
        const epochKey = 'ls_reset_' + roomId;
        const previous = lastResetEpochRef.current ?? Number(localStorage.getItem(epochKey) || 0);
        lastResetEpochRef.current = epoch;
        if (epoch !== previous) localStorage.setItem(epochKey, String(epoch));
        if (epoch > previous) {
          queue.clear();
          setSync('saved');
          setRoomAnswers(data.sharedAnswers || {});
          setIsCompleted(false);
          setFinalScore(null);
          setCurrentSlideIdx(0);
          localStorage.removeItem(`ls_ans_${roomId}`);
          if (!isTeacher) toast.info('Преподаватель сбросил ответы урока.');
        } else if (data.sharedAnswers) {
          const shared = Object.entries(data.sharedAnswers).filter(([id]) => !queue.has(id));
          setRoomAnswers(prev => ({ ...prev, ...Object.fromEntries(shared) }));
        }

        if (data.whiteboard) {
          setWhiteboardState(data.whiteboard);
          if (!isTeacher && data.whiteboard.publishedAt) {
            if (data.whiteboard.publishedAt > lastSeenPublishedAtRef.current) {
              lastSeenPublishedAtRef.current = data.whiteboard.publishedAt;
              setShowWhiteboard(true);
            }
          }
        }

        if (data.reaction?.id && data.reaction.id !== lastReactionIdRef.current) {
          lastReactionIdRef.current = data.reaction.id;
          const emoji = data.reaction.emoji;
          if (emoji) {
            playReactionSound(emoji);
            const newParticles = Array.from({ length: 5 }).map((_, i) => ({
              id: `${data.reaction.id}-${i}-${Math.random()}`,
              emoji,
              left: 50 + (Math.random() * 26 - 13),
              delay: i * 0.12,
              scale: 0.85 + Math.random() * 0.4
            }));
            setFloatingReactions(prev => [...prev, ...newParticles]);
            setTimeout(() => {
              setFloatingReactions(prev => prev.filter(p => !p.id.startsWith(String(data.reaction.id))));
            }, 3200);
          }
        }

        if (!isTeacher && typeof data.broadcastPage === 'number') {
          if (data.broadcastPage !== currentSlideIdxRef.current) {
            setCurrentSlideIdx(data.broadcastPage);
            setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 150);
          }
        }
      } catch {
        if (active) setConnected(false);
      } finally {
        loading = false;
      }
    };

    fetchState();
    const interval = setInterval(fetchState, 1200);
    return () => { active = false; clearInterval(interval); };
  }, [roomId, isTeacher, isHomeworkMode, toast, queue]);

  const handleAnswerChange = (blockId, newVal) => {
    setRoomAnswers(prev => {
      const updated = { ...prev };
      if (newVal === null || newVal === undefined) {
        delete updated[blockId];
      } else {
        updated[blockId] = newVal;
      }
      try {
        localStorage.setItem(`ls_ans_${roomId}`, JSON.stringify(updated));
      } catch {}
      return updated;
    });

    if (roomId && !isHomeworkMode) queue.push(blockId, newVal ?? null);
  };

  const handleBringEveryoneHere = async (targetIdx = safeSlideIdx) => {
    if (!isTeacher || !roomId) return;
    setBroadcastSlideIdx(targetIdx);
    try {
      await apiFetch(`/api/rooms/${roomId}/broadcast`, {
        method: 'POST',
        body: JSON.stringify({
          broadcastPage: targetIdx,
          teacherPage: targetIdx,
          notepad: notepadText
        })
      });
    } catch {}
  };

  const handleSendReaction = async (emoji) => {
    if (!isTeacher || !roomId) return;
    playReactionSound(emoji);

    const reactionPayload = {
      emoji,
      id: Date.now(),
      timestamp: Date.now()
    };

    const newParticles = Array.from({ length: 4 }).map((_, i) => ({
      id: `${reactionPayload.id}-${i}-${Math.random()}`,
      emoji,
      left: 50 + (Math.random() * 20 - 10),
      delay: i * 0.12,
      scale: 0.9 + Math.random() * 0.3
    }));
    setFloatingReactions(prev => [...prev, ...newParticles]);
    setTimeout(() => {
      setFloatingReactions(prev => prev.filter(p => !p.id.startsWith(String(reactionPayload.id))));
    }, 3200);

    try {
      await apiFetch(`/api/rooms/${roomId}/broadcast`, {
        method: 'POST',
        body: JSON.stringify({ reaction: reactionPayload })
      });
    } catch {}
  };

  const handleUpdateWhiteboard = async (updated) => {
    setWhiteboardState(updated);
    if (!isTeacher || !roomId) return;
    try {
      await apiFetch(`/api/rooms/${roomId}/broadcast`, {
        method: 'POST',
        body: JSON.stringify({ whiteboard: updated })
      });
      toast.success('Заметка отправлена ученикам');
    } catch {
      toast.error('Не удалось отправить заметку ученику');
    }
  };

  const handleStartSession = (e) => {
    if (e) e.preventDefault();
    if (!studentName.trim()) return;
    setHasStarted(true);
    localStorage.setItem(`ls_name_${roomId}`, studentName.trim());
    localStorage.setItem('ls_student_name', studentName.trim());
  };

  const handleCopyStudentLink = async () => {
    const url = `${window.location.origin}/?room=${roomId}&role=student`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Ссылка для учеников скопирована!');
    } catch {
      toast.info(url);
    }
  };

  const handleSaveNotepad = async () => {
    if (!isTeacher || !roomId) return;
    try {
      await apiFetch(`/api/rooms/${roomId}/broadcast`, {
        method: 'POST',
        body: JSON.stringify({ notepad: notepadText })
      });
      toast.success('Заметки сохранены');
    } catch {
      toast.error('Ошибка сохранения заметок');
    }
  };

  const handleResetRoom = async () => {
    const ok = await confirm({
      title: 'Сбросить прогресс класса?',
      message: 'Все ответы будут очищены, а слайд вернётся к №1 для всех участников.',
      confirmText: 'Сбросить всё',
      danger: true
    });
    if (!ok) return;

    if (isTeacher) {
      try {
        await apiFetch(`/api/rooms/${roomId}/reset`, { method: 'POST' });
        toast.success('Комната сброшена');
      } catch {
        toast.error('Ошибка сброса комнаты');
        return;
      }
    }

    queue.clear();
    setSync('saved');
    setRoomAnswers({});
    setCurrentSlideIdx(0);
    setBroadcastSlideIdx(0);
    setIsCompleted(false);
    setFinalScore(null);
    localStorage.removeItem(`ls_ans_${roomId}`);

  };

  const handleFinish = async () => {
    if (isTeacher) {
      onExitRoom();
      return;
    }

    const ok = await confirm({
      title: 'Сдать работу?',
      message: 'Ваши ответы будут проверены и отправлены преподавателю.',
      confirmText: 'Сдать ➔'
    });
    if (!ok) return;

    setSubmitting(true);
    try {
      const data = await apiFetch('/api/homework/submit', {
        method: 'POST',
        body: JSON.stringify({
          lessonId: activeLesson?.id || roomId,
          studentId,
          studentName: studentName || 'Student',
          answers: roomAnswers
        })
      });
      playVictorySound();
      triggerConfetti();
      if (data.score !== undefined) setFinalScore(data);
      setIsCompleted(true);
      localStorage.removeItem(`ls_ans_${roomId}`);
      toast.success('Работа успешно сдана!');
    } catch (e) {
      toast.error(e.message || 'Ошибка при отправке работы');
    } finally {
      setSubmitting(false);
    }
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col justify-between h-full gap-6">
      <div className="space-y-6">
        {/* SLIDES RAIL */}
        <div className="space-y-2.5">
          <div className="flex justify-between items-center text-[11px] font-bold text-slate-400 uppercase tracking-wider px-1">
            <span className="flex items-center gap-1.5"><Layers className="w-3.5 h-3.5" /><span>Слайды</span></span>
            <span>{safeSlideIdx + 1} / {totalSlides}</span>
          </div>

          <div className="max-h-64 overflow-y-auto space-y-1 pr-1">
            {slides.map((s, idx) => {
              const isTeacherViewing = safeSlideIdx === idx;
              const isBroadcast = broadcastSlideIdx === idx;

              return (
                <button
                  key={s.id || idx}
                  type="button"
                  onClick={() => {
                    setCurrentSlideIdx(idx);
                    setSidebarOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold transition flex items-center justify-between cursor-pointer border ${
                    isTeacherViewing
                      ? 'bg-indigo-50 border-indigo-200 text-indigo-900 font-bold'
                      : 'bg-transparent border-transparent text-slate-600 hover:bg-slate-100/80'
                  }`}
                >
                  <span className="truncate max-w-[180px] flex items-center gap-2">
                    <span className={`w-5 h-5 rounded-md text-[10px] font-bold flex items-center justify-center shrink-0 ${
                      isTeacherViewing ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'
                    }`}>
                      {idx + 1}
                    </span>
                    <span className="truncate">{s.title}</span>
                  </span>
                  {isBroadcast && (
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" title="Ученики видят этот слайд" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* STUDENTS LIST */}
        <div className="space-y-3 pt-4 border-t border-slate-100">
          <div className="flex justify-between items-center text-[11px] font-bold text-slate-400 uppercase tracking-wider px-1">
            <span className="flex items-center gap-1.5"><Users className="w-3.5 h-3.5" /><span>Участники ({onlineCount})</span></span>
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          </div>

          <button
            type="button"
            onClick={handleCopyStudentLink}
            className="w-full py-2.5 px-3 bg-indigo-50/70 hover:bg-indigo-100/80 border border-indigo-200/70 text-indigo-700 text-xs font-bold rounded-xl transition cursor-pointer flex items-center justify-center gap-1.5"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Пригласить ученика</span>
          </button>

          <div className="max-h-36 overflow-y-auto space-y-1.5">
            {Object.keys(participants).length === 0 ? (
              <p className="text-[11px] text-slate-400 italic px-1">Ожидание подключения...</p>
            ) : (
              Object.values(participants).map(p => (
                <div key={p.id} className="flex items-center justify-between text-xs py-1.5 px-2.5 bg-slate-50 rounded-xl border border-slate-100">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 font-bold text-[10px] flex items-center justify-center shrink-0">
                      {(p.name || 'S').charAt(0).toUpperCase()}
                    </span>
                    <span className="font-semibold text-slate-700 truncate">{p.name}</span>
                  </div>
                  <span className={`w-2 h-2 rounded-full shrink-0 ${p.isOnline ? 'bg-emerald-500' : 'bg-slate-300'}`} title={p.isOnline ? 'Онлайн' : 'Офлайн'} />
                </div>
              ))
            )}
          </div>
        </div>

        {/* XP AWARD WIDGET */}
        <div className="pt-4 border-t border-slate-100 flex items-center justify-between px-1">
          <span className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
            <Star className="w-4 h-4 text-amber-500" />
            <span>Бонус XP</span>
          </span>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => setXpAward(Math.max(0, xpAward - 1))} className="w-7 h-7 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center justify-center cursor-pointer transition">
              <Minus className="w-3.5 h-3.5 text-slate-700" />
            </button>
            <span className="font-extrabold text-xs px-1.5 text-indigo-700 min-w-[2.5rem] text-center">{xpAward} XP</span>
            <button type="button" onClick={() => setXpAward(xpAward + 1)} className="w-7 h-7 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center justify-center cursor-pointer transition">
              <Plus className="w-3.5 h-3.5 text-slate-700" />
            </button>
          </div>
        </div>
      </div>

      {/* FOOTER TOOLS */}
      <div className="pt-4 border-t border-slate-100 flex gap-2">
        <button
          type="button"
          onClick={() => { setShowNotepad(!showNotepad); setSidebarOpen(false); }}
          className={`flex-1 py-2.5 rounded-xl text-xs font-bold cursor-pointer transition flex items-center justify-center gap-1.5 border ${
            showNotepad ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
          }`}
        >
          <StickyNote className="w-3.5 h-3.5" />
          <span>Заметки</span>
        </button>
        <button
          type="button"
          onClick={handleResetRoom}
          className="px-3 py-2.5 text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 rounded-xl text-xs font-bold cursor-pointer transition flex items-center justify-center"
          title="Сбросить все ответы"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-calm-canvas flex flex-col font-sans w-full max-w-full overflow-x-hidden relative">
      <style>{`
        @keyframes floatUp {
          0% { transform: translateY(0) scale(0.6); opacity: 0; }
          15% { opacity: 1; transform: translateY(-40px) scale(1.15); }
          80% { opacity: 0.9; }
          100% { transform: translateY(-380px) scale(1.3); opacity: 0; }
        }
      `}</style>

      {/* FLOATING REACTION PARTICLES */}
      {floatingReactions.map(p => (
        <div
          key={p.id}
          style={{
            left: `${p.left}%`,
            animation: 'floatUp 2.8s cubic-bezier(0.2, 0.8, 0.2, 1) forwards',
            animationDelay: `${p.delay}s`,
            transform: `scale(${p.scale})`
          }}
          className="fixed bottom-16 pointer-events-none z-50 text-4xl sm:text-5xl select-none drop-shadow-md"
        >
          {p.emoji}
        </div>
      ))}

      {/* SYNCHRONIZED WHITEBOARD */}
      {showWhiteboard && (
        <FloatingWhiteboard
          isTeacher={isTeacher}
          whiteboardState={whiteboardState}
          onUpdate={handleUpdateWhiteboard}
          onClose={() => setShowWhiteboard(false)}
        />
      )}

      {/* STUDENT GUEST ENTRY MODAL */}
      {!hasStarted && !isTeacher && (
        <div className="fixed inset-0 bg-slate-900/65 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <form onSubmit={handleStartSession} className="bg-white p-8 rounded-3xl max-w-md w-full text-center space-y-5 shadow-2xl border border-slate-100 animate-slide-up">
            <div className="w-14 h-14 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center mx-auto text-2xl font-bold">
              👋
            </div>
            <div>
              <h3 className="text-2xl font-extrabold text-slate-900">{activeLesson.title}</h3>
              <p className="text-slate-500 text-xs mt-1">Введите ваше имя для входа в урок:</p>
            </div>
            <input
              autoFocus
              type="text"
              value={studentName}
              onChange={e => setStudentName(e.target.value)}
              placeholder="Ваше имя..."
              className="w-full px-4 py-3 bg-slate-50 border border-slate-300 focus:bg-white rounded-2xl text-center font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="submit"
              disabled={!studentName.trim()}
              className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-2xl text-sm transition shadow-md disabled:opacity-40 cursor-pointer"
            >
              Войти в урок ➔
            </button>
          </form>
        </div>
      )}

      {/* MOBILE TEACHER SIDEBAR DRAWER */}
      {isTeacher && sidebarOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs" onClick={() => setSidebarOpen(false)} />
          <aside className="relative w-4/5 max-w-xs bg-white h-full p-5 flex flex-col justify-between shadow-2xl overflow-y-auto z-10">
            <div className="flex justify-between items-center pb-3 mb-4 border-b border-slate-100">
              <span className="font-extrabold text-sm text-slate-900">Управление уроком</span>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {isCompleted ? (
        <div className="max-w-lg mx-auto my-auto p-8 sm:p-10 bg-white rounded-3xl border border-slate-200 text-center shadow-xl space-y-4 m-4 animate-slide-up">
          <div className="text-6xl animate-bounce">🎉</div>
          <h2 className="text-3xl font-extrabold text-slate-900">Отличная работа!</h2>
          <p className="text-slate-600 text-sm font-medium">Ваши ответы сохранены и отправлены преподавателю.</p>

          <div className="bg-emerald-50 border border-emerald-200 p-5 rounded-2xl my-4 text-center space-y-1">
            <p className="text-emerald-800 font-bold text-xs uppercase tracking-wider">
              Выполнено блоков: {Object.keys(roomAnswers).length}
            </p>
            {finalScore?.score !== undefined && (
              <p className="text-3xl font-extrabold text-emerald-600 mt-1">
                {finalScore.total_questions ? <>{finalScore.score} / {finalScore.total_questions} ({finalScore.percentage}%)</> : 'На проверке'}
              </p>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
            <button
              type="button"
              onClick={() => { setIsCompleted(false); setCurrentSlideIdx(0); }}
              className="px-6 py-3 bg-slate-100 text-slate-700 font-bold rounded-2xl text-xs hover:bg-slate-200 transition cursor-pointer"
            >
              🔄 Просмотреть урок
            </button>
            <button
              type="button"
              onClick={onExitRoom}
              className="px-6 py-3 bg-indigo-600 text-white font-bold rounded-2xl text-xs hover:bg-indigo-700 transition cursor-pointer"
            >
              🏠 На главную
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-screen w-full min-w-0">

          {/* FULL-WIDTH MODERN STICKY TOP BAR (NO overflow-hidden SO POPOVERS NEVER CLIP!) */}
          <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-slate-200/80">
            <div className="px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
              {/* LEFT: MENU + TITLE + SLIDE INDICATOR */}
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                {isTeacher && (
                  <button
                    type="button"
                    onClick={() => setSidebarOpen(true)}
                    className="md:hidden w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <Menu className="w-4 h-4" />
                  </button>
                )}

                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate leading-tight">
                    {activeLesson.title}
                  </h2>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 font-medium">
                    <span className="hidden sm:inline truncate">{isTeacher ? 'Преподаватель' : (studentName || 'Гость')}</span>
                    <span className="hidden sm:inline">&bull;</span>
                    <span className="text-indigo-600 font-bold whitespace-nowrap"><span className="hidden sm:inline">Слайд</span> {safeSlideIdx + 1} / {totalSlides}</span>
                    {!isHomeworkMode && (
                      <span role="status" className={connected && sync === 'saved' ? 'text-emerald-700' : 'text-amber-700'}>
                        {sync === 'retry' ? 'Повторяем отправку…' : connected === false ? 'Нет связи' :
                          sync === 'saving' ? 'Сохраняем…' : connected ? 'В сети' : 'Подключение…'}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* RIGHT: TIMER + SYNC + FINISH + EXIT */}
              <div className="flex items-center gap-2 shrink-0">
                {/* 1-CLICK TEACHER SLIDE SYNC */}
                {isTeacher && (
                  <button
                    type="button"
                    onClick={() => handleBringEveryoneHere(safeSlideIdx)}
                    className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                      isSyncNeeded
                        ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-xs animate-pulse'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                    title="Переключить всех учеников на ваш текущий слайд"
                  >
                    {isSyncNeeded ? <Radio className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5 text-emerald-600" />}
                    <span>{isSyncNeeded ? `Всех на #${safeSlideIdx + 1}` : 'Синхр.'}</span>
                  </button>
                )}

                {/* UNCLIPPED TIMER POPOVER */}
                <div ref={timerWrapperRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setShowTimerMenu(!showTimerMenu)}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 cursor-pointer ${
                      timerRunning
                        ? 'bg-amber-50 border-amber-300 text-amber-800 shadow-2xs'
                        : timerSeconds > 0
                        ? 'bg-indigo-50 border-indigo-200 text-indigo-800'
                        : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                    title="Таймер"
                  >
                    <Timer className="w-3.5 h-3.5" />
                    <span className={timerSeconds > 0 ? 'tabular-nums' : 'hidden sm:inline'}>{timerSeconds > 0 ? formatTimer(timerSeconds) : 'Таймер'}</span>
                  </button>

                  {showTimerMenu && (
                    <div className="absolute -right-20 min-[420px]:-right-32 sm:right-0 top-full mt-2 w-56 bg-white border border-slate-200 rounded-2xl shadow-2xl p-3 space-y-2.5 z-50 animate-slide-up">
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        <span>Таймер задания</span>
                        {timerSeconds > 0 && (
                          <span className="text-indigo-600 font-extrabold tabular-nums">{formatTimer(timerSeconds)}</span>
                        )}
                      </div>

                      <div className="grid grid-cols-4 gap-1.5">
                        {[1, 2, 3, 5].map(m => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => startPresetTimer(m)}
                            className="py-2 bg-indigo-50 hover:bg-indigo-600 hover:text-white text-indigo-700 rounded-xl text-xs font-extrabold cursor-pointer transition"
                          >
                            {m}m
                          </button>
                        ))}
                      </div>

                      {timerSeconds > 0 && (
                        <div className="flex gap-1.5 pt-1 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => setTimerRunning(!timerRunning)}
                            className="flex-1 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                          >
                            {timerRunning ? <><Pause className="w-3 h-3" /><span>Пауза</span></> : <><Play className="w-3 h-3" /><span>Старт</span></>}
                          </button>
                          <button
                            type="button"
                            onClick={() => { setTimerSeconds(0); setTimerRunning(false); setShowTimerMenu(false); }}
                            className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl text-xs font-bold flex items-center justify-center cursor-pointer"
                            title="Сбросить таймер"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={submitting}
                  title={isTeacher ? 'Завершить' : 'Сдать'}
                  onClick={handleFinish}
                  className="px-3.5 sm:px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl cursor-pointer shadow-xs transition disabled:opacity-50 flex items-center gap-1.5"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span className="sr-only min-[420px]:not-sr-only">{isTeacher ? 'Завершить' : submitting ? 'Отправка...' : 'Сдать'}</span>
                </button>

                <button
                  type="button"
                  onClick={onExitRoom}
                  className="p-2 border border-slate-200 hover:bg-slate-100 text-slate-500 hover:text-slate-800 rounded-xl cursor-pointer transition"
                  title="Выйти из комнаты"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* PROGRESS BAR */}
            <div className="h-0.5 w-full bg-slate-100">
              <div
                className="h-full bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </header>

          {/* WORKSPACE BODY: SIDEBAR + OPEN EDITORIAL STAGE */}
          <div className="flex-1 flex min-w-0">
            {isTeacher && (
              <aside className="hidden md:block w-72 bg-white border-r border-slate-200/80 p-4 shrink-0">
                <div className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto">
                  {renderSidebarContent()}
                </div>
              </aside>
            )}

            <main className="flex-1 flex flex-col justify-between p-4 sm:p-8 max-w-3xl mx-auto w-full min-w-0 pb-28">
              <div className="space-y-6 min-w-0">
                {/* SLIDE TITLE PILL */}
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-slate-200/90 text-xs font-bold text-slate-600 shadow-2xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                    {activeSlide.title}
                  </span>
                </div>

                {/* TEACHER NOTEPAD DRAWER */}
                {isTeacher && showNotepad && (
                  <div className="bg-amber-50/95 border border-amber-200 p-4 rounded-2xl space-y-2.5 shadow-xs animate-fade-in">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-extrabold text-amber-950 uppercase tracking-wider flex items-center gap-1.5">
                        <StickyNote className="w-3.5 h-3.5" />
                        <span>Быстрые заметки урока</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleSaveNotepad}
                          className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold cursor-pointer transition"
                        >
                          Сохранить
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowNotepad(false)}
                          className="p-1 text-amber-800 hover:bg-amber-100 rounded-lg cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows="3"
                      value={notepadText}
                      onChange={e => setNotepadText(e.target.value)}
                      placeholder="Записывайте новые фразы, исправления ошибок..."
                      className="w-full p-3 bg-white border border-amber-200 rounded-xl text-xs font-mono text-slate-800 outline-none"
                    />
                  </div>
                )}

                {/* OPEN CALM LESSON CANVAS (NO DOUBLE-NESTED WHITE BOX!) */}
                <div className="space-y-5 min-h-[360px] w-full min-w-0">
                  {activeSlide.blocks.length === 0 ? (
                    <div className="bg-white rounded-3xl border border-slate-200/80 text-center py-20 text-slate-400">
                      <p className="font-bold text-sm">На этом слайде пока нет заданий.</p>
                    </div>
                  ) : (
                    activeSlide.blocks.map((b, idx) => {
                      const blockId = b.id || `s${safeSlideIdx}-b${idx}`;
                      return (
                        <NumberedBlock pages={slides} index={safeSlideIdx} position={idx}
                          key={blockId}
                          block={{ ...b, id: blockId }}
                          value={roomAnswers[blockId]}
                          onChange={val => handleAnswerChange(blockId, val)}
                          isTeacher={isTeacher}
                        />
                      );
                    })
                  )}
                </div>
              </div>

              {/* BOTTOM SLIDE NAVIGATION */}
              <div className="flex justify-between items-center pt-8 pb-2 gap-3 border-t border-slate-200/70 mt-10">
                <button
                  type="button"
                  disabled={safeSlideIdx === 0}
                  onClick={() => {
                    const prev = Math.max(0, safeSlideIdx - 1);
                    setCurrentSlideIdx(prev);
                    if (isTeacher) handleBringEveryoneHere(prev);
                  }}
                  className="px-4 sm:px-5 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold rounded-2xl text-xs transition disabled:opacity-30 cursor-pointer shadow-2xs flex items-center gap-1.5"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Назад</span>
                </button>

                <div className="hidden sm:flex items-center gap-1.5">
                  {slides.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      disabled={!isTeacher && !isHomeworkMode}
                      onClick={() => {
                        if (!isTeacher && !isHomeworkMode) return;
                        setCurrentSlideIdx(idx);
                        if (isTeacher) handleBringEveryoneHere(idx);
                      }}
                      className={`h-2 rounded-full transition-all ${
                        idx === safeSlideIdx
                          ? 'w-6 bg-indigo-600'
                          : 'w-2 bg-slate-300 hover:bg-slate-400'
                      }`}
                    />
                  ))}
                </div>

                <button
                  type="button"
                  disabled={safeSlideIdx === totalSlides - 1}
                  onClick={() => {
                    const next = Math.min(totalSlides - 1, safeSlideIdx + 1);
                    setCurrentSlideIdx(next);
                    if (isTeacher) handleBringEveryoneHere(next);
                  }}
                  className="px-5 sm:px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-2xl text-xs transition disabled:opacity-30 shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <span>Далее</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </main>
          </div>
        </div>
      )}

      {/* SLEEK DARK-GLASS TEACHER FLOATING DOCK */}
      {isTeacher && hasStarted && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 bg-slate-900/95 backdrop-blur-md px-3 py-1.5 rounded-full border border-slate-700/80 shadow-2xl flex items-center gap-1.5 select-none animate-fade-in">
          <div className="flex items-center gap-1">
            {['👍', '❤️', '❓', '❌'].map(emoji => (
              <button
                key={emoji}
                type="button"
                onClick={() => handleSendReaction(emoji)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 hover:scale-110 active:scale-95 transition text-base flex items-center justify-center cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>

          <div className="w-px h-5 bg-slate-700 mx-1" />

          <button
            type="button"
            onClick={() => setShowWhiteboard(!showWhiteboard)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
              showWhiteboard
                ? 'bg-amber-400 text-slate-950'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Доска</span>
          </button>

          <button
            type="button"
            onClick={() => setShowNotepad(!showNotepad)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
              showNotepad
                ? 'bg-indigo-500 text-white'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <StickyNote className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Заметки</span>
          </button>
        </div>
      )}
    </div>
  );
};
