import React,{useEffect,useRef,useState} from 'react';
import {CalendarDays,Clock3,Check,Plus,RefreshCw} from 'lucide-react';
import {apiFetch} from '../utils/api.js';
import {useFeedback} from './ui/FeedbackProvider.jsx';
import {localBookingEpoch} from '../utils/bookingTime.js';
import './lesson-booking.css';

const zone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'местное время';
export function bookingDate(stamp){
  const d=new Date(Number(stamp)*1000);if(!Number.isFinite(d.getTime()))return '—';
  return d.toLocaleString('ru-RU',{weekday:'short',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',timeZoneName:'short'});
}
function windowLabel(s){return bookingDate(s.startsAt)+' · до '+new Date(s.endsAt*1000).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',timeZoneName:'short'});}
const statusLabel={pending:'Ожидает решения',confirmed:'Урок подтверждён',declined:'Не согласовано',withdrawn:'Запрос отозван',cancelled:'Урок отменён'};
function useBooking(path){
  const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
  const live=useRef(false),flight=useRef(false),version=useRef(0);
  async function load(){
    const v=++version.current;
    try{const value=await apiFetch(path);if(!value?.success)throw Error('Не удалось получить расписание.');if(live.current&&v===version.current){setData(value);setError('');}}
    catch(e){if(live.current&&v===version.current)setError(e.message||'Не удалось получить расписание.');}
    finally{if(live.current&&v===version.current)setLoading(false);}
  }
  useEffect(()=>{live.current=true;load();const refresh=()=>{if(!document.hidden&&!flight.current)load();};const timer=setInterval(refresh,30000);document.addEventListener('visibilitychange',refresh);window.addEventListener('focus',refresh);return()=>{live.current=false;version.current++;clearInterval(timer);document.removeEventListener('visibilitychange',refresh);window.removeEventListener('focus',refresh);};},[path]);
  async function act(action,body){if(flight.current)return null;flight.current=true;version.current++;setBusy(true);setError('');try{
    const answer=await apiFetch(path+'/'+action,{method:'POST',body:JSON.stringify(body)});if(!answer?.success)throw Error('Изменение не подтверждено.');if(live.current)await load();return answer;
  }catch(e){if(live.current)setError(e.message||'Не удалось выполнить действие.');return null;}finally{flight.current=false;if(live.current)setBusy(false);}}
  return {data,error,busy,loading,load,act};
}
function Header({title,subtitle,load,busy}){return <header className="lb-head"><div><p className="sd-kicker"><CalendarDays size={15} aria-hidden="true"/> Расписание · {zone()}</p><h2>{title}</h2><p>{subtitle}</p></div><button className="lb-small" type="button" aria-label="Обновить расписание" onClick={load} disabled={busy}><RefreshCw size={17} aria-hidden="true"/></button></header>;}
function ErrorNote({error,load,busy}){return error?<p className="lb-error" role="alert">{error} <button type="button" className="lb-small" disabled={busy} onClick={load}>Обновить</button></p>:null;}
export function StudentLessonBooking(){
  const booking=useBooking('/api/student/booking'),{data,error,busy,loading,load,act}=booking;
  const {confirm,toast}=useFeedback(),[selected,setSelected]=useState([]),client=useRef(null);
  const slots=data?.slots||[],requests=data?.requests||[],pending=requests.find(r=>r.status==='pending'),available=new Set(slots.map(s=>s.id)),choices=selected.filter(id=>available.has(id));
  useEffect(()=>{setSelected(s=>s.filter(id=>available.has(id)));},[data]);
  function toggle(id){setSelected(s=>s.includes(id)?s.filter(x=>x!==id):s.length<8?[...s,id]:s);}
  async function send(){if(!choices.length||pending)return;const signature=JSON.stringify([...choices].sort());if(client.current?.signature!==signature)client.current={signature,key:'bkr_'+crypto.randomUUID()};const res=await act('request',{clientKey:client.current.key,slotIds:choices});if(res){client.current=null;setSelected([]);toast.success('Запрос отправлен преподавателю.');}}
  async function withdraw(){if(!pending||!await confirm({title:'Отозвать запрос?',message:'Вы сможете отправить другой набор удобных дат.',confirmText:'Отозвать'}))return;if(await act('withdraw',{requestId:pending.id}))toast.success('Запрос отозван.');}
  return <section className="lb-paper" aria-label="Запланировать урок">
    <Header title="Запланировать урок" subtitle="Выбирай удобное время, преподаватель подтвердит один вариант." load={load} busy={busy||loading}/>
    <ErrorNote error={error} load={load} busy={busy}/>
    {loading&&!data?<p role="status">Загрузка расписания…</p>:data?<>
      {data.nextLesson&&<div className="lb-next"><span><Check size={18} aria-hidden="true"/> Следующий урок</span><strong>{windowLabel(data.nextLesson)}</strong></div>}
      {pending?<div className="lb-request"><h3>Запрос ожидает решения</h3><p>Учитель выбирает один из отмеченных вариантов. До подтверждения урок не забронирован.</p>{!pending.choices.some(s=>s.available)&&<p className="lb-error">Все выбранные окна уже недоступны. Отзови запрос и выбери другие варианты.</p>}<ul>{pending.choices.map(s=><li key={s.id}>{windowLabel(s)} {!s.available&&<span className="lb-muted">· недоступно</span>}</li>)}</ul><button type="button" className="lb-small" disabled={busy} onClick={withdraw}>Отозвать запрос</button></div>:<>
        <p className="lb-muted">Можно отметить до 8 вариантов.</p>
        {slots.length>0?<fieldset className="lb-slot-grid"><legend className="sr-only">Доступные окна</legend>{slots.map(s=><label key={s.id} className="lb-slot" data-checked={choices.includes(s.id)}><input type="checkbox" checked={choices.includes(s.id)} onChange={()=>toggle(s.id)} disabled={busy||!choices.includes(s.id)&&choices.length>=8}/><span>{windowLabel(s)}</span></label>)}</fieldset>:<p className="lb-empty">Пока свободных окон нет. Посмотри позже.</p>}
        {!!slots.length&&<button type="button" className="paper-primary lb-submit" disabled={busy||!choices.length} onClick={send}>Отправить запрос {choices.length>0?'('+choices.length+')':''}</button>}
      </>}
      {!pending&&requests[0]&&requests[0].status!=='confirmed'&&<p className="lb-muted" role="status">Последний запрос: {statusLabel[requests[0].status]}</p>}
    </>:null}
  </section>;
}
export function TeacherLessonBooking(){
  const {data,error,busy,loading,load,act}=useBooking('/api/teacher/booking');
  const {confirm,toast}=useFeedback(),[start,setStart]=useState(''),[duration,setDuration]=useState(60),[choice,setChoice]=useState({});
  const epoch=localBookingEpoch(start),valid=epoch!==null&&epoch>Date.now()/1000&&[30,45,60,90,120].includes(duration);
  async function publish(e){e.preventDefault();if(!valid)return;const res=await act('publish',{startsAt:epoch,endsAt:epoch+duration*60});if(res){setStart('');toast.success(res.reused?'Это окно уже опубликовано.':'Окно опубликовано.');}}
  async function decide(action,r,slotId){const info=action==='confirm'?r.choices.find(s=>s.id===slotId):null;if(action==='confirm'&&(!info?.available||r.archived))return;const title=action==='confirm'?'Подтвердить урок?':action==='decline'?'Отклонить запрос?':action==='cancel'?'Отменить урок?':'Закрыть свободное окно?';const message=action==='confirm'?r.studentName+' · '+windowLabel(info):action==='cancel'?'Подтверждённое занятие будет отменено, окно снова станет доступно.':action==='close'?'Ученики больше не смогут выбрать это окно.':'Ученик сможет отправить новый запрос.';if(!await confirm({title,message,confirmText:action==='confirm'?'Подтвердить':action==='decline'?'Отклонить':action==='cancel'?'Отменить урок':'Закрыть окно'}))return;
    const res=await act(action,action==='close'?{slotId:r.id}:{requestId:r.id,...(slotId?{slotId}:{})});if(res){toast.success(action==='confirm'?'Урок подтверждён.':'Расписание обновлено.');setChoice(c=>{const n={...c};delete n[r.id];return n;});}}
  return <section className="lb-paper lb-teacher" aria-label="Расписание преподавателя">
    <Header title="Запланировать урок" subtitle="Публикуйте окна и подтверждайте один вариант из запроса ученика." load={load} busy={busy||loading}/>
    <ErrorNote error={error} load={load} busy={busy}/>
    <form className="lb-publish" onSubmit={publish}><label>Дата и время начала <input className="paper-control" type="datetime-local" value={start} onChange={e=>setStart(e.target.value)} required/></label><label>Длительность <select className="paper-control" value={duration} onChange={e=>setDuration(Number(e.target.value))}>{[30,45,60,90,120].map(v=><option key={v} value={v}>{v} мин</option>)}</select></label><button type="submit" className="paper-primary" disabled={busy||!valid}><Plus size={18} aria-hidden="true"/> Опубликовать окно</button>{epoch!==null&&<p className="lb-muted">Будет опубликовано: {windowLabel({startsAt:epoch,endsAt:epoch+duration*60})} ({zone()})</p>}{start&&epoch===null&&<p className="lb-error">Время отсутствует или неоднозначно из-за перевода часов. Выберите другое время.</p>}</form>
    {loading&&!data?<p role="status">Загрузка расписания…</p>:data?<>
      <h3 className="lb-subtitle"><Clock3 size={18} aria-hidden="true"/> Запросы <span>{data.requests.length}</span></h3>
      {data.requests.length===0?<p className="lb-muted">Новых запросов пока нет.</p>:data.requests.map(r=><article key={r.id} className="lb-request"><h4>{r.studentName}{r.archived?' · в архиве':''}</h4><p>Выберите ровно один удобный ученику вариант.</p><fieldset><legend className="sr-only">Предложенные варианты</legend>{r.choices.map(s=><label key={s.id} className="lb-slot" data-checked={choice[r.id]===s.id}><input type="radio" name={'booking-'+r.id} checked={choice[r.id]===s.id} disabled={busy||!s.available||r.archived} onChange={()=>setChoice(c=>({...c,[r.id]:s.id}))}/><span>{windowLabel(s)}{!s.available?' · недоступно':''}</span></label>)}</fieldset><div className="lb-actions"><button className="paper-primary" type="button" disabled={busy||r.archived||!r.choices.some(s=>s.id===choice[r.id]&&s.available)} onClick={()=>decide('confirm',r,choice[r.id])}>Подтвердить</button><button type="button" className="lb-small" disabled={busy} onClick={()=>decide('decline',r)}>Отклонить</button></div></article>)}
      <h3 className="lb-subtitle"><Check size={18} aria-hidden="true"/> Подтверждённые уроки</h3>{data.confirmed.length?data.confirmed.map(r=><article className="lb-row" key={r.id}><div><strong>{r.studentName}{r.archived?' · в архиве':''}</strong><p>{windowLabel(r)}</p></div><button className="lb-small" type="button" disabled={busy||r.startsAt<=Date.now()/1000} onClick={()=>decide('cancel',r)}>Отменить урок</button></article>):<p className="lb-muted">Запланированных уроков пока нет.</p>}
      <h3 className="lb-subtitle">Опубликованные окна</h3>{data.slots.length?data.slots.map(s=><article className="lb-row" key={s.id}><div><strong>{windowLabel(s)}</strong><p>{s.available?'Свободно':'Занято / началось'}</p></div>{s.available&&<button className="lb-small" type="button" disabled={busy} onClick={()=>decide('close',s)}>Закрыть окно</button>}</article>):<p className="lb-muted">Добавьте первое свободное окно.</p>}
    </>:null}
  </section>;
}
