import { useState, useRef, useEffect } from 'react';
import { apiFetch } from '../../utils/api.js';
import { newProgressiveCheckpoint, restoreProgressiveCheckpoint, progressiveRequest,
  reserveProgressiveRequest, acceptProgressiveStage, failProgressiveStage, remainingCooldown } from './progressiveLesson.js';

function readCheckpoint(key) {
  if (!key) return {job:null,warning:'',corrupted:false};
  let raw;
  try {raw=localStorage.getItem(key);}
  catch {return {job:null,warning:'Локальное сохранение недоступно. Не закрывайте страницу, пока не закончите.',corrupted:false};}
  try {return {job:raw?restoreProgressiveCheckpoint(raw):null,warning:'',corrupted:false};}
  catch {return {job:null,warning:'Не удалось открыть сохранённый поэтапный черновик. Удалите его только если хотите начать заново.',corrupted:true};}
}
function readCooldown(key) {
  try {const n=Number(key&&localStorage.getItem(key));return Number.isSafeInteger(n)&&n>=0?n:0;}catch{return 0;}
}

/** A run belongs to the current editor/teacher; permission is never persisted.
 * Reload, leave, errors and pauses stop the timer. Previously received signed
 * stages remain in a separate local checkpoint, not the existing lesson draft.
 */
export function useProgressiveLesson({storageKey,cooldownKey,available}) {
  const [restored] = useState(()=>readCheckpoint(storageKey));
  const [job,setJob]=useState(restored.job);
  const jobRef=useRef(restored.job);
  const [warning,setWarning]=useState(restored.warning);
  const [corrupted,setCorrupted]=useState(restored.corrupted);
  const [running,setRunning]=useState(false);
  const runningRef=useRef(false);
  const [inFlight,setInFlight]=useState(false);
  const flightRef=useRef(false);
  const [now,setNow]=useState(Date.now);
  const [globalUntil,setGlobalUntil]=useState(()=>readCooldown(cooldownKey));
  const globalRef=useRef(globalUntil);
  const mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;runningRef.current=false;};},[]);
  const pause=()=>{runningRef.current=false;setRunning(false);};
  function publish(value) {
    jobRef.current=value;setJob(value);
    if(!storageKey){setWarning('Локальное сохранение недоступно. Не закрывайте страницу, пока не закончите.');return;}
    try {if(value)localStorage.setItem(storageKey,JSON.stringify(value));else localStorage.removeItem(storageKey);setWarning('');}
    catch {setWarning('Не удалось сохранить этапы на устройстве. Они остаются в открытом редакторе; не закрывайте страницу.');}
  }
  function rememberCooldown(until) {
    const next=Math.max(until,globalRef.current,readCooldown(cooldownKey));
    globalRef.current=next;setGlobalUntil(next);
    try {if(cooldownKey)localStorage.setItem(cooldownKey,String(next));}catch{}
  }
  useEffect(()=>{
    // Another tab can advance the same run. Stop instead of overwriting its
    // checkpoint with a stale response or repeating an already received stage.
    const changed=e=>{
      if(e.key===storageKey&&storageKey){
        pause();const value=readCheckpoint(storageKey);
        jobRef.current=value.job;setJob(value.job);setCorrupted(value.corrupted);
        setWarning(value.warning||'Черновик изменён в другой вкладке. Продолжите вручную с актуального этапа.');
      }
      if(e.key===cooldownKey&&cooldownKey){
        const next=Math.max(globalRef.current,readCooldown(cooldownKey));
        globalRef.current=next;setGlobalUntil(next);setNow(Date.now());
      }
    };
    window.addEventListener('storage',changed);
    return()=>window.removeEventListener('storage',changed);
  },[storageKey,cooldownKey]);
  useEffect(()=>{
    const deadline=Math.max(globalUntil,job?.notBefore||0);
    if(deadline<=Date.now()){setNow(Date.now());return;}
    const id=setInterval(()=>{const t=Date.now();setNow(t);if(t>=deadline)clearInterval(id);},1000);
    return()=>clearInterval(id);
  },[job?.notBefore,globalUntil]);
  useEffect(()=>{if(!available)pause();},[available]);

  function activate(checkpoint) {
    if(runningRef.current||flightRef.current||!available||!checkpoint||checkpoint.completed.length===4)return false;
    runningRef.current=true;setRunning(true);setNow(Date.now());return true;
  }
  function start(input,consent) {
    if(!consent||!available||jobRef.current||corrupted||flightRef.current||runningRef.current)return false;
    const checkpoint=newProgressiveCheckpoint(input,Math.max(globalRef.current,readCooldown(cooldownKey)));
    publish(checkpoint);return activate(checkpoint);
  }
  function resume(consent) {
    if(!consent || !activate(jobRef.current))return false;
    return true;
  }
  function discard() {
    if(flightRef.current||runningRef.current)return false;
    publish(null);setCorrupted(false);return true;
  }

  async function sendNext() {
    if(!mounted.current||!runningRef.current||flightRef.current||!jobRef.current||!available)return;
    const current=jobRef.current;
    if(current.completed.length===4){pause();return;}
    const deadline=Math.max(globalRef.current,readCooldown(cooldownKey),current.notBefore);
    if(deadline>Date.now()){globalRef.current=deadline;setGlobalUntil(deadline);setNow(Date.now());return;}
    flightRef.current=true;setInFlight(true);
    // Persist the minute reservation before sending, so refresh or a lost
    // response cannot cause an immediate duplicate request.
    const reserved=reserveProgressiveRequest(current);
    publish(reserved);rememberCooldown(reserved.notBefore);
    try {
      const result=await apiFetch('/api/ai/generate-stage',{method:'POST',timeoutMs:65000,body:JSON.stringify(progressiveRequest(reserved))});
      if(!mounted.current||jobRef.current!==reserved)return;
      const next=acceptProgressiveStage(reserved,result);
      publish(next);rememberCooldown(next.notBefore);
      if(next.completed.length===4)pause();
    } catch(error) {
      if(!mounted.current||jobRef.current!==reserved)return;
      const next=failProgressiveStage(reserved,error);
      publish(next);rememberCooldown(next.notBefore);pause();
    } finally {
      flightRef.current=false;if(mounted.current){setInFlight(false);setNow(Date.now());}
    }
  }
  useEffect(()=>{
    if(!running||inFlight||!job||!available||job.completed.length===4)return;
    const delay=Math.max(0,Math.max(globalUntil,job.notBefore)-Date.now());
    const timer=setTimeout(()=>{
      // Web Locks prevent two tabs of the same teacher sending at once. The
      // stored reservation also prevents accidental retries on other browsers.
      if(cooldownKey&&navigator.locks?.request) {
        navigator.locks.request(cooldownKey,{ifAvailable:true},async lock=>{
          if(lock)await sendNext();
          else if(mounted.current){pause();setWarning('Другой этап уже выполняется в соседней вкладке. Продолжите вручную.');}
        }).catch(()=>{if(mounted.current){pause();setWarning('Не удалось начать этап. Продолжите вручную.');}});
      } else void sendNext();
    },Math.min(delay,2_147_000_000));
    return()=>clearTimeout(timer);
  },[running,inFlight,job,globalUntil,available,cooldownKey,now]);

  return {job,warning,corrupted,running,inFlight,start,resume,pause,discard,
    cooldown:remainingCooldown(job,globalUntil,now),available,currentCheckpoint:()=>jobRef.current};
}
