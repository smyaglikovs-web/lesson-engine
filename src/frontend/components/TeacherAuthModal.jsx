import React, { useState } from 'react';
import { GraduationCap, KeyRound, Eye, EyeOff, ArrowLeft, User, BookOpen } from 'lucide-react';

export const TeacherAuthModal = ({ initialRole = 'teacher', onLogin, onAuthSuccess, loginError, onCancel }) => {
  const [authMode, setAuthMode] = useState('login');
  const [role, setRole] = useState(initialRole || 'teacher');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const handleAccountSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (!email.trim() || !password.trim()) {
      setErrorMsg('Пожалуйста, заполните email и пароль');
      return;
    }

    if (authMode === 'register' && !name.trim()) {
      setErrorMsg('Пожалуйста, введите ваше имя');
      return;
    }

    setLoading(true);
    const endpoint = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password: password.trim(),
          name: name.trim(),
          role
        })
      });

      const data = await res.json();
      if (res.ok && data.success && data.token) {
        localStorage.setItem('auth_jwt', data.token);

        if (data.user.role === 'teacher' || data.user.role === 'admin' || data.user.isMaster) {
          localStorage.setItem('teacher_jwt', data.token);
        } else {
          localStorage.setItem('ls_student_name', data.user.name);
          localStorage.setItem('ls_student_id', data.user.id);
          localStorage.removeItem('teacher_jwt');
        }

        if (onAuthSuccess) {
          onAuthSuccess(data.user);
        } else if (onLogin) {
          onLogin(password.trim());
        }
      } else {
        setErrorMsg(data.error || 'Ошибка входа');
      }
    } catch {
      setErrorMsg('Ошибка соединения с сервером');
    } finally {
      setLoading(false);
    }
  };

  const handleLegacySubmit = async (e) => {
    e.preventDefault();
    if (!password.trim()) return;
    setLoading(true);
    await onLogin(password.trim());
    setLoading(false);
  };

  return (
    <div className="max-w-md mx-auto my-12 bg-white p-7 sm:p-9 rounded-3xl border border-slate-200/90 shadow-soft space-y-6 animate-slide-up">
      <div className="text-center space-y-2">
        <div className="w-14 h-14 bg-indigo-50 border border-indigo-100 text-indigo-600 rounded-2xl flex items-center justify-center mx-auto shadow-2xs">
          {authMode === 'legacy_password' ? <KeyRound className="w-6 h-6" /> : <GraduationCap className="w-7 h-7" />}
        </div>
        <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">
          {authMode === 'legacy_password'
            ? 'Мастер-пароль школы'
            : authMode === 'register'
            ? 'Создать аккаунт'
            : 'Вход в систему'}
        </h2>
        <p className="text-slate-500 text-xs">
          {authMode === 'legacy_password'
            ? 'Быстрый вход для владельца платформы'
            : 'Войдите со своим email и паролем для доступа к платформе'}
        </p>
      </div>

      {authMode !== 'legacy_password' ? (
        <form onSubmit={handleAccountSubmit} className="space-y-4">
          <div className="flex p-1 bg-slate-100 rounded-xl text-xs font-bold">
            <button
              type="button"
              onClick={() => { setAuthMode('login'); setErrorMsg(''); }}
              className={`flex-1 py-2 rounded-lg transition cursor-pointer ${
                authMode === 'login' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Вход
            </button>
            <button
              type="button"
              onClick={() => { setAuthMode('register'); setErrorMsg(''); }}
              className={`flex-1 py-2 rounded-lg transition cursor-pointer ${
                authMode === 'register' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Регистрация
            </button>
          </div>

          {authMode === 'register' && (
            <>
              <div className="grid grid-cols-2 gap-2 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setRole('student')}
                  className={`p-2.5 rounded-xl border text-center transition cursor-pointer flex items-center justify-center gap-1.5 ${
                    role === 'student' ? 'bg-indigo-50 border-indigo-500 text-indigo-900' : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Я ученик</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRole('teacher')}
                  className={`p-2.5 rounded-xl border text-center transition cursor-pointer flex items-center justify-center gap-1.5 ${
                    role === 'teacher' ? 'bg-indigo-50 border-indigo-500 text-indigo-900' : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Я учитель</span>
                </button>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">Ваше имя</label>
                <input
                  type="text"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="Анна Смирнова"
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 focus:bg-white focus:border-indigo-600 rounded-xl text-xs font-bold text-slate-900 outline-none"
                />
              </div>
            </>
          )}

          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">Email</label>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="name@example.com"
              autoComplete="email"
              className="w-full px-4 py-3 bg-slate-50 border border-slate-200 focus:bg-white focus:border-indigo-600 rounded-xl text-xs font-bold text-slate-900 outline-none"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">Пароль</label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 focus:bg-white focus:border-indigo-600 rounded-xl text-xs font-bold text-slate-900 outline-none pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {(errorMsg || loginError) && (
            <p className="text-xs text-rose-600 font-bold bg-rose-50 px-3 py-2 rounded-xl border border-rose-200">
              {errorMsg || 'Неверный пароль или email'}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs shadow-sm transition disabled:opacity-40 cursor-pointer"
          >
            {loading ? 'Обработка...' : authMode === 'register' ? 'Зарегистрироваться' : 'Войти'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleLegacySubmit} className="space-y-4">
          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              Мастер-пароль преподавателя
            </label>
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-4 py-3 bg-slate-50 border border-slate-200 focus:bg-white focus:border-indigo-600 rounded-xl text-xs font-bold text-slate-900 outline-none"
            />
            {loginError && (
              <p className="text-xs text-rose-600 font-bold pt-1">Неверный пароль</p>
            )}
          </div>

          <button
            type="submit"
            disabled={loading || !password.trim()}
            className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs shadow-sm transition cursor-pointer"
          >
            {loading ? 'Проверка...' : 'Войти по паролю'}
          </button>
        </form>
      )}

      <div className="pt-2 border-t border-slate-100 flex justify-between items-center text-xs">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="font-bold text-slate-400 hover:text-slate-700 cursor-pointer flex items-center gap-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Назад</span>
          </button>
        )}

        {authMode === 'legacy_password' ? (
          <button
            type="button"
            onClick={() => { setAuthMode('login'); setErrorMsg(''); }}
            className="font-bold text-indigo-600 hover:underline cursor-pointer ml-auto"
          >
            Войти по Email
          </button>
        ) : (
          <button
            type="button"
            onClick={() => { setAuthMode('legacy_password'); setErrorMsg(''); }}
            className="font-bold text-slate-400 hover:text-slate-700 cursor-pointer ml-auto flex items-center gap-1"
          >
            <KeyRound className="w-3 h-3" />
            <span>Пароль школы</span>
          </button>
        )}
      </div>
    </div>
  );
};
