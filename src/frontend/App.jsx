import React, { useState, useEffect, useRef, useCallback } from 'react';
import { TeacherHeader } from './components/TeacherHeader.jsx';
import { StudentHeader } from './components/StudentHeader.jsx';
import { TeacherAuthModal } from './components/TeacherAuthModal.jsx';
import { LibraryView } from './components/LibraryView.jsx';
import { StudentsView } from './components/StudentsView.jsx';
import { CreateLessonView } from './components/CreateLessonView.jsx';
import { AIPromptsView } from './components/AIPromptsView.jsx';
import { RoomView } from './components/RoomView.jsx';
import { SubmissionsModal } from './components/SubmissionsModal.jsx';
import { VocabTrainerView } from './components/VocabTrainerView.jsx';
import { DictionaryView } from './components/DictionaryView.jsx';
import { StudentDashboard } from './components/StudentDashboard.jsx';
import { generateVocabLesson } from './utils/vocabParser.js';
import { apiFetch, getAuthHeaders, getAuthToken } from './utils/api.js';
import { useFeedback } from './components/ui/FeedbackProvider.jsx';

export default function App() {
  const { toast, confirm } = useFeedback();

  const [view, setView] = useState('loading');
  const [lessons, setLessons] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeLesson, setActiveLesson] = useState(null);
  const [editingLesson, setEditingLesson] = useState(null);

  const [currentUser, setCurrentUser] = useState(null);
  const currentUserRef = useRef(null);
  currentUserRef.current = currentUser;

  const [isTeacher, setIsTeacher] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [loginError, setLoginError] = useState(false);

  const [roomId, setRoomId] = useState('');
  const [viewSubmissionsLesson, setViewSubmissionsLesson] = useState(null);

  const didInitRef = useRef(false);

  const handleLogout = useCallback(() => {
    localStorage.removeItem('teacher_jwt');
    localStorage.removeItem('auth_jwt');
    localStorage.removeItem('ls_student_name');
    localStorage.removeItem('ls_student_id');
    setIsAuthenticated(false);
    setIsTeacher(false);
    setCurrentUser(null);
    currentUserRef.current = null;
    window.history.pushState({}, '', '/');
    setView('role_select');
  }, []);

  const fetchLessons = useCallback(async (scope = '') => {
    setLoading(true);
    try {
      const scopeParam = scope ? `?scope=${encodeURIComponent(scope)}` : '';
      const res = await fetch(`/api/lessons${scopeParam}`, { headers: getAuthHeaders() });
      if (res.status === 401 || res.status === 403) {
        handleLogout();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) setLessons(data);
      }
    } catch (e) {
      console.error('Could not fetch lessons:', e);
    } finally {
      setLoading(false);
    }
  }, [handleLogout]);

  const openLesson = useCallback(async (lessonId, _navigate = true, teacherRole = true) => {
    try {
      const res = await fetch(`/api/lessons/${lessonId}`, { headers: getAuthHeaders() });
      if (!res.ok) {
        toast.error('Урок не найден или был удалён');
        setView(teacherRole ? 'library' : 'student_dashboard');
        return;
      }
      const data = await res.json();
      if (data?.error) {
        toast.error(data.error);
        return;
      }
      setActiveLesson(data);
      setRoomId(lessonId);
      setIsTeacher(teacherRole);
      setView('room');
    } catch {
      toast.error('Ошибка загрузки урока');
    }
  }, [toast]);

  const openRoomSession = useCallback(async (targetRoomId, teacherRole = true) => {
    try {
      const stateRes = await fetch(`/api/rooms/${targetRoomId}/state`, { headers: getAuthHeaders() });
      if (!stateRes.ok) {
        await openLesson(targetRoomId, false, teacherRole);
        return;
      }
      const stateData = await stateRes.json();
      const targetLessonId = stateData.lessonId || targetRoomId;

      const lessonRes = await fetch(`/api/lessons/${targetLessonId}`, { headers: getAuthHeaders() });
      if (!lessonRes.ok) {
        toast.error('Урок для этой комнаты не найден');
        setView(teacherRole ? 'library' : 'student_dashboard');
        return;
      }
      const lessonData = await lessonRes.json();

      setActiveLesson(lessonData);
      setRoomId(targetRoomId);
      setIsTeacher(teacherRole);
      setView('room');
    } catch {
      await openLesson(targetRoomId, false, teacherRole);
    }
  }, [openLesson, toast]);

  const resolveRoute = useCallback((explicitUser) => {
    const user = explicitUser !== undefined ? explicitUser : currentUserRef.current;
    const pathname = window.location.pathname.toLowerCase();
    const params = new URLSearchParams(window.location.search);

    const sessionParam = params.get('session');
    const roomParam = params.get('room');
    const roleParam = params.get('role');
    const hwParam = params.get('homework');
    const trainerParam = params.get('trainer');

    const activeRoomId = sessionParam || roomParam;

    if (trainerParam) {
      setIsTeacher(false);
      openLesson(trainerParam, false, false);
      return;
    }

    if (hwParam) {
      setIsTeacher(false);
      openLesson(hwParam, false, false);
      return;
    }

    if (activeRoomId) {
      const isTeacherUser = Boolean(user?.role === 'teacher' || user?.role === 'admin' || user?.isMaster);
      const teacher = roleParam === 'teacher' && isTeacherUser;
      setIsTeacher(teacher);
      openRoomSession(activeRoomId, teacher);
      return;
    }

    if (pathname.startsWith('/teacher')) {
      const isTeacherUser = Boolean(user && (user.role === 'teacher' || user.role === 'admin' || user.isMaster));
      if (isTeacherUser) {
        setIsTeacher(true);
        setIsAuthenticated(true);
        fetchLessons();
        setView('library');
      } else {
        setIsTeacher(true);
        setIsAuthenticated(false);
        setView('auth_teacher');
      }
      return;
    }

    if (pathname.startsWith('/student')) {
      if (user && user.role === 'student') {
        setIsTeacher(false);
        setIsAuthenticated(true);
        setView('student_dashboard');
      } else {
        setIsTeacher(false);
        setIsAuthenticated(false);
        setView('auth_student');
      }
      return;
    }

    if (user && (user.role === 'teacher' || user.role === 'admin' || user.isMaster)) {
      window.history.replaceState({}, '', '/teacher');
      setIsTeacher(true);
      setIsAuthenticated(true);
      fetchLessons();
      setView('library');
    } else if (user && user.role === 'student') {
      window.history.replaceState({}, '', '/student');
      setIsTeacher(false);
      setIsAuthenticated(true);
      setView('student_dashboard');
    } else {
      setView('role_select');
    }
  }, [fetchLessons, openLesson, openRoomSession]);

  const resolveRouteRef = useRef(resolveRoute);
  resolveRouteRef.current = resolveRoute;

  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;

    const initAuth = async () => {
      const token = getAuthToken();
      let identifiedUser = null;

      if (token) {
        try {
          const res = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } });
          if (res.ok) {
            const data = await res.json();
            identifiedUser = data.user || null;
            if (identifiedUser) {
              setCurrentUser(identifiedUser);
              currentUserRef.current = identifiedUser;
              setIsAuthenticated(true);
            }
          } else {
            localStorage.removeItem('teacher_jwt');
            localStorage.removeItem('auth_jwt');
          }
        } catch {}
      }

      resolveRouteRef.current(identifiedUser);
    };

    initAuth();
  }, []);

  useEffect(() => {
    const handlePopState = () => resolveRouteRef.current();
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleAuthSuccess = (user) => {
    setCurrentUser(user);
    currentUserRef.current = user;
    setIsAuthenticated(true);
    setLoginError(false);

    if (user.role === 'teacher' || user.role === 'admin' || user.isMaster) {
      window.history.pushState({}, '', '/teacher');
      setIsTeacher(true);
      fetchLessons();
      setView('library');
    } else {
      window.history.pushState({}, '', '/student');
      setIsTeacher(false);
      setView('student_dashboard');
    }
  };

  const handleTeacherLogin = async (passwordInput) => {
    const clean = (passwordInput || '').trim();
    if (!clean) return;

    try {
      const res = await fetch('/api/teacher/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: clean })
      });
      const data = await res.json();

      if (res.ok && data.token) {
        localStorage.setItem('teacher_jwt', data.token);
        localStorage.setItem('auth_jwt', data.token);
        const masterUser = data.user || { role: 'admin', isMaster: true, name: 'Владелец (Master)' };
        setCurrentUser(masterUser);
        currentUserRef.current = masterUser;
        setIsAuthenticated(true);
        setIsTeacher(true);
        setLoginError(false);
        fetchLessons();
        window.history.pushState({}, '', '/teacher');
        setView('library');
      } else {
        setLoginError(true);
      }
    } catch {
      setLoginError(true);
    }
  };

  const handleLaunchClassroom = async (lessonId) => {
    try {
      const [createData, lessonData] = await Promise.all([
        apiFetch('/api/rooms/create', {
          method: 'POST',
          body: JSON.stringify({ lessonId })
        }),
        apiFetch(`/api/lessons/${lessonId}`)
      ]);

      if (createData.sessionId) {
        window.history.pushState({}, '', `/?room=${createData.sessionId}&role=teacher`);
        setActiveLesson(lessonData);
        setRoomId(createData.sessionId);
        setIsTeacher(true);
        setView('room');
      }
    } catch (e) {
      toast.error(e.message || 'Ошибка запуска сессии');
    }
  };

  const handleEditLesson = async (lessonSummary) => {
    try {
      const fullLessonData = await apiFetch(`/api/lessons/${lessonSummary.id}`);
      setEditingLesson(fullLessonData);
      setView('create');
    } catch {
      toast.error('Ошибка загрузки содержимого урока');
    }
  };

  const handleCreateNew = () => {
    setEditingLesson(null);
    setView('create');
  };

  const handleSaveLesson = async (newLesson) => {
    try {
      const data = await apiFetch('/api/lessons', {
        method: 'POST',
        body: JSON.stringify(newLesson)
      });
      if (data.success) {
        toast.success('Урок успешно сохранён!');
        setEditingLesson(null);
        fetchLessons();
        setView('library');
        return true;
      }
    } catch (e) {
      toast.error(e.message || 'Ошибка сохранения урока');
    }
  };

  const handleDeleteLesson = async (id, e) => {
    e.stopPropagation();
    const ok = await confirm({
      title: 'Удалить урок?',
      message: 'Урок и все связанные с ним результаты ДЗ будут удалены безвозвратно.',
      confirmText: 'Удалить',
      danger: true
    });
    if (!ok) return;

    try {
      const data = await apiFetch(`/api/lessons/${id}`, { method: 'DELETE' });
      if (data.success) {
        toast.success('Урок удалён');
        fetchLessons();
      }
    } catch (err) {
      toast.error(err.message || 'Ошибка удаления');
    }
  };

  const handleLaunchTrainerFromDictionary = (wordsList) => {
    if (!wordsList || wordsList.length === 0) return;
    const generatedLesson = generateVocabLesson('My Saved Vocabulary', 'B2', wordsList);
    setActiveLesson(generatedLesson);
    setRoomId(generatedLesson.id);
    setView('room');
    setIsTeacher(false);
  };

  const isMasterUser = Boolean(currentUser?.isMaster || currentUser?.role === 'admin');

  return (
    <div className="min-h-screen bg-calm-canvas text-slate-900 font-sans">
      {isTeacher && isAuthenticated && view !== 'room' && (
        <TeacherHeader
          view={view}
          setView={setView}
          user={currentUser}
          onLogout={handleLogout}
        />
      )}

      {!isTeacher && isAuthenticated && view !== 'room' && (
        <StudentHeader
          user={currentUser}
          onLogout={handleLogout}
          onOpenDictionary={() => setView('dictionary')}
        />
      )}

      <main className={view === 'room' ? 'w-full' : 'max-w-6xl mx-auto px-4 py-8'}>
        {view === 'loading' && (
          <div className="max-w-md mx-auto my-24 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto text-xl animate-pulse">
              🎓
            </div>
            <p className="text-xs font-bold text-slate-400">Загрузка Lesson Engine...</p>
          </div>
        )}

        {view === 'role_select' && (
          <div className="max-w-md mx-auto my-14 bg-white p-8 sm:p-10 rounded-3xl border border-slate-200/90 shadow-soft text-center space-y-6 animate-slide-up">
            <div className="w-16 h-16 bg-gradient-to-br from-indigo-50 to-purple-50 border border-indigo-100 text-indigo-600 rounded-3xl flex items-center justify-center mx-auto text-3xl font-extrabold shadow-2xs">
              🎓
            </div>
            <div>
              <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">Lesson Engine</h2>
              <p className="text-slate-500 text-xs mt-1.5 leading-relaxed">
                Выберите ваш профиль для входа на платформу
              </p>
            </div>

            <div className="space-y-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  window.history.pushState({}, '', '/student');
                  setView('auth_student');
                }}
                className="w-full p-4 rounded-2xl border border-indigo-200 hover:border-indigo-500 bg-indigo-50/40 hover:bg-indigo-50/80 transition text-left flex items-center justify-between cursor-pointer group shadow-2xs"
              >
                <div className="flex items-center gap-3.5">
                  <span className="w-10 h-10 rounded-xl bg-white border border-indigo-100 flex items-center justify-center text-xl shadow-2xs">🧑‍🎓</span>
                  <div>
                    <h4 className="font-extrabold text-slate-900 text-sm">Я Ученик</h4>
                    <p className="text-[11px] text-slate-500 font-medium">Мой словарь, задания и вход в класс</p>
                  </div>
                </div>
                <span className="text-indigo-600 font-extrabold text-sm group-hover:translate-x-1 transition">➔</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  window.history.pushState({}, '', '/teacher');
                  setView('auth_teacher');
                }}
                className="w-full p-4 rounded-2xl border border-slate-200 hover:border-indigo-500 bg-white hover:bg-slate-50 transition text-left flex items-center justify-between cursor-pointer group shadow-2xs"
              >
                <div className="flex items-center gap-3.5">
                  <span className="w-10 h-10 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center text-xl">👨‍🏫</span>
                  <div>
                    <h4 className="font-extrabold text-slate-900 text-sm">Я Преподаватель</h4>
                    <p className="text-[11px] text-slate-500 font-medium">Конструктор уроков, библиотека, ученики</p>
                  </div>
                </div>
                <span className="text-slate-400 group-hover:text-indigo-600 font-extrabold text-sm group-hover:translate-x-1 transition">➔</span>
              </button>
            </div>
          </div>
        )}

        {view === 'auth_student' && (
          <TeacherAuthModal
            initialRole="student"
            onAuthSuccess={handleAuthSuccess}
            onCancel={() => {
              window.history.pushState({}, '', '/');
              setView('role_select');
            }}
          />
        )}

        {view === 'auth_teacher' && (
          <TeacherAuthModal
            initialRole="teacher"
            onLogin={handleTeacherLogin}
            onAuthSuccess={handleAuthSuccess}
            loginError={loginError}
            onCancel={() => {
              window.history.pushState({}, '', '/');
              setView('role_select');
            }}
          />
        )}

        {view === 'student_dashboard' && isAuthenticated && (
          <StudentDashboard
            onOpenLesson={(id) => openLesson(id, true, false)}
            onJoinRoom={(targetRoomId) => openRoomSession(targetRoomId, false)}
            onLaunchVocabTrainer={handleLaunchTrainerFromDictionary}
            onLogout={handleLogout}
          />
        )}

        {view === 'dictionary' && (
          <DictionaryView
            onLaunchTrainer={handleLaunchTrainerFromDictionary}
            onBack={() => setView(isTeacher ? 'library' : 'student_dashboard')}
          />
        )}

        {view === 'library' && isTeacher && isAuthenticated && (
          <LibraryView
            lessons={lessons}
            loading={loading}
            isMaster={isMasterUser}
            onScopeChange={(scope) => fetchLessons(scope)}
            onOpenLesson={handleLaunchClassroom}
            onCreateNew={handleCreateNew}
            onEditLesson={handleEditLesson}
            onDeleteLesson={handleDeleteLesson}
            onViewSubmissions={l => setViewSubmissionsLesson(l)}
            onReloadLessons={() => fetchLessons()}
          />
        )}

        {view === 'students' && isTeacher && isAuthenticated && <StudentsView />}

        {view === 'vocab' && isTeacher && isAuthenticated && (
          <VocabTrainerView
            onSaveLesson={handleSaveLesson}
            onCancel={() => { fetchLessons(); setView('library'); }}
          />
        )}

        {view === 'create' && isTeacher && isAuthenticated && (
          <CreateLessonView
            draftOwner={currentUser?.id || (isMasterUser ? 'master' : currentUser?.email)}
            initialLesson={editingLesson}
            onSaveLesson={handleSaveLesson}
            onCancel={() => { setEditingLesson(null); setView('library'); }}
          />
        )}

        {view === 'prompts' && isTeacher && isAuthenticated && <AIPromptsView />}

        {view === 'room' && activeLesson && (
          <RoomView
            activeLesson={activeLesson}
            roomId={roomId}
            isTeacher={isTeacher}
            onExitRoom={() => {
              window.history.pushState({}, '', isTeacher ? '/teacher' : '/student');
              setView(isTeacher && isAuthenticated ? 'library' : 'student_dashboard');
            }}
          />
        )}

        {viewSubmissionsLesson && isTeacher && isAuthenticated && (
          <SubmissionsModal lesson={viewSubmissionsLesson} onClose={() => setViewSubmissionsLesson(null)} />
        )}
      </main>
    </div>
  );
}
