import React,{useRef,useState} from 'react';
import {KeyRound,ArrowRight} from 'lucide-react';
import {apiFetch} from '../utils/api.js';
import {StudioMark} from './TeacherHeader.jsx';

export function StudentInviteView({token,user,onAccepted,onCancel,telegram=false}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const flight=useRef(false);
  async function accept(){
    if(flight.current)return;flight.current=true;setBusy(true);setError('');
    try{
      // Do not consume a one-time invitation if session storage is disabled.
      localStorage.setItem('ls_invite_storage_test','1');
      localStorage.removeItem('ls_invite_storage_test');
    }catch{setError('Разрешите сохранение данных сайта в браузере и попробуйте снова.');flight.current=false;setBusy(false);return;}
    try{
      const data=await apiFetch(telegram?'/api/auth/telegram-handoff':'/api/auth/student-invite',{method:'POST',auth:false,body:JSON.stringify({token}),timeoutMs:15000});
      if(!data?.success||!data.token||!data.user?.managedStudent)throw Error('Вход не подтверждён.');
      try{
        localStorage.setItem('auth_jwt',data.token);
        localStorage.removeItem('teacher_jwt');
        localStorage.setItem('ls_student_id',data.user.id);
        localStorage.setItem('ls_student_name',data.user.name);
      }catch{throw Error('Вход получен, но браузер не смог сохранить его. '+(telegram?'Откройте новую ссылку в Telegram.':'Попросите новое приглашение.'));}
      onAccepted(data.user,data.token,telegram?data.targetPath:undefined);
    }catch(e){setError(e.message||'Не удалось войти.');}
    finally{flight.current=false;setBusy(false);}
  }
  return <section className="paper-auth" aria-labelledby="invite-title">
    <header className="paper-auth-header"><span className="paper-auth-brand"><StudioMark/><span>Lesson Engine<small>language studio</small></span></span><h1 id="invite-title">{telegram?'Вход из Telegram':'Вход по приглашению'}</h1><p>{telegram?'Откройте связанный личный кабинет на сайте.':'Откройте личный кабинет, созданный преподавателем.'}</p></header>
    <div className="paper-auth-form" aria-busy={busy}>
      <p>{telegram?'Защищённая ссылка действует две минуты и только один раз. Подтвердите вход в браузере.':'Приглашение действует один раз. Для входа не нужно придумывать пароль или вводить email.'}</p>
      {user&&<p className="paper-message">Сейчас вы вошли как {user.name}. Продолжение переключит кабинет на ученика из приглашения.</p>}
      {error&&<p role="alert" className="paper-error">{error}</p>}
      <button className="paper-primary paper-auth-submit" type="button" disabled={busy} onClick={accept}><KeyRound size={18}/>{busy?'Проверяем…':'Войти в кабинет'}<ArrowRight size={17}/></button>
      <button className="creation-secondary" type="button" disabled={busy} onClick={onCancel}>Отмена</button>
    </div>
  </section>;
}
