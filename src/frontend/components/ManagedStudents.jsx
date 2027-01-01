import React,{useEffect,useRef,useState} from 'react';
import {Archive,ArrowRight,BookOpen,Check,Clipboard,KeyRound,Plus,Send,Link2,UserRound,X} from 'lucide-react';
import {apiFetch} from '../utils/api.js';
import {studentAssignmentUrl,studentInviteUrl} from '../utils/managedStudentLinks.js';
import {useFeedback} from './ui/FeedbackProvider.jsx';
import {readVocabPracticeLesson} from '../utils/vocabPractice.js';
import './managed-students.css';

const rosterPath='/api/teacher/students';
const assignmentStatus=a=>a.status==='submitted'?'Сдано':a.status==='unavailable'?'Урок недоступен':'Назначено';

function Dialog({title,children,onClose}){
  const ref=useRef(null);
  useEffect(()=>{
    const dialog=ref.current,previous=document.activeElement;
    dialog.showModal();
    return()=>{dialog.close();previous?.focus?.();};
  },[]);
  return <dialog ref={ref} className="ms-dialog" aria-label={title} onCancel={e=>{e.preventDefault();onClose();}}>
    <header className="ms-dialog-head"><h2>{title}</h2><button type="button" aria-label="Закрыть" onClick={onClose}><X size={21}/></button></header>
    <div className="ms-dialog-body">{children}</div>
  </dialog>;
}

function CopyLink({url,label}){
  const input=useRef(null);
  const [copied,setCopied]=useState(false);
  async function copy(){
    try{await navigator.clipboard.writeText(url);setCopied(true);}
    catch{input.current?.focus();input.current?.select();}
  }
  return <div className="ms-copy">
    <label htmlFor="ms-copy-link">{label}</label>
    <input id="ms-copy-link" className="paper-control" ref={input} value={url} readOnly onFocus={e=>e.target.select()}/>
    <button className="paper-primary" type="button" onClick={copy}>{copied?<Check size={17}/>:<Clipboard size={17}/>} {copied?'Скопировано':'Копировать ссылку'}</button>
    <small>Если браузер не разрешит копирование, выделите и скопируйте ссылку вручную.</small>
  </div>;
}

function AssignmentList({rows,teacher,onOpenAssignment}){
  if(!rows.length)return <p className="ms-muted">Пока нет назначений.</p>;
  return <ul className="ms-assignment-list">{rows.map(a=><li key={a.id}>
    <div><small>{a.level||'Урок'}</small><strong>{a.title}</strong><span data-status={a.status}>{assignmentStatus(a)}</span>
      {teacher&&a.status==='submitted'&&Number(a.total_questions)>0&&<small>Баллы: {a.score} / {a.total_questions}</small>}</div>
    {!teacher&&a.status==='assigned'&&<button type="button" className="paper-primary" onClick={()=>onOpenAssignment(a.id)}>Открыть <ArrowRight size={17}/></button>}
  </li>)}</ul>;
}

