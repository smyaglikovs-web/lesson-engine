import { normalizePageIndex, reconcileSharedAnswers, isNewTeacherBroadcast } from '../utils/classroomUx.js';
import { resolveRoomMode, roomDraftKey } from '../utils/classroomMode.js';
import { createRoomStorage } from '../utils/roomStorage.js';
import { createAnswerQueue } from '../utils/answerQueue.js';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Timer, Play, Pause, RotateCcw, Users, Link2, StickyNote,
  Menu, X, ChevronLeft, ChevronRight, Check, Radio, Flag,
  LogOut, PenTool, Star, Plus, Minus, Layers, Volume2, VolumeX
} from 'lucide-react';
import { NumberedBlock } from './BlockRenderer.jsx';
import { normalizeBlockType } from '../../lessonInput.js';
import './room-scrapbook.css';
import { triggerConfetti, playVictorySound, playReactionSound, getSoundMuted, setSoundMuted, subscribeSoundMuted, unlockSounds } from '../utils/sounds.js';
import { ReactionSticker, PAPER_REACTION_LABELS } from './ReactionSticker.jsx';
import { FloatingWhiteboard } from './FloatingWhiteboard.jsx';
import { apiFetch } from '../utils/api.js';
import { useFeedback } from './ui/FeedbackProvider.jsx';

// Purely decorative paper collage; never competes with the lesson content.
const LessonPaperArt = () => (
  <svg className="scrap-art" viewBox="0 0 310 224" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <pattern id="scrap-dots" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.25" fill="#192441" opacity=".24"/></pattern>
      <filter id="scrap-shadow" x="-25%" y="-25%" width="150%" height="150%"><feDropShadow dx="3" dy="5" stdDeviation="0" floodColor="#192441" floodOpacity=".65"/></filter>
    </defs>
    <path d="M37 127c22-70 71-104 155-80 69 20 85 98 27 147" stroke="#ffe347" strokeWidth="2" strokeDasharray="5 6" strokeLinecap="round"/>
    <g transform="translate(43 32) rotate(-13 77 63)" filter="url(#scrap-shadow)">
      <path d="M5 5 17 2 28 5 40 1 54 4 65 0 79 4 92 1 106 5 123 0 144 3 148 121 132 126 116 122 103 127 89 123 73 127 55 124 40 128 25 124 4 128Z" fill="#ffdb39" stroke="#192441" strokeWidth="2" strokeLinejoin="round"/>
      <path d="M19 18h113M19 106h113" stroke="#192441" strokeWidth="1.4" strokeDasharray="3 4"/>
      <path d="M22 30h107v65H22z" fill="url(#scrap-dots)"/>
      <text x="74" y="65" textAnchor="middle" fill="#16213f" fontSize="40" fontWeight="950" fontFamily="Arial,sans-serif">Aa</text>
      <text x="74" y="90" textAnchor="middle" fill="#16213f" fontSize="11" fontWeight="800" letterSpacing="2" fontFamily="Arial,sans-serif">WORD NOTES</text>
    </g>
    <g transform="translate(144 75) rotate(10 69 55)" filter="url(#scrap-shadow)">
      <path d="M9 5h122q10 0 10 13v59q0 12-10 12H84l-25 23-5-23H9Q0 89 0 77V18Q0 5 9 5Z" fill="#ff5c51" stroke="#192441" strokeWidth="2"/>
      <path d="M20 20h103l-5 5H25z" fill="#ffcbb8" opacity=".75"/>
      <text x="70" y="54" textAnchor="middle" fill="#192441" fontSize="28" fontWeight="900" fontFamily="Arial,sans-serif">HELLO!</text>
      <path d="M29 68c17 3 43 2 77-1" stroke="#192441" strokeWidth="2.7" strokeLinecap="round"/>
    </g>
    <g transform="translate(102 149) rotate(-8 58 22)">
      <path d="M3 4 12 0l11 4 12-3 15 3 14-4 12 3 13-2 12 2 7-3 7 6-3 40-10 2-11-3-15 3-10-4-12 3-14-2-9 3-13-3-14 3-6-4Z" fill="#79f19c" stroke="#192441" strokeWidth="1.6" filter="url(#scrap-shadow)"/>
      <text x="58" y="27" textAnchor="middle" fill="#192441" fontSize="14" fontWeight="900" letterSpacing=".8" fontFamily="Arial,sans-serif">LET'S TALK</text>
    </g>
    <path d="M239 25l11 14 18-3-10 15 8 16-17-4-13 13 1-19-16-9 18-4Z" fill="#d2a0ff" stroke="#192441" strokeWidth="2.3" strokeLinejoin="round"/>
    <path d="M22 169l6 8 11 1-8 7 3 11-10-5-9 5 2-11-8-7 11-1zM281 41v13m-7-7h14" fill="#ffda38" stroke="#ffda38" strokeWidth="2"/>
    <path d="M39 18c6 4 8 13 6 21M53 9c5 9 3 17 1 21" stroke="#fff9ef" strokeWidth="3" strokeLinecap="round"/>
  </svg>
);

