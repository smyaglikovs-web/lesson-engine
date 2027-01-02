import React,{useEffect,useId,useMemo,useRef,useState} from 'react';
import {CalendarDays,Clock3,Check,RefreshCw,ChevronLeft,ChevronRight,ChevronDown,ChevronUp} from 'lucide-react';
import {apiFetch} from '../utils/api.js';
import {useFeedback} from './ui/FeedbackProvider.jsx';
import {bookingZone,civilDay,weekMonday,weekBookingCells,HOURS,validBookingSlot,MAX_BOOKING_DAYS} from '../../bookingGridTime.js';
import './lesson-booking.css';

const zone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'местное время';
export function bookingDate(stamp,timeZone){
  const d=new Date(Number(stamp)*1000);if(!Number.isFinite(d.getTime()))return '—';
  return d.toLocaleString('ru-RU',{weekday:'short',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',timeZoneName:'short',...(timeZone?{timeZone}:{})});
}
function windowLabel(s,timeZone){return bookingDate(s.startsAt,timeZone)+' · до '+new Date(s.endsAt*1000).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',timeZoneName:'short',...(timeZone?{timeZone}:{})});}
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
function Header({title,subtitle,load,busy,timeZone}){return <header className="lb-head"><div><p className="sd-kicker"><CalendarDays size={15} aria-hidden="true"/> Расписание{timeZone?' · '+timeZone:''}</p><h2>{title}</h2><p>{subtitle}</p></div><button className="lb-small" type="button" aria-label="Обновить расписание" onClick={load} disabled={busy}><RefreshCw size={17} aria-hidden="true"/></button></header>;}
function ErrorNote({error,load,busy}){return error?<p className="lb-error" role="alert">{error} <button type="button" className="lb-small" disabled={busy} onClick={load}>Обновить</button></p>:null;}
const dayNames=['Пн','Вт','Ср','Чт','Пт','Сб'];
const hourLabel=h=>String(h).padStart(2,'0')+':00';
const dateLabel=date=>date.split('-').slice(1).reverse().join('.');
function weekLabel(date){
 const fmt=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',timeZone:'UTC'});
 return fmt.format(new Date(date+'T12:00:00Z'))+' — '+fmt.format(new Date(civilDay(date,5)+'T12:00:00Z'))+' '+civilDay(date,5).slice(0,4);
}
function useWeek(timeZone){
 const now=Math.floor(Date.now()/1000),today=timeZone?weekMonday(now,timeZone):null,last=timeZone?weekMonday(now+MAX_BOOKING_DAYS*86400,timeZone):null;
 const [chosen,setChosen]=useState(null);
 useEffect(()=>{setChosen(null);},[timeZone]);
 const week=chosen&&today&&chosen>=today&&chosen<=last?chosen:today;
 return {week,previous:!!week&&week>today,next:!!week&&week<last,move:delta=>setChosen(civilDay(week,delta*7)),today:()=>setChosen(today),current:week===today};
}
function WeekGrid({timeZone,weekState,slots,busy,teacher=false,draft={},choices=[],toggle}){
 const {week,previous,next,move,today,current}=weekState;
 const cells=useMemo(()=>week&&timeZone?weekBookingCells(week,timeZone):[],[week,timeZone]);
 const byStart=useMemo(()=>new Map(slots.map(s=>[s.startsAt,s])),[slots]),now=Date.now()/1000;
 if(!week||!timeZone)return null;
 const renderCell=c=>{
  const slot=c.slot,exact=slot?byStart.get(slot.startsAt):null,match=exact?.endsAt===slot?.endsAt?exact:null;
  const overlap=teacher&&slot&&!match&&slots.some(s=>s.startsAt<slot.endsAt&&s.endsAt>slot.startsAt);
  const edit=draft[c.key],past=!slot||slot.startsAt<=now||slot.endsAt>now+MAX_BOOKING_DAYS*86400;
  const marked=!teacher&&match&&choices.includes(match.id);
  let status=past?'past':teacher?(match?.available===false?'busy':overlap?'legacy':edit?(edit.open?'change-on':'change-off'):match?'open':'off'):marked?'picked':match?'open':'off';
  const unavailable=teacher?past||!!overlap||match?.available===false:!match||past||(!marked&&choices.length>=8);
  const label=({past:'Недоступно',busy:'Занято',legacy:'Другой интервал','change-on':'Будет открыто','change-off':'Будет закрыто',open:'Свободно',off:'Закрыто',picked:'Выбрано'})[status];
  const mark=({past:'·',busy:'×',legacy:'~','change-on':'+','change-off':'−',open:teacher?'✓':'+',off:teacher?'+':'·',picked:'✓'})[status];
  return <button type="button" className={'lb-cell lb-cell-'+status} key={c.key} disabled={busy||unavailable} aria-label={dateLabel(c.date)+' '+hourLabel(c.hour)+' — '+String(c.hour).padStart(2,'0')+':50. '+label} aria-pressed={teacher?status==='open'||status==='change-on':!!marked} title={label} onClick={()=>toggle(teacher?{...c,match}:match.id)}>{mark}</button>;
 };
 return <div className="lb-week">
  <div className="lb-week-nav"><button className="lb-small" type="button" disabled={busy||!previous} aria-label="Предыдущая неделя" onClick={()=>move(-1)}><ChevronLeft size={18}/></button><div className="lb-week-title"><strong>{weekLabel(week)}</strong>{!current&&<button type="button" className="lb-week-today" onClick={today} disabled={busy}>Эта неделя</button>}</div><button className="lb-small" type="button" disabled={busy||!next} aria-label="Следующая неделя" onClick={()=>move(1)}><ChevronRight size={18}/></button></div>
  <div className="lb-week-scroll" tabIndex={0} role="region" aria-label="Сетка недели, можно прокрутить"><div className={'lb-week-grid'+(teacher?' lb-week-teacher':' lb-week-student')}>
   <div className="lb-time lb-sticky-head">Время</div>{dayNames.map((day,i)=><div className="lb-day lb-sticky-head" key={day}>{day}<small>{dateLabel(civilDay(week,i))}</small></div>)}
   {HOURS.map((hour,i)=><React.Fragment key={hour}><div className="lb-time">{hourLabel(hour)}</div>{cells.slice(i*6,i*6+6).map(renderCell)}</React.Fragment>)}
  </div></div>
  <div className="lb-legend"><span><i className="lb-cell-open"/> {teacher?'Открыто':'Можно выбрать'}</span><span><i className="lb-cell-change-on"/> {teacher?'Открыть':'Выбрано'}</span>{teacher&&<><span><i className="lb-cell-change-off"/> Закрыть</span><span><i className="lb-cell-busy"/> Занято</span></>}<span><i className="lb-cell-off"/> {teacher?'Закрыто':'Недоступно'}</span></div>
 </div>;
}
function StudentWeekSchedule({timeZone,weekState,slots,busy,choices,toggle}){
 const [expanded,setExpanded]=useState(()=>typeof window==='undefined'||!window.matchMedia('(max-width:620px)').matches);
 const panelId=useId();
 const count=useMemo(()=>{
   const cells=weekBookingCells(weekState.week,timeZone),starts=new Map(cells.filter(c=>c.slot).map(c=>[c.slot.startsAt,c.slot.endsAt]));
   return slots.filter(s=>starts.get(s.startsAt)===s.endsAt&&s.startsAt>Date.now()/1000).length;
 },[weekState.week,timeZone,slots]);
 return <div className="lb-student-schedule">
   <button type="button" className="lb-student-spoiler" aria-expanded={expanded} aria-controls={panelId} aria-label={expanded?'Свернуть расписание':'Показать расписание'} onClick={()=>setExpanded(v=>!v)}>
    <span><strong>{expanded?'Свернуть расписание':'Показать расписание'}</strong><small>{weekState.week?weekLabel(weekState.week)+' · ':''}Свободных окон: {count}{choices.length?' · Выбрано: '+choices.length:''}</small></span>{expanded?<ChevronUp aria-hidden="true" size={20}/>:<ChevronDown aria-hidden="true" size={20}/>}
   </button>
   <div id={panelId} className="lb-student-week-panel" hidden={!expanded}><WeekGrid timeZone={timeZone} weekState={weekState} slots={slots} busy={busy} choices={choices} toggle={toggle}/></div>
 </div>;
}
function OtherSlots({slots,timeZone,teacher,busy,choices=[],toggle,close}){
 const other=useMemo(()=>slots.filter(s=>!timeZone||!validBookingSlot(s.startsAt,s.endsAt,timeZone)),[slots,timeZone]);
 if(!other.length)return null;
 return <div className="lb-legacy"><h3 className="lb-subtitle">Ранее опубликованные интервалы</h3><p className="lb-muted">Эти окна были созданы до перехода на сетку. Они остаются действительными.</p>{other.map(s=>teacher?<article className="lb-row" key={s.id}><div><strong>{windowLabel(s,timeZone)}</strong><p>{s.available?'Свободно':'Занято / началось'}</p></div>{s.available&&<button type="button" className="lb-small" disabled={busy} onClick={()=>close(s)}>Закрыть окно</button>}</article>:<label key={s.id} className="lb-slot" data-checked={choices.includes(s.id)}><input type="checkbox" checked={choices.includes(s.id)} onChange={()=>toggle(s.id)} disabled={busy||!choices.includes(s.id)&&choices.length>=8}/><span>{windowLabel(s,timeZone)}</span></label>)}</div>;
}
export function StudentLessonBooking(){
  const booking=useBooking('/api/student/booking'),{data,error,busy,loading,load,act}=booking;
  const {confirm,toast}=useFeedback(),[selected,setSelected]=useState([]),client=useRef(null);
  const timeZone=data?.timeZone||null,weekState=useWeek(timeZone);
  const slots=data?.slots||[],requests=data?.requests||[],pending=requests.find(r=>r.status==='pending'),available=new Set(slots.map(s=>s.id)),choices=selected.filter(id=>available.has(id));
  useEffect(()=>{setSelected(s=>s.filter(id=>available.has(id)));},[data]);
  function toggle(id){setSelected(s=>s.includes(id)?s.filter(x=>x!==id):s.length<8?[...s,id]:s);}
  async function send(){if(!choices.length||pending)return;const signature=JSON.stringify([...choices].sort());if(client.current?.signature!==signature)client.current={signature,key:'bkr_'+crypto.randomUUID()};const res=await act('request',{clientKey:client.current.key,slotIds:choices});if(res){client.current=null;setSelected([]);toast.success('Запрос отправлен преподавателю.');}}
  async function withdraw(){if(!pending||!await confirm({title:'Отозвать запрос?',message:'Вы сможете отправить другой набор удобных дат.',confirmText:'Отозвать'}))return;if(await act('withdraw',{requestId:pending.id}))toast.success('Запрос отозван.');}
  return <section className="lb-paper" aria-label="Запланировать урок">
    <Header title="Запланировать урок" subtitle="Выбирай удобное время, преподаватель подтвердит один вариант." load={load} busy={busy||loading} timeZone={timeZone}/>
    <ErrorNote error={error} load={load} busy={busy}/>
    {loading&&!data?<p role="status">Загрузка расписания…</p>:data?<>
      {data.nextLesson&&<div className="lb-next"><span><Check size={18} aria-hidden="true"/> Следующий урок</span><strong>{windowLabel(data.nextLesson,timeZone)}</strong></div>}
      {pending?<div className="lb-request"><h3>Запрос ожидает решения</h3><p>Учитель выбирает один из отмеченных вариантов. До подтверждения урок не забронирован.</p>{!pending.choices.some(s=>s.available)&&<p className="lb-error">Все выбранные окна уже недоступны. Отзови запрос и выбери другие варианты.</p>}<ul>{pending.choices.map(s=><li key={s.id}>{windowLabel(s,timeZone)} {!s.available&&<span className="lb-muted">· недоступно</span>}</li>)}</ul><button type="button" className="lb-small" disabled={busy} onClick={withdraw}>Отозвать запрос</button></div>:<>
        <p className="lb-muted">Можно отметить до 8 вариантов, в том числе в разные недели. {timeZone?'Время преподавателя: '+timeZone+'.':slots.length?'Ранее созданные окна показаны в вашем местном времени.':'Преподаватель ещё не настроил недельное расписание.'}</p>
        {timeZone&&<StudentWeekSchedule timeZone={timeZone} weekState={weekState} slots={slots} busy={busy} choices={choices} toggle={toggle}/>}
        <OtherSlots slots={slots} timeZone={timeZone} busy={busy} choices={choices} toggle={toggle}/>
        {!slots.length&&<p className="lb-empty">Пока свободных окон нет. Посмотри позже.</p>}
        {choices.length>0&&<div className="lb-selected"><strong>Выбрано: {choices.length} из 8</strong><ul>{choices.map(id=>{const s=slots.find(x=>x.id===id);return <li key={id}>{windowLabel(s,timeZone)} <button type="button" className="lb-small" disabled={busy} onClick={()=>toggle(id)} aria-label={'Убрать '+windowLabel(s,timeZone)}>×</button></li>})}</ul></div>}
        {!!slots.length&&<button type="button" className="paper-primary lb-submit" disabled={busy||!choices.length} onClick={send}>Отправить запрос {choices.length>0?'('+choices.length+')':''}</button>}
      </>}
      {!pending&&requests[0]&&requests[0].status!=='confirmed'&&<p className="lb-muted" role="status">Последний запрос: {statusLabel[requests[0].status]}</p>}
    </>:null}
  </section>;
}
export function TeacherLessonBooking(){
  const {data,error,busy,loading,load,act}=useBooking('/api/teacher/booking');
  const {confirm,toast}=useFeedback(),[chosenZone,setChosenZone]=useState(()=>bookingZone(zone())||'UTC'),[draft,setDraft]=useState({}),[choice,setChoice]=useState({});
  const timeZone=data?.timeZone||bookingZone(chosenZone),weekState=useWeek(timeZone);
  const zones=useMemo(()=>{let list=[];try{list=Intl.supportedValuesOf('timeZone')}catch{};return [...new Set([bookingZone(zone())||'UTC','UTC',...list])];},[]);
  const changes=Object.values(draft),opening=changes.filter(x=>x.open),closing=changes.filter(x=>!x.open);
  function toggle(cell){setDraft(d=>{const n={...d};if(n[cell.key])delete n[cell.key];else if(Object.keys(n).length<78)n[cell.key]={open:!cell.match,startsAt:cell.slot.startsAt,endsAt:cell.slot.endsAt,id:cell.match?.id};return n;});}
  async function save(){
    if(!timeZone||!changes.length)return;
    if(closing.length&&!await confirm({title:'Сохранить расписание?',message:'Закрыть '+closing.length+' свободных окон'+(opening.length?' и открыть '+opening.length+' новых.':'.')+' Подтверждённые уроки не изменятся.',confirmText:'Сохранить'}))return;
    const res=await act('availability',{timeZone,open:opening.map(({startsAt,endsAt})=>({startsAt,endsAt})),close:closing.map(x=>x.id)});
    if(res){setDraft({});if(res.conflicts?.length)toast.error('Сохранено: '+(res.opened.length+res.closed.length)+'. Некоторые окна изменились ('+res.conflicts.length+'). Проверьте обновлённую сетку.');else toast.success('Расписание сохранено.');}
  }
  async function decide(action,r,slotId){const info=action==='confirm'?r.choices.find(s=>s.id===slotId):null;if(action==='confirm'&&(!info?.available||r.archived))return;const title=action==='confirm'?'Подтвердить урок?':action==='decline'?'Отклонить запрос?':action==='cancel'?'Отменить урок?':'Закрыть свободное окно?';const message=action==='confirm'?r.studentName+' · '+windowLabel(info,timeZone):action==='cancel'?'Подтверждённое занятие будет отменено, окно снова станет доступно.':action==='close'?'Ученики больше не смогут выбрать это окно.':'Ученик сможет отправить новый запрос.';if(!await confirm({title,message,confirmText:action==='confirm'?'Подтвердить':action==='decline'?'Отклонить':action==='cancel'?'Отменить урок':'Закрыть окно'}))return;
    const res=await act(action,action==='close'?{slotId:r.id}:{requestId:r.id,...(slotId?{slotId}:{})});if(res){toast.success(action==='confirm'?'Урок подтверждён.':'Расписание обновлено.');setChoice(c=>{const n={...c};delete n[r.id];return n;});}}
  return <section className="lb-paper lb-teacher" aria-label="Расписание преподавателя">
    <Header title="Запланировать урок" subtitle="Отметьте свободные часы и сохраните. Урок длится 50 минут." load={load} busy={busy||loading} timeZone={data?.timeZone}/>
    <ErrorNote error={error} load={load} busy={busy}/>
    {loading&&!data?<p role="status">Загрузка расписания…</p>:data?<>
      {!data.timeZone&&<div className="lb-zone"><label htmlFor="lb-zone-select">Часовой пояс расписания</label><select className="paper-control" id="lb-zone-select" value={chosenZone} onChange={e=>{setChosenZone(e.target.value);setDraft({});}} disabled={busy||changes.length>0}>{zones.map(z=><option key={z} value={z}>{z}</option>)}</select><small>Сохранится при первом изменении. Ученики увидят сетку в этом часовом поясе. Чтобы изменить пояс перед сохранением, сначала отмените выбор ячеек.</small></div>}
      <WeekGrid timeZone={timeZone} weekState={weekState} slots={data.slots} busy={busy} teacher draft={draft} toggle={toggle}/>
      <div className="lb-grid-controls"><p className="lb-muted">{changes.length?('Открыть: '+opening.length+' · Закрыть: '+closing.length):'Нажмите ячейку, чтобы открыть или закрыть время.'}{changes.length>=78?' · Сохраните изменения перед следующим выбором.':''}</p><button className="paper-primary" type="button" disabled={busy||!changes.length} onClick={save}>Сохранить {changes.length?'('+changes.length+')':''}</button>{!!changes.length&&<button className="lb-small" type="button" disabled={busy} onClick={()=>setDraft({})}>Отменить изменения</button>}</div>
      <OtherSlots slots={data.slots} timeZone={timeZone} teacher busy={busy} close={s=>decide('close',s)}/>
      <h3 className="lb-subtitle"><Clock3 size={18} aria-hidden="true"/> Запросы <span>{data.requests.length}</span></h3>
      {data.requests.length===0?<p className="lb-muted">Новых запросов пока нет.</p>:data.requests.map(r=><article key={r.id} className="lb-request"><h4>{r.studentName}{r.archived?' · в архиве':''}</h4><p>Выберите ровно один удобный ученику вариант.</p><fieldset><legend className="sr-only">Предложенные варианты</legend>{r.choices.map(s=><label key={s.id} className="lb-slot" data-checked={choice[r.id]===s.id}><input type="radio" name={'booking-'+r.id} checked={choice[r.id]===s.id} disabled={busy||!s.available||r.archived} onChange={()=>setChoice(c=>({...c,[r.id]:s.id}))}/><span>{windowLabel(s,timeZone)}{!s.available?' · недоступно':''}</span></label>)}</fieldset><div className="lb-actions"><button className="paper-primary" type="button" disabled={busy||r.archived||!r.choices.some(s=>s.id===choice[r.id]&&s.available)} onClick={()=>decide('confirm',r,choice[r.id])}>Подтвердить</button><button type="button" className="lb-small" disabled={busy} onClick={()=>decide('decline',r)}>Отклонить</button></div></article>)}
      <h3 className="lb-subtitle"><Check size={18} aria-hidden="true"/> Подтверждённые уроки</h3>{data.confirmed.length?data.confirmed.map(r=><article className="lb-row" key={r.id}><div><strong>{r.studentName}{r.archived?' · в архиве':''}</strong><p>{windowLabel(r,timeZone)}</p></div><button className="lb-small" type="button" disabled={busy||r.startsAt<=Date.now()/1000} onClick={()=>decide('cancel',r)}>Отменить урок</button></article>):<p className="lb-muted">Запланированных уроков пока нет.</p>}
    </>:null}
  </section>;
}