const tgPath='/api/teacher/telegram';
function TelegramPairingPanel({studentId}){
  const [state,setState]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState(''),[link,setLink]=useState(''),[code,setCode]=useState(''),[disconnect,setDisconnect]=useState(false);
  const mounted=useRef(false),flight=useRef(false),loadVersion=useRef(0);
  const load=async()=>{const v=++loadVersion.current;try{const data=await apiFetch(tgPath+'/status?studentId='+encodeURIComponent(studentId));if(mounted.current&&v===loadVersion.current){setState(data);if(data?.state!=='issued')setLink('');}}catch(e){if(mounted.current&&v===loadVersion.current)setError(e.message);}};
  useEffect(()=>{mounted.current=true;load();return()=>{mounted.current=false;};},[studentId]);
  useEffect(()=>{if(!['issued','claimed'].includes(state?.state))return;let attempts=0;const timer=setInterval(()=>{if(++attempts>15){clearInterval(timer);return;}if(!flight.current)load();},8000);return()=>clearInterval(timer);},[studentId,state?.state]);
  async function act(action,body){
    if(flight.current)return;flight.current=true;++loadVersion.current;setBusy(true);setError('');setNote('');
    try{
      const data=await apiFetch(tgPath+'/'+action,{method:'POST',body:JSON.stringify(body)});
      if(!data?.success)throw Error('Изменение не подтверждено.');
      if(mounted.current){
        if(action==='pair'){setLink(data.url);setCode('');setNote('Личная одноразовая ссылка действует 15 минут. Отправьте её только этому ученику; не пересылайте.');}
        if(action==='approve'){setCode('');setLink('');setNote(data.message||'Telegram связан.');}
        if(action==='reject'){setCode('');setLink('');setNote('Приглашение отменено. Можно выдать новое.');}
        if(action==='unlink'){setLink('');setDisconnect(false);setNote('Telegram отключён. История обучения сохранена.');}
        await load();
      }
    }catch(e){if(mounted.current)setError(e.message);}
    finally{flight.current=false;if(mounted.current)setBusy(false);}
  }
  if(!state)return <div role="status">{error?<><p role="alert" className="paper-error">{error}</p><button className="paper-primary" type="button" onClick={load}>Повторить</button></>:'Проверяем привязку…'}</div>;
  const linked=state.state==='linked',revoked=state.state==='revoked',legacy=state.state==='consented'&&state.approvalMode==='code';
  return <div className="ms-telegram-panel">
    <p>Telegram — дополнительный кабинет для совершеннолетних учеников с подходящим аккаунтом. Сайт работает и без Telegram. Учитель не получает пароль или телефон ученика.</p>
    <p className="ms-muted">Статус: <strong>{linked?'Связан':revoked?'Привязка отключена новой сессией или архивом':state.state==='archived'?'В архиве':state.state==='consented'?'Прежнее приглашение: ожидает код':state.state==='claimed'?'Ожидает подключения ученика':state.state==='issued'?'Приглашение выдано':'Не связан'}</strong></p>
    {state.displayName&&<p>Профиль Telegram: <strong><bdi>{state.displayName}</bdi></strong></p>}
    {note&&<p role="status">{note}</p>}
    {error&&<p role="alert" className="paper-error">{error}</p>}
    {link&&<CopyLink url={link} label="Одноразовая ссылка Telegram"/>}
    {(linked||revoked)?disconnect?<div className="ms-send-form"><p>Отвязать Telegram? Веб-кабинет, задания и словарные коллекции останутся.</p><button className="paper-primary" type="button" disabled={busy} onClick={()=>act('unlink',{studentId})}>Подтвердить отключение</button><button type="button" className="paper-control" onClick={()=>setDisconnect(false)}>Отмена</button></div>:
      <button className="paper-primary" type="button" disabled={busy} onClick={()=>setDisconnect(true)}>Отключить Telegram</button>:
      state.state!=='archived'&&<div className="ms-send-form">
        {legacy&&!state.locked&&<form className="ms-send-form" onSubmit={e=>{e.preventDefault();act('approve',{pairId:state.pairId,code});}}>
          <label htmlFor="ms-tg-code">Код от ученика (старое приглашение)</label>
          <p>Для нового приглашения код не нужен. Вы можете выдать новую ссылку или завершить прежнюю привязку шестизначным кодом.</p>
          <input id="ms-tg-code" className="paper-control" value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,'').slice(0,6))} inputMode="numeric" autoComplete="off" maxLength={6} placeholder="000000"/>
          <button type="submit" className="paper-primary" disabled={busy||code.length!==6}>Подтвердить привязку</button>
        </form>}
        {state.locked&&<p className="paper-error">Лимит попыток старого приглашения исчерпан. Выдайте новое.</p>}
        <p>Личная одноразовая ссылка. Не пересылайте: тот, кто её получит и нажмёт «Подключить», получит доступ к этому кабинету. Учитель может отменить приглашение или отключить Telegram.</p>
        <button type="button" className="paper-primary" disabled={busy} onClick={()=>act('pair',{studentId})}><Link2 size={16}/> {state.state==='unlinked'?'Создать ссылку Telegram':'Выдать новое приглашение'}</button>
        {state.state!=='unlinked'&&<><small>Новая ссылка отменяет прежнее неподтверждённое приглашение.</small>{state.pairId&&<button type="button" className="paper-control" disabled={busy} onClick={()=>act('reject',{studentId,pairId:state.pairId})}>Отменить приглашение</button>}</>}
      </div>}
    <button className="paper-control" type="button" disabled={busy} onClick={load}>Обновить статус</button>
  </div>;
}