export const RoomView = ({ activeLesson, roomId, isTeacher, mode, onExitRoom, assignmentId, assignedStudent }) => {
  const { toast, confirm } = useFeedback();
  const [storageLimited,setStorageLimited]=useState(false);
  const roomStorage=useMemo(()=>createRoomStorage(()=>localStorage,()=>setStorageLimited(true)),[]);
  const finishPending=useRef(false);

  // Navigation Indices
  const [currentSlideIdx, setCurrentSlideIdx] = useState(0);
  const [broadcastSlideIdx, setBroadcastSlideIdx] = useState(0);
  const currentSlideIdxRef = useRef(currentSlideIdx);
  currentSlideIdxRef.current = currentSlideIdx;

  const roomMode = resolveRoomMode(mode, isTeacher, typeof window === 'undefined' ? '' : window.location.search);
  const isPractice = roomMode === 'practice';
  const isHomeworkMode = roomMode !== 'live';

  // Student Identity & Progress
  const [studentId, setStudentId] = useState(assignedStudent?.id||'');
  const [studentName, setStudentName] = useState(assignedStudent?.name||'');
  const [hasStarted, setHasStarted] = useState(isTeacher || isPractice || Boolean(assignmentId&&assignedStudent?.id));
  const draftMode=assignmentId?'assigned':roomMode;
  const draftKey = roomDraftKey(draftMode, roomId, studentId);

  // Unified Live Co-Op Answers
  const [roomAnswers, setRoomAnswers] = useState({});
  const [isCompleted, setIsCompleted] = useState(false);
  const [finalScore, setFinalScore] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Classroom Telemetry
  const [participants, setParticipants] = useState({});
  const studentParticipants = Object.values(participants).filter(p => p.id !== 'teacher');
  const onlineCount = studentParticipants.filter(p => p.isOnline).length;
  const [notepadText, setNotepadText] = useState('');
  const [showNotepad, setShowNotepad] = useState(false);
  const [xpAward, setXpAward] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const mobileMenuRef = useRef(null);
  const mobileCloseRef = useRef(null);
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const broadcastingRef = useRef(false);
  const broadcastVersionRef = useRef(0);
  const lastSharedKeysRef = useRef([]);
  const lastBroadcastRef = useRef(null);
  const notepadDirtyRef = useRef(false);
  const notepadValueRef = useRef('');

  // Built-in Classroom Timer
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [showTimerMenu, setShowTimerMenu] = useState(false);
  const timerWrapperRef = useRef(null);

  // Live Teacher Reactions
  const [floatingReactions, setFloatingReactions] = useState([]);
  const [reactionAnnouncement, setReactionAnnouncement] = useState('');
  const [soundMuted, setSoundMutedState] = useState(getSoundMuted);
  useEffect(() => subscribeSoundMuted(setSoundMutedState), []);
  const lastReactionIdRef = useRef(0);

  // Synchronized Floating Whiteboard
  const [showWhiteboard, setShowWhiteboard] = useState(false);
  const [roomStateReady, setRoomStateReady] = useState(false);
  const [boardFocusRequest, setBoardFocusRequest] = useState(0);
  const [boardCloseRequest, setBoardCloseRequest] = useState(0);
  const exitAfterBoardCloseRef = useRef(false);
  const remoteBoardSessionRef = useRef(null);
  const hasSeenBoardRef = useRef(false);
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
  const safeSlideIdx = normalizePageIndex(currentSlideIdx, totalSlides);
  const browsingOtherPage = !isTeacher && !isHomeworkMode && safeSlideIdx !== broadcastSlideIdx;
  const activeSlide = slides[safeSlideIdx] || { blocks: [] };
  const isSyncNeeded = isTeacher && safeSlideIdx !== broadcastSlideIdx;
  const progressPct = Math.round(((safeSlideIdx + 1) / Math.max(1, totalSlides)) * 100);

  function closeSidebar(restoreFocus = false) {
    setSidebarOpen(false);
    if (restoreFocus) requestAnimationFrame(() => mobileMenuRef.current?.focus());
  }

  useEffect(() => {
    if (!sidebarOpen) return;
    mobileCloseRef.current?.focus();
    const onEscape = (event) => {
      if (event.key === 'Escape') closeSidebar(true);
    };
    document.addEventListener('keydown', onEscape);
    return () => document.removeEventListener('keydown', onEscape);
  }, [sidebarOpen]);

  function scrollToPageTop() {
    requestAnimationFrame(() => {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
    });
  }

  // Close timer popover when clicking outside or pressing Escape
  useEffect(() => {
    if (!showTimerMenu) return;
    const onDocClick = (e) => {
      if (timerWrapperRef.current && !timerWrapperRef.current.contains(e.target)) {
        setShowTimerMenu(false);
      }
    };
    const onEscape = (event) => {
      if (event.key === 'Escape') {
        setShowTimerMenu(false);
        timerWrapperRef.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onEscape);
    };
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
    let sId = assignedStudent?.id || roomStorage.getItem('ls_student_id');
    if (!sId) {
      sId = 'stu_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
      roomStorage.setItem('ls_student_id', sId);
    }
    setStudentId(sId);

    const savedName = assignedStudent?.name || roomStorage.getItem(`ls_name_${roomId}`) || roomStorage.getItem('ls_student_name');
    if (savedName) {
      setStudentName(savedName);
      setHasStarted(true);
    }

    lastResetEpochRef.current = null;
    lastStateDigestRef.current = '';
    lastSharedKeysRef.current = [];
    lastBroadcastRef.current = null;
    remoteBoardSessionRef.current = null;
    hasSeenBoardRef.current = false;
    lastSeenPublishedAtRef.current = 0;
    setRoomStateReady(false);
    notepadDirtyRef.current = false;
    setRoomAnswers({});
    const savedAnswers = roomStorage.getItem(roomDraftKey(draftMode, roomId, sId));
    if (savedAnswers) {
      try {
        setRoomAnswers(JSON.parse(savedAnswers));
      } catch {}
    }
  }, [roomId, roomMode, draftMode, assignedStudent?.id, assignedStudent?.name]);

  // Student Heartbeat
  useEffect(() => {
    if (isTeacher || !roomId || !studentId || !hasStarted || isHomeworkMode) return;

    const pingHeartbeat = () => {
      apiFetch(`/api/rooms/${roomId}/heartbeat`, {
        method: 'POST',
        body: JSON.stringify({ studentId, studentName: studentName || 'Student' })
      }).catch(() => {});
    };

    pingHeartbeat();
    const interval = setInterval(pingHeartbeat, 4000);
    return () => clearInterval(interval);
  }, [roomId, studentId, studentName, isTeacher, hasStarted, isHomeworkMode]);

  // Live Co-Op Polling
  useEffect(() => {
    if (!roomId || !studentId || isHomeworkMode) return;

    let active = true;
    let loading = false;
    const fetchState = async () => {
      if (loading) return;
      loading = true;
      const revision = queue.revision;
      const broadcastVersion = broadcastVersionRef.current;
      try {
        const data = await apiFetch(`/api/rooms/${roomId}/state`, { timeoutMs: 7000 });
        if (!active) return;
        setConnected(true);
        setRoomStateReady(true);
        if (revision !== queue.revision && data.resetEpoch === lastResetEpochRef.current) return;

        const digest = JSON.stringify({
          rev: queue.revision, bv: broadcastVersionRef.current, bp: data.broadcastPage, br: data.broadcastRevision,
          np: data.notepad,
          sa: data.sharedAnswers,
          pt: data.participants,
          oc: data.onlineCount,
          wb: data.whiteboard?.publishedAt ? [data.whiteboard.openSessionId, data.whiteboard.isOpen, data.whiteboard.publishedAt] : data.whiteboard || null,
          rx: data.reaction?.id,
          re: data.resetEpoch
        });

        if (digest === lastStateDigestRef.current) return;
        lastStateDigestRef.current = digest;

        setParticipants(data.participants || {});
        if (!broadcastingRef.current && broadcastVersion === broadcastVersionRef.current) {
          setBroadcastSlideIdx(normalizePageIndex(data.broadcastPage, totalSlides));
        }
        if (data.notepad !== undefined && !notepadDirtyRef.current) {
          notepadValueRef.current = data.notepad;
          setNotepadText(data.notepad);
        }

        const epoch = data.resetEpoch || 0;
        const epochKey = 'ls_reset_' + roomId;
        const previous = lastResetEpochRef.current ?? Number(roomStorage.getItem(epochKey) || 0);
        lastResetEpochRef.current = epoch;
        if (epoch !== previous) roomStorage.setItem(epochKey, String(epoch));
        if (epoch > previous) {
          queue.clear();
          setSync('saved');
          lastSharedKeysRef.current = Object.keys(data.sharedAnswers || {});
          setRoomAnswers(data.sharedAnswers || {});
          setIsCompleted(false);
          setFinalScore(null);
          setCurrentSlideIdx(0);
          roomStorage.removeItem(draftKey);
          if (!isTeacher) toast.info('Преподаватель сбросил ответы урока.');
        } else if (data.sharedAnswers) {
          const beforeKeys = lastSharedKeysRef.current;
          lastSharedKeysRef.current = Object.keys(data.sharedAnswers);
          setRoomAnswers(prev => {
            const next = reconcileSharedAnswers(prev, beforeKeys, data.sharedAnswers, queue.has);
            try { roomStorage.setItem(draftKey, JSON.stringify(next)); } catch {}
            return next;
          });
        }

        if (data.whiteboard) {
          const board = data.whiteboard;
          setWhiteboardState(board);
          if (!isTeacher) {
            const session = typeof board.openSessionId === 'string' && board.openSessionId ? board.openSessionId : null;
            const published = Number(board.publishedAt) || 0;
            if (session) {
              const isNewSession = session !== remoteBoardSessionRef.current;
              remoteBoardSessionRef.current = session;
              // A publication updates an already-open board, but never undoes
              // a learner's local decision to close it. A new opening does.
              if (board.isOpen === false) setShowWhiteboard(false);
              else if (isNewSession) setShowWhiteboard(true);
            } else if (published > lastSeenPublishedAtRef.current) {
              // Legacy manually shared boards use publishedAt instead.
              if (board.isOpen !== false) setShowWhiteboard(true);
              else setShowWhiteboard(false);
            } else if (!hasSeenBoardRef.current && board.isOpen) {
              setShowWhiteboard(true);
            }
            lastSeenPublishedAtRef.current = Math.max(lastSeenPublishedAtRef.current, published);
          }
          hasSeenBoardRef.current = true;
        }

        if (data.reaction?.id && data.reaction.id !== lastReactionIdRef.current) {
          lastReactionIdRef.current = data.reaction.id;
          const emoji = data.reaction.emoji;
          if (emoji) {
            playReactionSound(emoji);
            setReactionAnnouncement('Реакция преподавателя: ' + (PAPER_REACTION_LABELS[emoji] || 'реакция').replace('Отправить ', ''));
            const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            const newParticles = Array.from({ length: reduced ? 1 : 5 }).map((_, i) => ({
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
          const incomingPage = normalizePageIndex(data.broadcastPage, totalSlides);
          const revision = data.broadcastRevision || '';
          const isNew = isNewTeacherBroadcast(lastBroadcastRef.current, incomingPage, revision);
          lastBroadcastRef.current = { page: incomingPage, revision };
          if (isNew && incomingPage !== currentSlideIdxRef.current) {
            setCurrentSlideIdx(incomingPage);
            scrollToPageTop();
          }
        }
      } catch {
        if (active) setConnected(false);
      } finally {
        loading = false;
      }
    };

    fetchState();
    const interval = setInterval(fetchState, showWhiteboard ? 800 : 1200);
    return () => { active = false; clearInterval(interval); };
  }, [roomId, studentId, isTeacher, isHomeworkMode, toast, queue, draftKey, totalSlides, showWhiteboard]);

  const handleAnswerChange = (blockId, newVal) => {
    if(finishPending.current)return;
    setRoomAnswers(prev => {
      const updated = { ...prev };
      if (newVal === null || newVal === undefined) {
        delete updated[blockId];
      } else {
        updated[blockId] = newVal;
      }
      try {
        roomStorage.setItem(draftKey, JSON.stringify(updated));
      } catch {}
      return updated;
    });

    if (roomId && !isHomeworkMode) queue.push(blockId, newVal ?? null);
  };

  const handleBringEveryoneHere = async (targetIdx = safeSlideIdx) => {
    if (!isTeacher || !roomId || broadcastingRef.current) return false;
    const target = normalizePageIndex(targetIdx, totalSlides);
    broadcastingRef.current = true;
    broadcastVersionRef.current++;
    setIsBroadcasting(true);
    try {
      const data = await apiFetch(`/api/rooms/${roomId}/broadcast`, {
        method: 'POST',
        body: JSON.stringify({ broadcastPage: target, teacherPage: target })
      });
      if (!data?.success) throw new Error('Страница не отправлена');
      setBroadcastSlideIdx(target);
      return true;
    } catch {
      toast.error('Не удалось показать страницу ученику. Попробуйте ещё раз.');
      return false;
    } finally {
      broadcastVersionRef.current++;
      broadcastingRef.current = false;
      setIsBroadcasting(false);
      lastStateDigestRef.current = '';
    }
  };

  function navigatePage(index, share = false) {
    if (share && broadcastingRef.current) return;
    const target = normalizePageIndex(index, totalSlides);
    setCurrentSlideIdx(target);
    scrollToPageTop();
    if (isTeacher && share) handleBringEveryoneHere(target);
  }

  const handleSendReaction = async (emoji) => {
    if (!isTeacher || !roomId) return;
    playReactionSound(emoji);

    const reactionPayload = {
      emoji,
      id: Math.max(Date.now(), Number(lastReactionIdRef.current) + 1),
      timestamp: Date.now()
    };
    lastReactionIdRef.current = reactionPayload.id;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const newParticles = Array.from({ length: reduced ? 1 : 4 }).map((_, i) => ({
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
      const response = await apiFetch(`/api/rooms/${roomId}/broadcast`, {
        method: 'POST',
        body: JSON.stringify({ reaction: reactionPayload })
      });
      if (!response?.success) throw new Error('Reaction not saved');
    } catch {
      toast.error('Не удалось отправить реакцию. Попробуйте ещё раз.');
    }
  };

  const handleUpdateWhiteboard = async (updated) => {
    if (!isTeacher || !roomId) return false;
    try {
      const result = await apiFetch(`/api/rooms/${roomId}/broadcast`, {
        method: 'POST',
        body: JSON.stringify({ whiteboard: updated })
      });
      if (result?.whiteboard) setWhiteboardState(result.whiteboard);
      if (!result?.success) {
        if (result?.whiteboard?.openSessionId && result.whiteboard.openSessionId !== updated.openSessionId) {
          return { superseded: true };
        }
        return false;
      }
      if (!result.whiteboard) setWhiteboardState(updated); // older Worker compatibility
      lastStateDigestRef.current = '';
      return true;
    } catch {
      return false; // board queue owns retry and visible status, no per-stroke toast.
    }
  };

  function showOrFocusBoard() {
    if (showWhiteboard) {setBoardFocusRequest(n=>n+1); return;}
    if (!roomStateReady) {
      toast.info('Подключаем доску. Дождитесь связи с классом.');
      return;
    }
    setShowWhiteboard(true);
  }

  function exitRoomSafely() {
    if (isTeacher && showWhiteboard) {
      exitAfterBoardCloseRef.current = true;
      setBoardCloseRequest(n=>n+1);
    } else onExitRoom();
  }
  function boardClosed() {
    setShowWhiteboard(false);
    if (exitAfterBoardCloseRef.current) {
      exitAfterBoardCloseRef.current=false;
      onExitRoom();
    }
  }

  const handleStartSession = (e) => {
    if (e) e.preventDefault();
    if (!studentName.trim()) return;
    setHasStarted(true);
    roomStorage.setItem(`ls_name_${roomId}`, studentName.trim());
    roomStorage.setItem('ls_student_name', studentName.trim());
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
      const note = notepadText;
      const data = await apiFetch(`/api/rooms/${roomId}/broadcast`, {
        method: 'POST',
        body: JSON.stringify({ notepad: note })
      });
      if (!data?.success) throw new Error('Заметки не сохранены');
      if (notepadValueRef.current === note) notepadDirtyRef.current = false;
      lastStateDigestRef.current = '';
      toast.success('Заметки сохранены');
    } catch {
      toast.error('Ошибка сохранения заметок');
    }
  };

  const handleResetRoom = async () => {
    if (isTeacher && showWhiteboard) {
      toast.info('Закройте доску перед сбросом класса, чтобы сохранить записи.');
      return;
    }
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
    lastSharedKeysRef.current = [];
    setSync('saved');
    setRoomAnswers({});
    setCurrentSlideIdx(0);
    setBroadcastSlideIdx(0);
    setIsCompleted(false);
    setFinalScore(null);
    roomStorage.removeItem(draftKey);

  };

  const handleFinish = async () => {
    if(finishPending.current)return;
    if (isTeacher) {
      exitRoomSafely();
      return;
    }

    finishPending.current=true;
    const ok = await confirm({
      title: isPractice ? 'Завершить тренировку?' : 'Сдать работу?',
      message: isPractice
        ? 'Это самостоятельная практика. Оценка не будет отправлена преподавателю.'
        : 'Ваши ответы будут проверены и отправлены преподавателю.',
      confirmText: isPractice ? 'Завершить' : 'Сдать ➔'
    });
    if (!ok){finishPending.current=false;return;}
    if (isPractice) {
      // Dictionary trainers exist only on this device. Replays are personal too.
      setIsCompleted(true);
      roomStorage.removeItem(draftKey);
      finishPending.current=false;
      playVictorySound();
      triggerConfetti();
      return;
    }

    setSubmitting(true);
    try {
      const data = await apiFetch('/api/homework/submit', {
        method: 'POST',
        body: JSON.stringify({
          lessonId: activeLesson?.id || roomId,
          ...(assignmentId?{assignmentId}:{}),
          studentId,
          studentName: studentName || 'Student',
          answers: roomAnswers
        })
      });
      if(data?.success!==true)throw Error(data?.error||'Сервер не подтвердил сдачу. Ответы остались в уроке.');
      playVictorySound();
      triggerConfetti();
      if (data.score !== undefined) setFinalScore(data);
      setIsCompleted(true);
      roomStorage.removeItem(draftKey);
      toast.success('Работа успешно сдана!');
    } catch (e) {
      toast.error(e.message || 'Ошибка при отправке работы');
    } finally {
      finishPending.current=false;setSubmitting(false);
    }
  };

  const renderSidebarContent = () => (
    <div className="scrap-rail-inner flex flex-col justify-between h-full gap-6">
      <div className="space-y-6">
        <div className="scrap-rail-brand"><span className="scrap-rail-mark"><Layers size={21}/></span><div><strong>Управление уроком</strong><small>Панель преподавателя</small></div></div>
        {/* SLIDES RAIL */}
        <div className="scrap-rail-sheet space-y-2.5">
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
                    navigatePage(idx);
                    closeSidebar();
                  }}
                  title={s.title}
                  aria-current={isTeacherViewing ? 'step' : undefined}
                  className={`scrap-slide-button w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold transition flex items-center justify-between cursor-pointer border ${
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
          <button type="button" className="scrap-sidebar-sync md:hidden" disabled={isBroadcasting}
            onClick={() => handleBringEveryoneHere()}>
            <Radio size={16} aria-hidden="true"/> {isBroadcasting ? 'Отправляем…' : 'Показать текущую страницу'}
          </button>
        </div>

        {/* STUDENTS LIST */}
        <div className="scrap-rail-sheet scrap-participants space-y-3 pt-4 border-t border-slate-100">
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
            {studentParticipants.length === 0 ? (
              <p className="text-[11px] text-slate-400 italic px-1">Ожидание подключения...</p>
            ) : (
              studentParticipants.map(p => (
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
        <div className="scrap-rail-sheet scrap-xp pt-4 border-t border-slate-100 flex items-center justify-between px-1">
          <span className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
            <Star className="w-4 h-4 text-amber-500" />
            <span title="Локальные метки; не записываются в журнал и не начисляются ученику">XP · заметка<br/><small>только здесь</small></span>
          </span>
          <div className="flex items-center gap-1.5">
            <button type="button" aria-label="Уменьшить бонус XP" onClick={() => setXpAward(Math.max(0, xpAward - 1))} className="w-7 h-7 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center justify-center cursor-pointer transition">
              <Minus className="w-3.5 h-3.5 text-slate-700" />
            </button>
            <span className="font-extrabold text-xs px-1.5 text-indigo-700 min-w-[2.5rem] text-center">{xpAward} XP</span>
            <button type="button" aria-label="Увеличить бонус XP" onClick={() => setXpAward(xpAward + 1)} className="w-7 h-7 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center justify-center cursor-pointer transition">
              <Plus className="w-3.5 h-3.5 text-slate-700" />
            </button>
          </div>
        </div>
      </div>

      {/* FOOTER TOOLS */}
      <div className="scrap-rail-sheet scrap-rail-tools pt-4 border-t border-slate-100 flex gap-2">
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
          title="Сбросить все ответы" aria-label="Сбросить все ответы"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="scrap-room min-h-screen flex flex-col font-sans w-full max-w-full relative"
      data-room-role={isTeacher ? 'teacher' : 'learner'}
      onPointerDownCapture={() => {void unlockSounds();}}
      onKeyDownCapture={() => {void unlockSounds();}}>
      <style>{`
        @keyframes floatUp {
          0% { transform: translateY(0) scale(0.6); opacity: 0; }
          15% { opacity: 1; transform: translateY(-40px) scale(1.15); }
          80% { opacity: 0.9; }
          100% { transform: translateY(-380px) scale(1.3); opacity: 0; }
        }
      `}</style>

      <p className="sr-only" role="status" aria-live="polite">{reactionAnnouncement}</p>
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
          className="scrap-reaction-particle fixed bottom-16 pointer-events-none z-50 select-none drop-shadow-md" aria-hidden="true"
        >
          <ReactionSticker reaction={p.emoji} className="reaction-sticker--float"/>
        </div>
      ))}

      {/* SYNCHRONIZED WHITEBOARD */}
      {showWhiteboard && (
        <FloatingWhiteboard
          isTeacher={isTeacher}
          whiteboardState={whiteboardState}
          onUpdate={handleUpdateWhiteboard}
          connected={connected}
          focusRequest={boardFocusRequest}
          closeRequest={boardCloseRequest}
          onCloseCancelled={() => { exitAfterBoardCloseRef.current=false; }}
          onClose={boardClosed}
        />
      )}

      {/* STUDENT GUEST ENTRY MODAL */}
      {!hasStarted && !isTeacher && (
        <div className="fixed inset-0 bg-slate-900/65 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <form onSubmit={handleStartSession} className="scrap-entry bg-white p-8 rounded-3xl max-w-md w-full text-center space-y-5 shadow-2xl border border-slate-100 animate-slide-up">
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
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs" onClick={() => closeSidebar(true)} />
          <aside className="scrap-mobile-rail relative w-4/5 max-w-xs bg-white h-full p-5 flex flex-col justify-between shadow-2xl overflow-y-auto z-10">
            <div className="flex justify-between items-center pb-3 mb-4 border-b border-slate-100">
              <span className="font-extrabold text-sm text-slate-900">Управление уроком</span>
              <button
                type="button"
                ref={mobileCloseRef}
                aria-label="Закрыть панель урока"
                onClick={() => closeSidebar(true)}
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
        <div className="scrap-complete max-w-lg mx-auto my-auto p-8 sm:p-10 bg-white rounded-3xl border border-slate-200 text-center shadow-xl space-y-4 m-4 animate-slide-up">
          <div className="text-6xl animate-bounce">🎉</div>
          <h2 className="text-3xl font-extrabold text-slate-900">{isPractice ? 'Тренировка завершена!' : 'Отличная работа!'}</h2>
          <p className="text-slate-600 text-sm font-medium">
            {isPractice ? 'Вы повторили материал самостоятельно. Результат не отправлен преподавателю.' : 'Ваши ответы сохранены и отправлены преподавателю.'}
          </p>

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
            {!assignmentId&&<button
              type="button"
              onClick={() => { setIsCompleted(false); setCurrentSlideIdx(0); }}
              className="px-6 py-3 bg-slate-100 text-slate-700 font-bold rounded-2xl text-xs hover:bg-slate-200 transition cursor-pointer"
            >
              🔄 Просмотреть урок
            </button>}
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
          <header className="scrap-topbar sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-slate-200/80">
            <div className="px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
              {/* LEFT: MENU + TITLE + SLIDE INDICATOR */}
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                {isTeacher && (
                  <button
                    type="button"
                    ref={mobileMenuRef}
                    onClick={() => setSidebarOpen(true)}
                    aria-label="Управление уроком"
                    aria-expanded={sidebarOpen}
                    className="md:hidden w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <Menu className="w-4 h-4" />
                  </button>
                )}

                <div className="scrap-top-mark hidden sm:grid" aria-hidden="true"><span>Aa</span><span>✦</span></div>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate leading-tight">
                    {activeLesson.title}
                  </h2>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 font-medium">
                    <span className="hidden sm:inline truncate">{isTeacher ? 'Преподаватель' : (studentName || 'Гость')}</span>
                    <span className="hidden sm:inline">&bull;</span>
                    <span className="text-indigo-600 font-bold whitespace-nowrap"><span className="hidden sm:inline">Страница</span> {safeSlideIdx + 1} / {totalSlides}</span>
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
                    disabled={isBroadcasting}
                    aria-label="Показать текущую страницу ученику"
                    className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                      isSyncNeeded
                        ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-xs animate-pulse'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                    title="Переключить всех учеников на ваш текущий слайд"
                  >
                    {isSyncNeeded ? <Radio className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5 text-emerald-600" />}
                    <span>{isBroadcasting ? 'Отправляем…' : isSyncNeeded ? `Всех на #${safeSlideIdx + 1}` : 'Синхр.'}</span>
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

                <button type="button" className="scrap-sound-button" aria-pressed={soundMuted}
                  aria-label={soundMuted ? 'Включить звуковые эффекты' : 'Выключить звуковые эффекты'}
                  title={soundMuted ? 'Включить звуковые эффекты' : 'Выключить звуковые эффекты'}
                  onClick={() => {setSoundMuted(!soundMuted);if(soundMuted)void unlockSounds();}}>
                  {soundMuted ? <VolumeX size={17} aria-hidden="true"/> : <Volume2 size={17} aria-hidden="true"/>}
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  title={isPractice ? 'Завершить тренировку' : isTeacher ? 'Завершить' : 'Сдать'}
                  onClick={handleFinish}
                  className="scrap-finish px-3.5 sm:px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl cursor-pointer shadow-xs transition disabled:opacity-50 flex items-center gap-1.5"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span className="sr-only min-[420px]:not-sr-only">{isPractice || isTeacher ? 'Завершить' : submitting ? 'Отправка...' : 'Сдать'}</span>
                </button>

                <button
                  type="button"
                  onClick={exitRoomSafely}
                  className="p-2 border border-slate-200 hover:bg-slate-100 text-slate-500 hover:text-slate-800 rounded-xl cursor-pointer transition"
                  title="Выйти из комнаты"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* PROGRESS BAR */}
            <div className="scrap-top-progress h-0.5 w-full bg-slate-100" role="progressbar" aria-label="Позиция в уроке" aria-valuemin={1} aria-valuemax={totalSlides} aria-valuenow={safeSlideIdx+1}>
              <div
                className="h-full bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </header>

          {/* WORKSPACE BODY: SIDEBAR + OPEN EDITORIAL STAGE */}
          <div className="flex-1 flex min-w-0">
            {isTeacher && (
              <aside className="scrap-rail hidden md:block w-72 bg-white border-r border-slate-200/80 p-4 shrink-0">
                <div className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto">
                  {renderSidebarContent()}
                </div>
              </aside>
            )}

            <main className="scrap-workspace flex-1 flex flex-col justify-between p-4 sm:p-8 max-w-3xl mx-auto w-full min-w-0 pb-28">
              <div className="space-y-6 min-w-0">
                <section className="scrap-hero" aria-labelledby="scrap-slide-heading">
                  <div className="scrap-hero-copy">
                    <div className="scrap-hero-tags">
                      <span className="scrap-type-tag"><span aria-hidden="true">✦</span> {isPractice ? 'Личная практика' : roomMode === 'homework' ? 'Домашнее задание' : 'Урок один на один'}</span>
                      {activeLesson.level && <span className="scrap-level">{activeLesson.level}</span>}
                    </div>
                    <p className="scrap-hero-index">Страница {String(safeSlideIdx+1).padStart(2,'0')} <span>/</span> {String(totalSlides).padStart(2,'0')}</p>
                    <h1 id="scrap-slide-heading">{activeSlide.title}</h1>
                    {activeLesson.topic && activeLesson.topic !== activeSlide.title && <p className="scrap-topic">{activeLesson.topic}</p>}
                    <div className="scrap-step-track" aria-hidden="true">
                      {totalSlides<=12?slides.map((_,i)=><span key={i} data-step={i<safeSlideIdx?'past':i===safeSlideIdx?'current':'future'}/>):<div className="scrap-long-progress"><i style={{width:`${progressPct}%`}}/></div>}
                    </div>
                  </div>
                  <LessonPaperArt/>
                </section>

                {storageLimited&&<p className="scrap-storage-warning" role="status">Локальное сохранение ответов недоступно. Не перезагружайте страницу; ответы остаются в открытом уроке.{!isHomeworkMode?' Синхронизация класса работает отдельно.':''}</p>}
                {isTeacher && isSyncNeeded && (
                  <div className="scrap-sync-callout" role="status">
                    <div><strong>Вы открыли страницу {safeSlideIdx + 1}</strong><p>Ученик пока видит страницу {broadcastSlideIdx + 1}.</p></div>
                    <button type="button" disabled={isBroadcasting} onClick={() => handleBringEveryoneHere()}>
                      <Radio size={16} aria-hidden="true"/> {isBroadcasting ? 'Отправляем…' : 'Показать ученику'}
                    </button>
                  </div>
                )}

                {browsingOtherPage && (
                  <div className="scrap-sync-callout scrap-preview-callout" role="status">
                    <div><strong>Вы просматриваете страницу {safeSlideIdx + 1}</strong><p>Преподаватель сейчас на странице {broadcastSlideIdx + 1}.</p></div>
                    <button type="button" onClick={() => navigatePage(broadcastSlideIdx)}>
                      <Radio size={16} aria-hidden="true"/> К преподавателю
                    </button>
                  </div>
                )}

                {/* TEACHER NOTEPAD DRAWER */}
                {isTeacher && showNotepad && (
                  <div className="scrap-notepad bg-amber-50/95 border border-amber-200 p-4 rounded-2xl space-y-2.5 shadow-xs animate-fade-in">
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
                      onChange={e => {
                        notepadDirtyRef.current = true;
                        notepadValueRef.current = e.target.value;
                        setNotepadText(e.target.value);
                      }}
                      placeholder="Записывайте новые фразы, исправления ошибок..."
                      className="w-full p-3 bg-white border border-amber-200 rounded-xl text-xs font-mono text-slate-800 outline-none"
                    />
                  </div>
                )}

                {/* OPEN CALM LESSON CANVAS (NO DOUBLE-NESTED WHITE BOX!) */}
                <fieldset disabled={submitting} aria-busy={submitting} className="scrap-lessons space-y-5 min-h-[360px] w-full min-w-0">
                  {activeSlide.blocks.length === 0 ? (
                    <div className="bg-white rounded-3xl border border-slate-200/80 text-center py-20 text-slate-400">
                      <p className="font-bold text-sm">На этом слайде пока нет заданий.</p>
                    </div>
                  ) : (
                    activeSlide.blocks.map((b, idx) => {
                      const blockId = b.id || `s${safeSlideIdx}-b${idx}`;
                      const nativeType = normalizeBlockType(b.type);
                      if (nativeType === 'teacher_notes' && !isTeacher) return null;
                      return (
                        <div className="scrap-lesson-block" data-block={nativeType} key={safeSlideIdx+':'+idx+':'+blockId}>
                          <NumberedBlock pages={slides} index={safeSlideIdx} position={idx}
                            block={{ ...b, id: blockId }}
                            value={roomAnswers[blockId]}
                            onChange={val => handleAnswerChange(blockId, val)}
                            isTeacher={isTeacher}
                          />
                        </div>
                      );
                    })
                  )}
                </fieldset>
              </div>

              {/* Personal browsing is always possible; a teacher broadcast re-syncs the class. */}
              <nav className="scrap-page-nav" aria-label="Страницы урока">
                {!isTeacher && !isHomeworkMode && (
                  <div className="scrap-follow-teacher">
                    <Radio size={19} aria-hidden="true"/>
                    <div><strong>{browsingOtherPage ? `Преподаватель: страница ${broadcastSlideIdx + 1}` : 'Вы на странице преподавателя'}</strong>
                      <p>{connected === false ? 'Нет связи с классом. Восстанавливаем подключение.' : 'Можно просмотреть другие страницы. Учитель при необходимости вернёт класс на общую страницу.'}</p>
                    </div>
                    {browsingOtherPage && <button type="button" onClick={() => navigatePage(broadcastSlideIdx)}>К преподавателю</button>}
                  </div>
                )}
                <button type="button" disabled={safeSlideIdx === 0 || isBroadcasting}
                  onClick={() => navigatePage(safeSlideIdx - 1, true)}>
                  <ChevronLeft size={17} aria-hidden="true"/> Назад
                </button>
                <div className="scrap-page-markers" aria-label="Позиция в уроке">
                  <span className={totalSlides > 8 ? '' : 'scrap-page-summary'}>{safeSlideIdx + 1} / {totalSlides}</span>
                  {totalSlides <= 8 && slides.map((_, idx) => (
                    <button key={idx} type="button" aria-label={`Страница ${idx + 1}`}
                      aria-current={idx === safeSlideIdx ? 'step' : undefined}
                      disabled={isBroadcasting} onClick={() => navigatePage(idx, true)}>{idx + 1}</button>
                  ))}
                </div>
                {safeSlideIdx === totalSlides - 1 && !isTeacher
                  ? <button type="button" disabled={submitting} onClick={handleFinish}>
                      <Flag size={16} aria-hidden="true"/> {isPractice ? 'Завершить' : 'Сдать'}
                    </button>
                  : <button type="button" disabled={safeSlideIdx === totalSlides - 1 || isBroadcasting}
                      onClick={() => navigatePage(safeSlideIdx + 1, true)}>
                      Далее <ChevronRight size={17} aria-hidden="true"/>
                    </button>}
              </nav>
            </main>
          </div>
        </div>
      )}

      {/* SLEEK DARK-GLASS TEACHER FLOATING DOCK */}
      {isTeacher && hasStarted && (
        <div className="scrap-dock fixed bottom-4 left-1/2 -translate-x-1/2 z-40 bg-slate-900/95 backdrop-blur-md px-3 py-1.5 rounded-full border border-slate-700/80 shadow-2xl flex items-center gap-1.5 select-none animate-fade-in">
          <div className="flex items-center gap-1">
            {['👍', '❤️', '❓', '❌'].map(emoji => (
              <button
                key={emoji}
                type="button"
                onClick={() => handleSendReaction(emoji)}
                aria-label={PAPER_REACTION_LABELS[emoji]}
                title={PAPER_REACTION_LABELS[emoji]}
                className="paper-reaction-button"
              >
                <ReactionSticker reaction={emoji}/>
              </button>
            ))}
          </div>

          <div className="w-px h-5 bg-slate-700 mx-1" />

          <button
            type="button"
            onClick={showOrFocusBoard}
            disabled={!roomStateReady && !showWhiteboard}
            aria-label="Доска"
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
            aria-label="Заметки"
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
