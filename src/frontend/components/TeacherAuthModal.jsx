import React, { useState, useEffect, useRef } from 'react';
import { KeyRound, Eye, EyeOff, ArrowLeft, User, BookOpen } from 'lucide-react';

import { apiFetch } from '../utils/api.js';
import { StudioMark } from './TeacherHeader.jsx';

export const TeacherAuthModal = ({ initialRole = 'teacher', onLogin, onAuthSuccess, loginError, onCancel }) => {
  const [authMode, setAuthMode] = useState('login');
  const [role, setRole] = useState(initialRole || 'teacher');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const flight=useRef(null);
  useEffect(()=>()=>flight.current?.abort(),[]);

  const handleAccountSubmit = async (e) => {
    e.preventDefault();
    if(flight.current)return;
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

    const controller=new AbortController();flight.current=controller;
    try{
      const data=await apiFetch(endpoint,{method:'POST',auth:false,timeoutMs:15000,signal:controller.signal,body:JSON.stringify({email:email.trim(),password:password.trim(),name:name.trim(),role})});
      if(controller.signal.aborted)return;
      if(data?.success&&data.token&&data.user){
        try{localStorage.setItem('auth_jwt',data.token);}catch{throw Error('В браузере недоступно хранилище для входа. Разрешите локальное сохранение в настройках сайта.');}

        if (data.user.role === 'teacher' || data.user.role === 'admin' || data.user.isMaster) {
          localStorage.setItem('teacher_jwt', data.token);
        } else {
          localStorage.setItem('ls_student_name', data.user.name);
          localStorage.setItem('ls_student_id', data.user.id);
          localStorage.removeItem('teacher_jwt');
        }

        if (onAuthSuccess) {
          onAuthSuccess(data.user,data.token);
        } else if (onLogin) {
          onLogin(password.trim());
        }
      } else {
        setErrorMsg(data?.error||'Ошибка входа');
      }
    }catch(e){if(!controller.signal.aborted)setErrorMsg(e.message||'Ошибка соединения с сервером');}
    finally{if(flight.current===controller)flight.current=null;if(!controller.signal.aborted)setLoading(false);}
  };

  const handleLegacySubmit = async (e) => {
    e.preventDefault();
    if (!password.trim() || !onLogin || loading) return;
    setErrorMsg('');
    setLoading(true);
    try { await onLogin(password.trim()); }
    catch(e){setErrorMsg(e.message||'Ошибка соединения с сервером');}
    finally { setLoading(false); }
  };

  const legacy = authMode === 'legacy_password';
  const register = authMode === 'register';
  const authHeading = legacy ? 'Пароль школы' : register ? 'Создать аккаунт' : 'Вход в систему';
  return (
    <section className="paper-auth" aria-labelledby="paper-auth-heading">
      <header className="paper-auth-header">
        <span className="paper-auth-brand">{legacy ? <KeyRound size={32}/> : <StudioMark/>} <span>Lesson Engine<small>language studio</small></span></span>
        <h1 id="paper-auth-heading">{authHeading}</h1>
        <p>{legacy ? 'Быстрый вход для владельца платформы' : register ? 'Создайте свой кабинет ученика или преподавателя.' : 'Войдите со своим email и паролем.'}</p>
      </header>
      {!legacy ? (
        <form onSubmit={handleAccountSubmit} className="paper-auth-form" aria-busy={loading}>
          <div className="paper-auth-switcher" role="group" aria-label="Способ входа">
            <button type="button" aria-pressed={!register} disabled={loading} onClick={() => {setAuthMode('login');setErrorMsg('');}}>Вход</button>
            <button type="button" aria-pressed={register} disabled={loading} onClick={() => {setAuthMode('register');setErrorMsg('');}}>Регистрация</button>
          </div>
          {register && <>
            <fieldset className="paper-auth-roles">
              <legend>Ваш кабинет</legend>
              <button type="button" aria-pressed={role==='student'} disabled={loading} onClick={()=>setRole('student')}><User size={18}/>Я ученик</button>
              <button type="button" aria-pressed={role==='teacher'} disabled={loading} onClick={()=>setRole('teacher')}><BookOpen size={18}/>Я учитель</button>
            </fieldset>
            <label htmlFor="paper-auth-name">Ваше имя</label>
            <input id="paper-auth-name" name="name" type="text" autoComplete="name" required value={name} onChange={e=>setName(e.target.value)} placeholder="Анна Смирнова"/>
          </>}
          {initialRole==='student'&&!register&&<p className="text-sm text-slate-600">Если преподаватель создал вам личную карточку, просто откройте полученную одноразовую ссылку. Email и пароль для такого входа не нужны.</p>}
          <label htmlFor="paper-auth-email">Email</label>
          <input id="paper-auth-email" name="email" type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com"/>
          <label htmlFor="paper-auth-password">Пароль</label>
          <div className="paper-password">
            <input id="paper-auth-password" name="password" type={showPassword?'text':'password'} autoComplete={register?'new-password':'current-password'} required value={password} onChange={e=>setPassword(e.target.value)} placeholder="••••••••"/>
            <button type="button" aria-label={showPassword?'Скрыть пароль':'Показать пароль'} onClick={()=>setShowPassword(v=>!v)}>{showPassword?<EyeOff size={20}/>:<Eye size={20}/>}</button>
          </div>
          {(errorMsg || loginError) && <p role="alert" className="paper-error">{errorMsg || 'Неверный пароль или email'}</p>}
          <button type="submit" className="paper-primary paper-auth-submit" disabled={loading}>{loading?'Обработка...':register?'Зарегистрироваться':'Войти'}</button>
        </form>
      ) : (
        <form onSubmit={handleLegacySubmit} className="paper-auth-form" aria-busy={loading}>
          <label htmlFor="paper-auth-legacy">Мастер-пароль преподавателя</label>
          <input id="paper-auth-legacy" name="password" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="••••••••" required/>
          {(errorMsg || loginError) && <p role="alert" className="paper-error">{errorMsg || 'Неверный пароль'}</p>}
          <button type="submit" className="paper-primary paper-auth-submit" disabled={loading||!password.trim()}>{loading?'Проверка...':'Войти по паролю'}</button>
        </form>
      )}
      <footer className="paper-auth-footer">
        {onCancel && <button type="button" disabled={legacy&&loading} onClick={onCancel}><ArrowLeft size={17}/>Назад</button>}
        {legacy ? <button type="button" disabled={loading} onClick={()=>{setAuthMode('login');setErrorMsg('');}}>Войти по Email</button>
          : onLogin && <button type="button" disabled={loading} onClick={()=>{setAuthMode('legacy_password');setErrorMsg('');}}><KeyRound size={16}/>Пароль школы</button>}
      </footer>
    </section>
  );
};