export function TelegramStudentLink({studentId,telegramOrigin=false}){
  const {confirm,toast}=useFeedback();
  const [state,setState]=useState(null),[busy,setBusy]=useState(false);
  useEffect(()=>{let active=true;setState(null);apiFetch('/api/student/telegram/status').then(v=>{if(active)setState(v);}).catch(()=>{});return()=>{active=false;};},[studentId]);
  const unlink=async()=>{
    if(!await confirm({title:'Отключить Telegram?',message:'Личные задания и словарные коллекции останутся на сайте.'+(telegramOrigin?' Для повторного входа попросите преподавателя выдать новое приглашение.':''),confirmText:'Отключить'}))return;
    setBusy(true);try{const r=await apiFetch('/api/student/telegram/unlink',{method:'POST',body:'{}'});if(r.success){setState({linked:false,displayName:''});toast.success('Telegram отключён.');if(telegramOrigin)window.location.reload();}}catch(e){toast.error(e.message);}finally{setBusy(false);}
  };
  if(!state)return null;
  return <section className="ms-student-assignments"><p className="sd-kicker">Дополнительный кабинет</p><h2>Telegram</h2>{state.linked?<div className="ms-send-form"><p>Аккаунт связан. Задания и слова остаются в вашем кабинете.</p><button className="paper-primary" type="button" disabled={busy} onClick={unlink}>Отключить Telegram</button></div>:<p className="ms-muted">Если хотите пользоваться ботом, преподаватель выдаст личное приглашение. Это необязательно.</p>}</section>;
}

