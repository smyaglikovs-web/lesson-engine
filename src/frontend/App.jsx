import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { ArrowUpRight, GraduationCap, MessagesSquare, PanelsTopLeft } from 'lucide-react';
import { isDiagnosticOwner } from '../diagnosticOwner.js';
import { TeacherHeader } from './components/TeacherHeader.jsx';
import { StudentHeader } from './components/StudentHeader.jsx';
import { TeacherAuthModal } from './components/TeacherAuthModal.jsx';
import { createLocalVocabPracticeLesson, readVocabPracticeLesson } from './utils/vocabPractice.js';
import { apiFetch, clearAuthTokens, getAuthToken } from './utils/api.js';
import { roomExitTarget } from './utils/classroomMode.js';
import { useFeedback } from './components/ui/FeedbackProvider.jsx';
import { DeferredView, lazyView } from './components/ui/DeferredView.jsx';

const LibraryView = lazyView(() => import('./components/LibraryView.jsx'), 'LibraryView');
const StudentsView = lazyView(() => import('./components/StudentsView.jsx'), 'StudentsView');
const CreateLessonView = lazyView(() => import('./components/CreateLessonView.jsx'), 'CreateLessonView');
const AIPromptsView = lazyView(() => import('./components/AIPromptsView.jsx'), 'AIPromptsView');
const RoomView = lazyView(() => import('./components/RoomView.jsx'), 'RoomView');
const SubmissionsModal = lazyView(() => import('./components/SubmissionsModal.jsx'), 'SubmissionsModal');
const VocabTrainerView = lazyView(() => import('./components/VocabTrainerView.jsx'), 'VocabTrainerView');
const VocabPracticeView = lazyView(() => import('./components/VocabPracticeView.jsx'), 'VocabPracticeView');
const DictionaryView = lazyView(() => import('./components/DictionaryView.jsx'), 'DictionaryView');
const StudentDashboard = lazyView(() => import('./components/StudentDashboard.jsx'), 'StudentDashboard');

