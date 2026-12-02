import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { BlockRenderer } from './BlockRenderer.jsx';
import { triggerConfetti, playVictorySound, playReactionSound } from '../utils/sounds.js';
import { FloatingWhiteboard } from './FloatingWhiteboard.jsx';
import { apiFetch, getAuthHeaders } from '../utils/api.js';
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

  // Built-in Classroom Timer (Seconds)
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [showTimerMenu, setShowTimerMenu] = useState(false);

  // Live Teacher Reactions
  const [floatingReactions, setFloatingReactions] = useState([]);
  const lastReactionIdRef = useRef(0);

  // Synchronized Floating Whiteboard
  const [showWhiteboard, setShowWhiteboard] = useState(false);
  const lastSeenPublishedAtRef = useRef(0);
  const lastResetEpochRef = useRef(0);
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

  const debounceTimersRef = useRef({});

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

  // Live Co-Op Polling (Diff-checked to prevent unnecessary re-renders)
  useEffect(() => {
    if (!roomId || isHomeworkMode) return;

    const fetchState = async () => {
      try {
        const res = await fetch(`/api/rooms/${roomId}/state`);
        if (!res.ok) return;
        const data = await res.json();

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

        if (data.sharedAnswers && typeof data.sharedAnswers === 'object') {
          setRoomAnswers(prev => ({
            ...prev,
            ...data.sharedAnswers
          }));
        }

        // Synchronized reset wipe
        if (!isTeacher && data.resetEpoch) {
          if (lastResetEpochRef.current === 0) {
            lastResetEpochRef.current = data.resetEpoch;
          } else if (data.resetEpoch > lastResetEpochRef.current) {
            lastResetEpochRef.current = data.resetEpoch;
            setRoomAnswers({});
            setIsCompleted(false);
            setCurrentSlideIdx(0);
            localStorage.removeItem(`ls_ans_${roomId}`);
            toast.info('Преподаватель сбросил ответы урока.');
          }
        }

        // Whiteboard auto-sync
        if (data.whiteboard) {
          setWhiteboardState(data.whiteboard);
          if (!isTeacher && data.whiteboard.publishedAt) {
            if (data.whiteboard.publishedAt > lastSeenPublishedAtRef.current) {
              lastSeenPublishedAtRef.current = data.whiteboard.publishedAt;
              setShowWhiteboard(true);
            }
          }
        }

        // Reaction bubbles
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

        // Teacher page broadcast
        if (!isTeacher && typeof data.broadcastPage === 'number') {
          if (data.broadcastPage !== currentSlideIdxRef.current) {
            setCurrentSlideIdx(data.broadcastPage);
            setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 150);
          }
        }
      } catch {}
    };

    fetchState();
    const interval = setInterval(fetchState, 1200);
    return () => clearInterval(interval);
  }, [roomId, isTeacher, isHomeworkMode, toast]);

  const syncAnswerToServer = useCallback((blockId, answerVal) => {
    if (!roomId || isHomeworkMode) return;

    if (debounceTimersRef.current[blockId]) {
      clearTimeout(debounceTimersRef.current[blockId]);
    }

    debounceTimersRef.current[blockId] = setTimeout(() => {
      fetch(`/api/rooms/${roomId}/answer`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          studentId: isTeacher ? 'teacher' : studentId,
          blockId,
          answer: answerVal
        })
      }).catch(() => {});
    }, 180);
  }, [roomId, studentId, isTeacher, isHomeworkMode]);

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

    syncAnswerToServer(blockId, newVal);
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
    } catch (e) {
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
      toast.success('Заметки сохранены на доске');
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

    setRoomAnswers({});
    setCurrentSlideIdx(0);
    setBroadcastSlideIdx(0);
    setIsCompleted(false);
    setFinalScore(null);
    localStorage.removeItem(`ls_ans_${roomId}`);

    if (isTeacher) {
      try {
        await apiFetch(`/api/rooms/${roomId}/reset`, { method: 'POST' });
        toast.success('Комната сброшена');
      } catch {
        toast.error('Ошибка сброса комнаты');
      }
    }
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
    <>
      <div className="space-y-5">
        <button
          type="button"
          onClick={() => handleBringEveryoneHere(safeSlideIdx)}
          className={`w-full py-3 px-4 rounded-2xl font-extrabold text-xs transition flex items-center justify-center gap-2 shadow-xs cursor-pointer ${
            isSyncNeeded
              ? 'bg-amber-500 hover:bg-amber-600 text-white animate-pulse'
              : 'bg-indigo-600 hover:bg-indigo-700 text-white'
          }`}
        >
          <span>{isSyncNeeded ? '🚀' : '✓'}</span>
          <span>{isSyncNeeded ? `Всех на Слайд #${safeSlideIdx + 1}` : 'Ученики на этом слайде'}</span>
        </button>

        {/* SLIDES LIST */}
        <div className="space-y-2">
          <div className="flex justify-between items-center text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
            <span>Слайды ({totalSlides})</span>
            <span>{safeSlideIdx + 1} / {totalSlides}</span>
          </div>

          <div className="max-h-60 overflow-y-auto space-y-1 pr-1">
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
                  className={`w-full text-left p-2.5 rounded-xl text-xs font-bold transition flex items-center justify-between cursor-pointer border ${
                    isTeacherViewing
                      ? 'bg-indigo-50 border-indigo-200 text-indigo-900 shadow-2xs'
                      : 'bg-slate-50 border-transparent text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <span className="truncate max-w-[175px]">#{idx + 1} {s.title}</span>
                  {isBroadcast && (
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" title="Активный слайд у учеников" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* STUDENTS LIST */}
        <div className="space-y-2.5 pt-3 border-t border-slate-100">
          <div className="flex justify-between items-center text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
            <span>Ученики ({onlineCount})</span>
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          </div>

          <button
            type="button"
            onClick={handleCopyStudentLink}
            className="w-full py-2 px-3 bg-slate-50 hover:bg-indigo-50 border border-slate-200 text-indigo-700 text-xs font-bold rounded-xl transition cursor-pointer flex items-center justify-center gap-1.5"
          >
            🔗 Скопировать ссылку
          </button>

          <div className="max-h-32 overflow-y-auto space-y-1">
            {Object.keys(participants).length === 0 ? (
              <p className="text-[11px] text-slate-400 italic">Ожидание подключения...</p>
            ) : (
              Object.values(participants).map(p => (
                <div key={p.id} className="flex items-center justify-between text-xs py-1.5 px-2.5 bg-slate-50 rounded-xl">
                  <span className="font-bold text-slate-700 truncate max-w-[125px]">{p.name}</span>
                  <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                    p.isOnline ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-500'
                  }`}>
                    {p.isOnline ? 'Онлайн' : 'Офлайн'}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="pt-4 border-t border-slate-100 flex gap-2">
        <button
          type="button"
          onClick={() => { setShowNotepad(!showNotepad); setSidebarOpen(false); }}
          className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer transition"
        >
          📝 Заметки
        </button>
        <button
          type="button"
          onClick={handleResetRoom}
          className="px-3 py-2.5 text-rose-600 hover:bg-rose-50 rounded-xl text-xs font-bold cursor-pointer transition"
          title="Сбросить все ответы"
        >
          🔄
        </button>
      </div>
    </>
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
          <aside className="relative w-4/5 max-w-xs bg-white h-full p-5 flex flex-col justify-between shadow-2xl overflow-y-auto space-y-6 z-10">
            <div className="flex justify-between items-center pb-2 border-b border-slate-100">
              <span className="font-extrabold text-sm text-slate-900">👨‍🏫 Панель Учителя</span>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center justify-center cursor-pointer"
              >
                ✕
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
                {finalScore.score} / {finalScore.total_questions || '-'} pts ({finalScore.percentage ?? 0}%)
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
        <div className="flex-1 flex flex-col md:flex-row min-h-screen w-full min-w-0">
          {isTeacher && (
            <aside className="hidden md:flex w-72 bg-white border-r border-slate-200/90 p-5 flex-col justify-between shrink-0 space-y-6">
              {renderSidebarContent()}
            </aside>
          )}

          <main className="flex-1 flex flex-col justify-between p-3 sm:p-6 md:p-8 max-w-4xl mx-auto w-full min-w-0 pb-24">
            <div className="space-y-4 sm:space-y-5 min-w-0">

              {/* MODERN CALM ROOM HEADER WITH PROGRESS BAR & TIMER */}
              <div className="bg-white/95 backdrop-blur-sm rounded-3xl border border-slate-200/90 shadow-xs overflow-hidden">
                <div className="p-3.5 sm:p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {isTeacher && (
                        <button
                          type="button"
                          onClick={() => setSidebarOpen(true)}
                          className="md:hidden px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-extrabold text-xs rounded-xl cursor-pointer shrink-0"
                        >
                          ☰
                        </button>
                      )}
                      <h2 className="text-base sm:text-xl font-extrabold text-slate-900 leading-snug truncate">
                        {activeLesson.title}
                      </h2>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] sm:text-xs text-slate-400 font-medium mt-0.5">
                      <span>{isTeacher ? '👨‍🏫 Преподаватель' : `🧑‍🎓 ${studentName || 'Гость'}`}</span>
                      <span>&bull;</span>
                      <span className="text-indigo-600 font-bold">Слайд {safeSlideIdx + 1} из {totalSlides}</span>
                      {!isHomeworkMode && (
                        <span className="inline-flex items-center gap-1 text-emerald-600 font-bold">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          Live
                        </span>
                      )}
                    </div>
                  </div>

                  {/* TIMER + ACTIONS */}
                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center flex-wrap">
                    {/* CLASSROOM TIMER PILL */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => {
                          if (timerSeconds > 0) setTimerRunning(!timerRunning);
                          else setShowTimerMenu(!showTimerMenu);
                        }}
                        className={`px-3 py-2 rounded-xl text-xs font-extrabold border transition flex items-center gap-1.5 cursor-pointer ${
                          timerRunning
                            ? 'bg-amber-50 border-amber-300 text-amber-800'
                            : timerSeconds > 0
                            ? 'bg-slate-100 border-slate-200 text-slate-700'
                            : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-600'
                        }`}
                        title="Таймер для заданий"
                      >
                        <span>⏱️</span>
                        <span>{timerSeconds > 0 ? formatTimer(timerSeconds) : 'Таймер'}</span>
                      </button>

                      {showTimerMenu && (
                        <div className="absolute right-0 mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-xl p-2 flex gap-1 z-40 animate-fade-in">
                          {[1, 2, 3, 5].map(m => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => startPresetTimer(m)}
                              className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-600 hover:text-white text-indigo-700 rounded-xl text-xs font-extrabold cursor-pointer transition"
                            >
                              {m}m
                            </button>
                          ))}
                          {timerSeconds > 0 && (
                            <button
                              type="button"
                              onClick={() => { setTimerSeconds(0); setTimerRunning(false); setShowTimerMenu(false); }}
                              className="px-2 py-1.5 text-rose-600 hover:bg-rose-50 rounded-xl text-xs font-bold cursor-pointer"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleFinish}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold rounded-xl cursor-pointer shadow-xs transition disabled:opacity-50"
                    >
                      {isTeacher ? '🏁 Завершить' : submitting ? '⌛ Отправка...' : '🏁 Сдать работу'}
                    </button>
                    <button
                      type="button"
                      onClick={onExitRoom}
                      className="px-3 py-2 border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-bold rounded-xl cursor-pointer transition"
                    >
                      Выйти
                    </button>
                  </div>
                </div>

                {/* SLEEK SLIDE PROGRESS LINE */}
                <div className="h-1 w-full bg-slate-100">
                  <div
                    className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              {/* TEACHER NOTEPAD DRAWER */}
              {isTeacher && showNotepad && (
                <div className="bg-amber-50/90 border border-amber-200 p-4 rounded-2xl space-y-2 shadow-xs animate-fade-in">
                  <div className="flex justify-between items-center">
                    <span className="text-xs font-extrabold text-amber-950 uppercase tracking-wider">📝 Доска заметок</span>
                    <button
                      type="button"
                      onClick={handleSaveNotepad}
                      className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold cursor-pointer transition"
                    >
                      Сохранить
                    </button>
                  </div>
                  <textarea
                    rows="3"
                    value={notepadText}
                    onChange={e => setNotepadText(e.target.value)}
                    placeholder="Записывайте новые фразы, исправления ошибок..."
                    className="w-full p-2.5 bg-white border border-amber-300 rounded-xl text-xs font-mono text-slate-800 outline-none"
                  />
                </div>
              )}

              {/* MAIN LESSON CONTENT STAGE */}
              <div className="bg-white p-4 sm:p-8 rounded-3xl border border-slate-200/90 shadow-soft space-y-6 min-h-[350px] w-full min-w-0 overflow-x-hidden">
                {activeSlide.blocks.length === 0 ? (
                  <div className="text-center py-20 text-slate-400">
                    <span className="text-4xl block mb-2">📄</span>
                    <p className="font-bold">На этом слайде пока нет заданий.</p>
                  </div>
                ) : (
                  activeSlide.blocks.map((b, idx) => {
                    const blockId = b.id || `s${safeSlideIdx}-b${idx}`;
                    return (
                      <BlockRenderer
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

              {isTeacher && (
                <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 flex items-center justify-between shadow-2xs">
                  <div className="flex items-center gap-2">
                    <span className="text-lg">⭐</span>
                    <span className="text-xs font-bold text-slate-700">Наградить баллами XP:</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setXpAward(Math.max(0, xpAward - 1))} className="w-7 h-7 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg font-bold cursor-pointer">-</button>
                    <span className="font-extrabold text-sm px-2 text-indigo-700">{xpAward} XP</span>
                    <button type="button" onClick={() => setXpAward(xpAward + 1)} className="w-7 h-7 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg font-bold cursor-pointer">+</button>
                  </div>
                </div>
              )}
            </div>

            {/* BOTTOM SLIDE NAVIGATION */}
            <div className="flex justify-between items-center pt-6 pb-2 gap-3">
              <button
                type="button"
                disabled={safeSlideIdx === 0}
                onClick={() => {
                  const prev = Math.max(0, safeSlideIdx - 1);
                  setCurrentSlideIdx(prev);
                  if (isTeacher) handleBringEveryoneHere(prev);
                }}
                className="px-5 sm:px-6 py-3 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-extrabold rounded-2xl text-xs transition disabled:opacity-30 cursor-pointer shadow-2xs"
              >
                ← Назад
              </button>

              {/* SLIDE DOTS */}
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
                className="px-6 sm:px-8 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-2xl text-xs transition disabled:opacity-30 shadow-md cursor-pointer"
              >
                Далее →
              </button>
            </div>
          </main>
        </div>
      )}

      {/* TEACHER FLOATING LIVE REACTION & WHITEBOARD BAR */}
      {isTeacher && hasStarted && (
        <div className="fixed bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 z-40 bg-white/95 backdrop-blur-md px-3 py-1.5 rounded-full border border-slate-200/90 shadow-2xl flex items-center gap-1.5 select-none animate-fade-in">
          <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider px-1.5 hidden sm:inline">
            Реакция:
          </span>

          {['👍', '❤️', '❓', '❌'].map(emoji => (
            <button
              key={emoji}
              type="button"
              onClick={() => handleSendReaction(emoji)}
              className="w-9 h-9 rounded-full bg-slate-50 hover:bg-indigo-50 hover:scale-110 active:scale-95 transition text-lg flex items-center justify-center cursor-pointer shadow-2xs border border-slate-200/70"
            >
              {emoji}
            </button>
          ))}

          <div className="w-px h-5 bg-slate-200 mx-1" />

          <button
            type="button"
            onClick={() => setShowWhiteboard(!showWhiteboard)}
            className={`px-3 py-1.5 rounded-full text-xs font-extrabold transition cursor-pointer flex items-center gap-1.5 ${
              showWhiteboard
                ? 'bg-amber-400 text-amber-950 shadow-xs border border-amber-300'
                : 'bg-slate-100 hover:bg-amber-100 text-slate-700'
            }`}
          >
            <span>📌</span>
            <span className="hidden sm:inline">Доска</span>
          </button>
        </div>
      )}
    </div>
  );
};