export function ManagedStudentCards({user}){
  const {toast,confirm,prompt}=useFeedback();
  const [rows,setRows]=useState([]),[status,setStatus]=useState('loading'),[revision,setRevision]=useState(0);
  const [name,setName]=useState(''),[busy,setBusy]=useState(false),[showArchive,setShowArchive]=useState(false);
  const [modal,setModal]=useState(null);
  const flight=useRef(false),mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{
    let live=true;setStatus('loading');
    apiFetch(rosterPath).then(data=>{
      if(!Array.isArray(data))throw Error('Не удалось получить список.');
      if(live){setRows(data);setStatus('ready');}
    }).catch(()=>{if(live)setStatus('error');});
    return()=>{live=false;};
  },[revision]);
  function reload(){setRevision(v=>v+1);}
  async function configureBot(){
    if(!await confirm({title:'Подключить Telegram-бота?',message:'Будет настроен webhook только подготовленного Worker. Данные учеников не отправляются.',confirmText:'Настроить'}))return;
    mutate('/api/owner/telegram/configure',{confirm:true},()=>toast.success('Webhook Telegram настроен.'));
  }

  async function mutate(path,body,onSuccess){
    if(flight.current)return;flight.current=true;setBusy(true);
    try{const data=await apiFetch(path,{method:'POST',body:JSON.stringify(body)});
      if(data?.success!==true)throw Error('Сервер не подтвердил изменение.');
      if(mounted.current){onSuccess?.(data);reload();}
    }catch(e){if(mounted.current)toast.error(e.message||'Не удалось сохранить изменение.');}
    finally{flight.current=false;if(mounted.current)setBusy(false);}
  }
  function create(e){e.preventDefault();if(!name.trim())return;mutate(rosterPath,{name},()=>{setName('');toast.success('Карточка создана.');});}
  async function rename(row){
    const value=await prompt({title:'Имя ученика',message:'История и идентификатор ученика не изменятся.',defaultValue:row.name,confirmText:'Сохранить'});
    if(value?.trim())mutate(rosterPath+'/'+row.id+'/rename',{name:value},()=>toast.success('Имя сохранено.'));
  }
  async function archive(row){
    if(row.archived_at){mutate(rosterPath+'/'+row.id+'/restore',{},()=>toast.success('Карточка восстановлена. Выдайте новое приглашение.'));return;}
    if(await confirm({title:'В архив?',message:'Вход ученика будет отключён. Словарь, задания и история останутся в базе.',confirmText:'Архивировать'}))
      mutate(rosterPath+'/'+row.id+'/archive',{},()=>toast.success('Карточка в архиве.'));
  }
  async function issue(row){
    if((row.activated_at||row.invite_pending)&&!await confirm({title:'Выдать новое приглашение?',message:'Старая ссылка, прежние сессии и привязка Telegram ученика перестанут действовать. История сохранится.',confirmText:'Выдать'}))return;
    mutate(rosterPath+'/'+row.id+'/invite',{},data=>{
      if(typeof data.token!=='string')throw Error('Приглашение не подтверждено.');
      setModal({kind:'invite',name:row.name,url:studentInviteUrl(window.location.origin,data.token)});
    });
  }
  async function details(row){
    if(flight.current)return;flight.current=true;setBusy(true);
    try{const list=await apiFetch(rosterPath+'/'+row.id+'/assignments');
      if(!Array.isArray(list))throw Error('Не удалось загрузить задания.');
      if(mounted.current)setModal({kind:'details',name:row.name,rows:list});
    }catch(e){if(mounted.current)toast.error(e.message);}
    finally{flight.current=false;if(mounted.current)setBusy(false);}
  }
  const visible=rows.filter(s=>showArchive?Boolean(s.archived_at):!s.archived_at);
  return <section className="ms-roster" aria-labelledby="ms-roster-title">
    <div className="ms-heading"><div><p className="library-kicker">Личные кабинеты</p><h2 id="ms-roster-title">Мои ученики</h2><p>Создайте карточку и отправьте персональное приглашение. Email и пароль не нужны.</p></div>
      <span className="ms-stamp"><UserRound size={23}/>{rows.filter(s=>!s.archived_at).length}</span></div>
    {user?.telegramEnabled&&user?.isMaster&&user.id==='master_owner'&&<button type="button" className="paper-control" disabled={busy} onClick={configureBot}><Send size={16}/> Настроить Telegram (владелец)</button>}

    <form className="ms-create" onSubmit={create}>
      <label htmlFor="ms-new-name">Имя ученика</label><input id="ms-new-name" className="paper-control" placeholder="Например, Анна" maxLength={120} value={name} onChange={e=>setName(e.target.value)}/>
      <button type="submit" className="paper-primary" disabled={busy||!name.trim()}><Plus size={19}/> Добавить ученика</button>
    </form>
    <div className="ms-tabs" role="group" aria-label="Карточки">
      <button type="button" aria-pressed={!showArchive} onClick={()=>setShowArchive(false)}>Активные ({rows.filter(r=>!r.archived_at).length})</button>
      <button type="button" aria-pressed={showArchive} onClick={()=>setShowArchive(true)}>Архив ({rows.filter(r=>r.archived_at).length})</button>
    </div>
    {status==='loading'?<p className="paper-message" role="status">Загружаем карточки…</p>:
     status==='error'?<div className="paper-message paper-error" role="alert">Не удалось загрузить карточки. <button type="button" className="paper-primary" onClick={reload}>Повторить</button></div>:
     !visible.length?<p className="ms-muted">{showArchive?'В архиве пока никого нет.':'Добавьте первого ученика. Старые работы остаются в журнале ниже.'}</p>:
     <div className="ms-grid">{visible.map((row,index)=><article className="ms-card" data-tone={index%4} key={row.id}>
       <div className="ms-card-head"><span className="ms-avatar" aria-hidden="true">{Array.from(row.name)[0]?.toUpperCase()}</span><div><h3>{row.name}</h3><span>Карточка {row.id.slice(-5)} · {row.archived_at?'В архиве':row.invite_pending?'Приглашение выдано':row.activated_at?'Вход активирован':'Ожидает приглашения'}</span></div></div>
       <div className="ms-counts"><span><strong>{row.assignments}</strong> назначено</span><span><strong>{row.submitted}</strong> сдано</span></div>
       <div className="ms-actions">
         {!row.archived_at&&<button type="button" className="paper-primary" disabled={busy} onClick={()=>issue(row)}><KeyRound size={17}/> {row.activated_at||row.invite_pending?'Новое приглашение':'Пригласить'}</button>}
         <button type="button" disabled={busy} onClick={()=>details(row)}><BookOpen size={17}/> Задания</button>
         {user?.telegramEnabled&&<button type="button" disabled={busy} onClick={()=>setModal({kind:'telegram',name:row.name,studentId:row.id})}><Send size={16}/> Telegram</button>}
         <button type="button" disabled={busy} onClick={()=>rename(row)}>Переименовать</button>
         <button type="button" disabled={busy} onClick={()=>archive(row)}><Archive size={16}/> {row.archived_at?'Восстановить':'В архив'}</button>
       </div>
     </article>)}</div>}
    {modal?.kind==='invite'&&<Dialog title={'Приглашение · '+modal.name} onClose={()=>setModal(null)}>
      <p>Ссылка действует 24 часа и только один раз. Отправьте её лично этому ученику. Если он сменит устройство или выйдет из аккаунта, выдайте новую ссылку.</p>
      <CopyLink url={modal.url} label="Одноразовая ссылка"/>
    </Dialog>}
    {modal?.kind==='telegram'&&<Dialog title={'Telegram · '+modal.name} onClose={()=>setModal(null)}><TelegramPairingPanel studentId={modal.studentId}/></Dialog>}
    {modal?.kind==='details'&&<Dialog title={'Задания · '+modal.name} onClose={()=>setModal(null)}><AssignmentList rows={modal.rows} teacher/></Dialog>}
  </section>;
}