export default function App() {
  const { toast, confirm } = useFeedback();

  const [view, setView] = useState('loading');
  const [studentHomeRevision, setStudentHomeRevision] = useState(0);
  const [lessons, setLessons] = useState([]);
  const [lessonListError, setLessonListError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeLesson, setActiveLesson] = useState(null);
  const [editingLesson, setEditingLesson] = useState(null);

  const [currentUser, setCurrentUser] = useState(null);
  const currentUserRef = useRef(null);
  currentUserRef.current = currentUser;

  const [isTeacher, setIsTeacher] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [loginError, setLoginError] = useState(false);
  const [authCheckError,setAuthCheckError]=useState(false);
  const lessonRequestVersion=useRef(0);

  const [roomId, setRoomId] = useState('');
  const [roomMode, setRoomMode] = useState('live');
  const [viewSubmissionsLesson, setViewSubmissionsLesson] = useState(null);

  const didInitRef = useRef(false);

  const handleLogout = useCallback(() => {
    lessonRequestVersion.current++;clearAuthTokens();
    for(const key of ['ls_student_name','ls_student_id'])try{localStorage.removeItem(key);}catch{}
    setIsAuthenticated(false);
    setIsTeacher(false);
    setLessons([]);
    setEditingLesson(null);
    setActiveLesson(null);
    setViewSubmissionsLesson(null);
    setCurrentUser(null);
    currentUserRef.current = null;
    window.history.pushState({}, '', '/');
    setView('role_select');
  }, []);

  const fetchLessons = useCallback(async (scope = '') => {
    const version=++lessonRequestVersion.current;
    setLoading(true);
    setLessonListError(false);
    try {
      const scopeParam = scope ? `?scope=${encodeURIComponent(scope)}` : '';
      const data=await apiFetch(`/api/lessons${scopeParam}`,{timeoutMs:20000});
      if(version!==lessonRequestVersion.current)return;
      if(!Array.isArray(data))throw Error('Invalid lesson list');setLessons(data);
    } catch(e){
      if(version!==lessonRequestVersion.current)return;
      if(e.status===401||e.status===403){handleLogout();return;}
      setLessonListError(true);
    }finally{if(version===lessonRequestVersion.current)setLoading(false);}
  }, [handleLogout]);

  const exitClassroom = useCallback((replace = false) => {
    const target = roomExitTarget(currentUserRef.current);
    window.history[replace ? 'replaceState' : 'pushState']({}, '', target.path);
    setIsTeacher(target.isTeacher);
    setActiveLesson(null);
    setRoomId('');
    if (target.isTeacher) fetchLessons();
    setView(target.view);
  }, [fetchLessons]);

  const openLesson = useCallback(async (lessonId, navigate = true, teacherRole = true, mode = teacherRole ? 'live' : 'homework') => {
    try {
      const data=await apiFetch(`/api/lessons/${encodeURIComponent(lessonId)}`,{timeoutMs:20000});
      if(!data||typeof data!=='object')throw Error('Некорректный урок');
      if (data?.error) {
        toast.error(data.error);
        exitClassroom(true);
        return;
      }
      if (navigate) {
        const key = mode === 'practice' ? 'trainer' : mode === 'homework' ? 'homework' : 'room';
        const params = new URLSearchParams({ [key]: lessonId });
        if (mode === 'live' && teacherRole) params.set('role', 'teacher');
        window.history.pushState({}, '', '/?' + params);
      }
      setRoomMode(mode);
      setActiveLesson(data);
      setRoomId(lessonId);
      setIsTeacher(teacherRole);
      setView('room');
    } catch(e){
      toast.error(e.status===404?'Урок не найден или был удалён':'Не удалось загрузить урок. Попробуйте ещё раз.');
      exitClassroom(true);
    }
  }, [toast, exitClassroom]);

  const openRoomSession = useCallback(async (targetRoomId, teacherRole = true, navigate = false) => {
    try {
      let stateData;
      try{stateData=await apiFetch(`/api/rooms/${encodeURIComponent(targetRoomId)}/state`,{timeoutMs:12000});}
      catch(e){if(e.status===404){await openLesson(targetRoomId,navigate,teacherRole,'live');return;}throw e;}
      const targetLessonId=stateData?.lessonId||targetRoomId;
      const lessonData=await apiFetch(`/api/lessons/${encodeURIComponent(targetLessonId)}`,{timeoutMs:20000});
      if(!lessonData||typeof lessonData!=='object'||lessonData.error)throw Error('Некорректный урок');

      if (navigate) {
        const params = new URLSearchParams({ room: targetRoomId });
        if (teacherRole) params.set('role', 'teacher');
        window.history.pushState({}, '', '/?' + params);
      }
      setRoomMode('live');
      setActiveLesson(lessonData);
      setRoomId(targetRoomId);
      setIsTeacher(teacherRole);
      setView('room');
    } catch(e){
      toast.error(e.status===404?'Урок для этой комнаты не найден':'Не удалось подключиться к комнате. Попробуйте ещё раз.');exitClassroom(true);
    }
  }, [openLesson, toast, exitClassroom]);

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
      openLesson(trainerParam, false, false, 'practice');
      return;
    }

    if (hwParam) {
      setIsTeacher(false);
      openLesson(hwParam, false, false, 'homework');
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

  const retryAuth=useCallback(async()=>{
    setView('loading');setAuthCheckError(false);
    let identifiedUser=null;const token=getAuthToken();
    if(token){
      try{
        const data=await apiFetch('/api/auth/me',{headers:{Authorization:`Bearer ${token}`},timeoutMs:12000});
        if(!data?.user)throw Error('Сервер не подтвердил профиль.');
        identifiedUser=data.user;setCurrentUser(identifiedUser);currentUserRef.current=identifiedUser;setIsAuthenticated(true);
      }catch(e){
        if(e.status===401||e.status===403)clearAuthTokens();
        else{setAuthCheckError(true);setView('auth_check_error');return;}
      }
    }
    resolveRouteRef.current(identifiedUser);
  },[]);
  useEffect(()=>{if(!didInitRef.current){didInitRef.current=true;retryAuth();}},[retryAuth]);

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
      const data=await apiFetch('/api/teacher/login',{method:'POST',auth:false,timeoutMs:15000,body:JSON.stringify({password:clean})});
      if(data?.token){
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
    }catch(e){
      if(e.status===401||e.status===403)setLoginError(true);else throw e;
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
        setRoomMode('live');
        setIsTeacher(true);
        setView('room');
      }
    } catch (e) {
      toast.error(e.message || 'Ошибка запуска сессии');
    }
  };

  const handleEditLesson = async (lessonSummary, imported) => {
    try {
      const fullLessonData = imported || await apiFetch(`/api/lessons/${lessonSummary.id}`);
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
    const generatedLesson = createLocalVocabPracticeLesson(wordsList);
    if (!generatedLesson) { toast.info('Нет подходящих слов для тренировки.'); return; }
    setActiveLesson(generatedLesson);
    setRoomId(generatedLesson.id);
    setRoomMode('practice');
    setView('room');
    setIsTeacher(false);
  };

  const adaptiveVocab = useMemo(() => roomMode === 'practice' ? readVocabPracticeLesson(activeLesson) : null, [roomMode, activeLesson]);
  const isMasterUser = Boolean(currentUser?.isMaster || currentUser?.role === 'admin');
  const teacherWorkspace = isTeacher && isAuthenticated && view !== 'room';

  return (
    <div className={`min-h-screen bg-calm-canvas text-slate-900 font-sans ${teacherWorkspace ? 'teacher-workspace' : ''}`}>
      {isAuthenticated && view !== 'room' && <a className="studio-skip" href="#lesson-content">Перейти к содержимому</a>}
      {isTeacher && isAuthenticated && view !== 'room' && (
        <TeacherHeader
          view={view}
          setView={next => {
            if (next === 'create' && view !== 'create') handleCreateNew();
            else setView(next);
          }}
          user={currentUser}
          onLogout={handleLogout}
        />
      )}

      {!isTeacher && isAuthenticated && view !== 'room' && (
        <StudentHeader
          user={currentUser}
          onHome={() => { setStudentHomeRevision(n => n + 1); setView('student_dashboard'); }}
          onLogout={handleLogout}
          onOpenDictionary={() => setView('dictionary')}
        />
      )}

      <main id="lesson-content" tabIndex={-1} className={view === 'room' ? 'w-full' : teacherWorkspace ? 'teacher-workspace-main' : 'max-w-6xl mx-auto px-4 py-5 sm:py-8'}>
        <DeferredView resetKey={view}>
        {view === 'loading' && (
          <div className="max-w-md mx-auto my-24 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto text-xl animate-pulse">
              🎓
            </div>
            <p className="text-xs font-bold text-slate-400">Загрузка Lesson Engine...</p>
          </div>
        )}

        {view==='auth_check_error'&&authCheckError&&<section className="paper-message max-w-md mx-auto my-20" role="alert"><h2>Не удалось проверить вход</h2><p>Сервер временно не отвечает. Сохранённая сессия не удалена.</p><div className="flex flex-wrap gap-2 justify-center"><button type="button" className="paper-primary" onClick={retryAuth}>Повторить подключение</button><button type="button" className="creation-secondary" onClick={handleLogout}>Сменить аккаунт</button></div></section>}

        {view === 'role_select' && (
          <section aria-labelledby="welcome-heading" className="studio-welcome">
            <div className="studio-welcome__intro">
              <p className="studio-eyebrow"><GraduationCap size={21} aria-hidden="true"/> Lesson Engine</p>
              <h1 id="welcome-heading">Язык начинается<br/>с разговора<span aria-hidden="true">.</span></h1>
              <p className="studio-lead">Пространство для уроков один на один: учитель готовит занятие, ученик практикуется и видит свой прогресс.</p>
              <div aria-hidden="true" className="studio-welcome__marks"><span>Aa</span><span>¿?</span><span>…</span></div>
            </div>
            <div className="studio-welcome__roles">
              <p className="studio-kicker">Вход на платформу</p>
              <h2>Выберите кабинет</h2>
              {[
                { path: '/student', target: 'auth_student', label: 'Я ученик', text: 'Войти в класс, повторить урок и открыть словарь.', icon: MessagesSquare },
                { path: '/teacher', target: 'auth_teacher', label: 'Я преподаватель', text: 'Собрать урок, пригласить ученика и проверить работы.', icon: PanelsTopLeft },
              ].map(({ path, target, label, text, icon: Icon }) => (
                <button key={target} type="button" className="studio-role" onClick={() => { window.history.pushState({}, '', path); setView(target); }}>
                  <span className="studio-role__icon"><Icon size={22} aria-hidden="true"/></span>
                  <span><strong>{label}</strong><small>{text}</small></span>
                  <ArrowUpRight size={17} aria-hidden="true"/>
                </button>
              ))}
            </div>
          </section>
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
            key={studentHomeRevision}
            user={currentUser}
            onOpenLesson={(id) => openLesson(id, true, false, 'practice')}
            onJoinRoom={(targetRoomId) => openRoomSession(targetRoomId, false, true)}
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
            loadError={lessonListError}
            loading={loading}
            isMaster={isMasterUser}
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
            onStartLive={handleLaunchClassroom}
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

        {view === 'prompts' && isTeacher && isAuthenticated && <AIPromptsView onCreateLesson={handleCreateNew} isOwner={isDiagnosticOwner(currentUser)} />}

        {view === 'room' && activeLesson && adaptiveVocab && (
          <VocabPracticeView key={'adaptive-vocab:'+roomId} sessionKey={roomId} {...adaptiveVocab} onExit={() => exitClassroom()} />
        )}
        {view === 'room' && activeLesson && !adaptiveVocab && (
          <RoomView
            key={roomMode + ':' + roomId}
            mode={roomMode}
            activeLesson={activeLesson}
            roomId={roomId}
            isTeacher={isTeacher}
            onExitRoom={() => exitClassroom()}
          />
        )}

        </DeferredView>

        {viewSubmissionsLesson && isTeacher && isAuthenticated && (
          <DeferredView onDismiss={() => setViewSubmissionsLesson(null)}>
            <SubmissionsModal lesson={viewSubmissionsLesson} onClose={() => setViewSubmissionsLesson(null)} />
          </DeferredView>
        )}
      </main>
    </div>
  );
}