export function SendLessonDialog({lesson,onClose,telegramEnabled=false}){
  const [rows,setRows]=useState([]),[status,setStatus]=useState('loading'),[id,setId]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[link,setLink]=useState('');
  const [revision,setRevision]=useState(0),[isVocab,setIsVocab]=useState(false),[kind,setKind]=useState('homework'),[assigned,setAssigned]=useState(null),[delivered,setDelivered]=useState(false);
  const flight=useRef(false),live=useRef(false);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  useEffect(()=>{
    let current=true;setStatus('loading');setError('');
    apiFetch(rosterPath).then(data=>{
      if(!Array.isArray(data))throw Error('Не удалось загрузить учеников.');
      if(current){setRows(data.filter(s=>!s.archived_at));setStatus('ready');}
    }).catch(e=>{if(current){setError(e.message);setStatus('error');}});
    return()=>{current=false;};
  },[revision]);
  useEffect(()=>{
    if(!telegramEnabled)return;
    let current=true;
    apiFetch('/api/lessons/'+encodeURIComponent(lesson.id)).then(full=>{if(current)setIsVocab(Boolean(readVocabPracticeLesson(full)));}).catch(()=>{});
    return()=>{current=false;};
  },[lesson.id,telegramEnabled]);
  async function send(e){
    e.preventDefault();if(!id||flight.current)return;flight.current=true;setBusy(true);setError('');
    try{
      const data=await apiFetch(kind==='vocab'?tgPath+'/collections':'/api/teacher/assignments',{method:'POST',body:JSON.stringify({studentId:id,lessonId:lesson.id})});
      const assignmentId=kind==='vocab'?data?.collection?.id:data?.id;
      if(!data?.success||!assignmentId)throw Error('Назначение не подтверждено.');
      if(live.current){setAssigned({id:assignmentId,kind});if(kind==='homework')setLink(studentAssignmentUrl(window.location.origin,assignmentId));}
    }catch(e){if(live.current)setError(e.message);}
    finally{flight.current=false;if(live.current)setBusy(false);}
  }
  async function sendTelegram(){
    if(!assigned||flight.current)return;flight.current=true;setBusy(true);setError('');
    try{
      const result=await apiFetch(tgPath+(assigned.kind==='vocab'?'/send-collection':'/send'),{method:'POST',body:JSON.stringify(assigned.kind==='vocab'?{collectionId:assigned.id}:{assignmentId:assigned.id})});
      if(result?.success!==true)throw Error('Telegram не подтвердил обновление.');
      if(live.current)setDelivered(true);
    }catch(e){if(live.current)setError(e.message);}
    finally{flight.current=false;if(live.current)setBusy(false);}
  }
  return <Dialog title="Отправить урок" onClose={onClose}>
    <p className="ms-dialog-lesson"><BookOpen size={19}/> {lesson.title}</p>
    {assigned?<><p>{assigned.kind==='vocab'?'Персональная коллекция слов назначена. Прогресс хранится в личном кабинете.':'Урок появился в личном кабинете выбранного ученика. Ссылка не заменяет вход.'}</p>{link&&<CopyLink url={link} label="Ссылка на назначенный урок"/>}
      {telegramEnabled&&<button className="paper-primary" type="button" disabled={busy} onClick={sendTelegram}><Send size={17}/>{busy?'Обновляем Telegram…':delivered?'Обновить панель Telegram':'Отправить в Telegram'}</button>}
      {delivered&&<p role="status">Telegram подтвердил обновление панели ученика.</p>}
      {error&&<p role="alert" className="paper-error">{error}</p>}
    </>:
    status==='loading'?<p role="status">Загружаем учеников…</p>:
    status==='error'?<><p role="alert" className="paper-error">{error}</p><button className="paper-primary" type="button" onClick={()=>setRevision(n=>n+1)}>Повторить</button></>:
    !rows.length?<p>Сначала добавьте ученика в разделе «Мои ученики».</p>:
    <form className="ms-send-form" onSubmit={send}><label htmlFor="ms-choose">Кому назначить урок?</label>
      <select id="ms-choose" className="paper-control" value={id} onChange={e=>setId(e.target.value)} required disabled={busy}>
        <option value="">Выберите ученика</option>{rows.map(s=><option key={s.id} value={s.id}>{s.name} · карточка {s.id.slice(-5)}</option>)}
      </select>
      {isVocab&&<label>Вид назначения<select className="paper-control" value={kind} onChange={e=>setKind(e.target.value)} disabled={busy}><option value="homework">Домашнее задание на сайте</option><option value="vocab">Личная коллекция Word Lab</option></select></label>}
      <p>Назначение будет видно только в его личном кабинете.</p>
      {error&&<p role="alert" className="paper-error">{error}</p>}
      <button className="paper-primary" type="submit" disabled={!id||busy}>{busy?'Назначаем…':kind==='vocab'?'Назначить коллекцию':'Назначить и получить ссылку'} <ArrowRight size={17}/></button>
    </form>}
  </Dialog>;
}

export function StudentAssignments({studentId,onOpenAssignment}){
  const [state,setState]=useState({owner:null,status:'loading',rows:[]}),[revision,setRevision]=useState(0);
  useEffect(()=>{
    let current=true;setState({owner:studentId,status:'loading',rows:[]});
    apiFetch('/api/student/assignments').then(rows=>{
      if(!Array.isArray(rows))throw Error('Некорректный список');
      if(current)setState({owner:studentId,status:'ready',rows});
    }).catch(()=>{if(current)setState({owner:studentId,status:'error',rows:[]});});
    return()=>{current=false;};
  },[studentId,revision]);
  const visible=state.owner===studentId;
  return <section className="ms-student-assignments" aria-labelledby="ms-assignment-title">
    <p className="sd-kicker">От преподавателя</p><h2 id="ms-assignment-title">Мои задания</h2>
    {!visible||state.status==='loading'?<p role="status">Загружаем задания…</p>:
    state.status==='error'?<div role="alert"><p>Не удалось загрузить задания.</p><button type="button" className="paper-primary" onClick={()=>setRevision(n=>n+1)}>Повторить</button></div>:
    <AssignmentList rows={state.rows} onOpenAssignment={onOpenAssignment}/>}
  </section>;
}
