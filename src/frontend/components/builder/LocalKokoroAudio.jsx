import React,{useEffect,useRef,useState} from 'react';
import {uploadWavRecording,abandonWavRecording} from '../../utils/longWavTransport.js';
import {LOCAL_SCRIPT_MAX_CHARS} from '../../../audioWavPlan.js';
import {KOKORO_VOICE,KOKORO_VOICE_LABEL,planKokoroTracks,canUploadKokoroClip,kokoroTrack,KOKORO_UPLOAD_MAX_SECONDS} from '../../utils/kokoroLocalCore.js';
const button='rounded-lg bg-indigo-700 px-3 py-2 text-sm font-bold text-white disabled:opacity-50';
const secondary='rounded-lg border border-slate-400 bg-white px-3 py-2 text-sm font-bold text-indigo-900 disabled:opacity-50';
const sourceKey=parts=>JSON.stringify(parts);
export function LocalKokoroAudio({parts,onApply,onBusyChange,onStart,disabled=false}){
 const voice=KOKORO_VOICE,rate=1;
 const [phase,setPhase]=useState('idle'),[status,setStatus]=useState(''),[progress,setProgress]=useState(null),[clips,setClips]=useState([]),[consent,setConsent]=useState(false),[uploaded,setUploaded]=useState([]),[split,setSplit]=useState(false);
 const worker=useRef(null),active=useRef(true),previews=useRef([]),liveKey=useRef(''),job=useRef(null),busyRef=useRef(false),attempt=useRef(0);
 const signature=JSON.stringify([sourceKey(parts),voice,rate]),signatureRef=useRef(signature);signatureRef.current=signature;
 const supported=typeof Worker!=='undefined'&&typeof WebAssembly!=='undefined'&&globalThis.isSecureContext===true&&!!globalThis.crypto?.subtle;
 const busy=phase==='generate'||phase==='upload';
 function revoke(){for(const clip of previews.current){abandonWavRecording(clip);URL.revokeObjectURL(clip.url);}previews.current=[];}
 function stopWorker(){worker.current?.terminate();worker.current=null;}
 function setWorking(value){busyRef.current=value;onBusyChange?.(value);}
 function clearPreview(){revoke();setClips([]);setUploaded([]);setConsent(false);liveKey.current='';}
 useEffect(()=>{active.current=true;return()=>{active.current=false;attempt.current++;stopWorker();revoke();onBusyChange?.(false);};},[]);
 useEffect(()=>{
  if(liveKey.current&&liveKey.current!==signature){attempt.current++;stopWorker();clearPreview();setWorking(false);setPhase('idle');setStatus('Сценарий изменён. Создайте новый предпросмотр.');}
 },[signature]);
 function getWorker(){
  if(worker.current)return worker.current;
  const instance=new Worker(new URL('../../utils/kokoroLocal.worker.js',import.meta.url),{type:'module'});worker.current=instance;
  const fail=message=>{if(worker.current!==instance||!active.current)return;setStatus(message);setPhase('error');setWorking(false);stopWorker();};
  instance.onerror=()=>fail('Не удалось запустить локальный движок. Попробуйте обновить браузер или использовать другой браузер.');
  instance.onmessage=({data})=>{
   if(!active.current||worker.current!==instance||!job.current||job.current.key!==signatureRef.current)return;
   if(data.type==='lexicon'){setProgress(null);setStatus('Загружаем локальный словарь английского произношения…');}
   if(data.type==='model-progress'){
    const pct=Math.min(100,Math.round(100*data.loaded/data.total));setProgress(pct);
    setStatus(data.phase==='cached'?'Используем сохранённую модель Kokoro…':data.phase==='verify'?'Проверяем целостность модели…':`Загрузка модели один раз: ${(data.loaded/1e6).toFixed(1)} / 92,4 МБ`);
   }
   if(data.type==='init'){setProgress(null);setStatus('Подготавливаем модель на этом устройстве…');}
   if(data.type==='synth'){setProgress(null);setStatus(`Озвучиваем локально: часть ${data.part} из ${data.total}, фрагмент ${data.chunk} из ${data.chunks}…`);}
   if(data.type==='clip'){
    if(data.index!==previews.current.length||data.text!==job.current.groups[data.index]?.text||!(data.wav instanceof ArrayBuffer)||data.bytes!==data.wav.byteLength){fail('Получена некорректная запись.');return;}
    const blob=new Blob([data.wav],{type:'audio/wav'}),url=URL.createObjectURL(blob);
    previews.current.push({index:data.index,text:data.text,seconds:data.seconds,bytes:data.bytes,url,blob,generationMs:data.generationMs});setClips([...previews.current]);
   }
   if(data.type==='done'){
    if(previews.current.length!==job.current.groups.length){fail('Не все части были озвучены.');return;}
    setPhase('ready');setWorking(false);setStatus('Прослушайте запись. В урок она попадёт только после отдельного подтверждения.');
   }
   if(data.type==='error')fail(`Локальная озвучка не завершена: ${data.message}`);
  };return instance;
 }
 function generate(splitForUpload=false,combine=false){
  if(disabled||busyRef.current||!supported)return;
  try{
   const groups=planKokoroTracks(combine?[parts.join('\n\n')]:parts,splitForUpload);onStart?.();clearPreview();liveKey.current=signature;job.current={key:signature,groups,source:[...parts],voice,rate,combine};setSplit(splitForUpload);setPhase('generate');setStatus('Подготавливаем локальную озвучку…');setProgress(null);setWorking(true);
   getWorker().postMessage({type:'generate',voice,speed:rate,groups});
  }catch(e){setPhase('error');setStatus(e.message);setWorking(false);stopWorker();}
 }
 function cancel(){attempt.current++;stopWorker();clearPreview();setPhase('idle');setWorking(false);setStatus('Операция отменена. Предпросмотр очищен; сценарий и запись урока не изменены.');}
 async function save(){
  if(disabled||busyRef.current||!consent||phase!=='ready'||job.current?.key!==signature||!clips.length||clips.some(c=>!canUploadKokoroClip(c)))return;
  const current=++attempt.current,snapshot=job.current,records=[...clips],next=[...uploaded];setConsent(false);setPhase('upload');setWorking(true);
  try{
   for(let i=0;i<records.length;i++){
    if(!active.current||current!==attempt.current||signatureRef.current!==snapshot.key)return;
    if(next[i])continue;setStatus(`Сохраняем запись ${i+1} из ${records.length} в платформу…`);
    const response=await uploadWavRecording(records[i],{isCurrent:()=>active.current&&current===attempt.current&&signatureRef.current===snapshot.key,onProgress:({sent,total})=>{if(active.current&&current===attempt.current)setStatus('Сохраняем полную запись '+(i+1)+' из '+records.length+'… '+Math.round(100*sent/total)+'%');}});
    next[i]=kokoroTrack(records[i],response,i,snapshot.voice);if(records.length===1)next[i].title='Полная запись';
    if(!active.current||current!==attempt.current||signatureRef.current!==snapshot.key)return;
    setUploaded([...next]);
   }
   if(!active.current||current!==attempt.current||signatureRef.current!==snapshot.key)return;
   // Only server-confirmed URLs reach the native block, never the temporary Blob URLs.
   onApply(next,snapshot.source.join('\n\n'));setPhase('saved');setStatus('Записи добавлены в блок. Сохраните урок обычным способом.');liveKey.current='';
  }catch(error){if(active.current&&current===attempt.current){setPhase('ready');setStatus(`Сохранено ${next.filter(Boolean).length} из ${records.length} записей. ${error.message} Повторите только оставшиеся после подтверждения. Если ответ сервера потерялся, повтор может создать дополнительный файл. Старая запись урока не изменена.`);}}
  finally{if(active.current&&current===attempt.current)setWorking(false);}
 }
 const oversized=clips.some(c=>!canUploadKokoroClip(c));
 const canCombine=parts.length>1&&parts.join('\n\n').length<=LOCAL_SCRIPT_MAX_CHARS;
 return <section className="space-y-3 rounded-xl border border-indigo-200 bg-white p-4" aria-label="Локальная озвучка Kokoro">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-indigo-950">Локальная озвучка Kokoro</h3><span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900">Без облачного TTS</span></div>
  <p className="text-xs text-slate-600">Первый запуск загружает открытую модель 92,4 МБ с Hugging Face и локальные словари/файлы движка (около 30 МБ без сжатия). Сценарий обрабатывается в браузере и не уходит в модельный сервис. Кэш обычно сохраняется между посещениями; после очистки браузера загрузка потребуется заново. Одна запись может длиться до двух минут; внутренние фрагменты модели не разделяют её в плеере. Проверяйте произношение, особенно имена и неоднозначные слова. <a className="font-semibold text-indigo-700 underline" href="/local-tts/v2/ort-notices/SOURCE.txt" target="_blank" rel="noopener noreferrer">Лицензии и исходники</a>.</p>
  {!supported&&<p role="status" className="text-sm text-amber-900">Для этой озвучки нужен современный браузер в безопасном контексте HTTPS. Обычная ссылка или системный голос остаются доступны.</p>}
  <div className="flex flex-wrap items-center gap-3">
   <span className="text-sm font-semibold text-slate-700">{KOKORO_VOICE_LABEL}</span>
   <button type="button" className={button} disabled={busy||disabled||!supported} onClick={()=>generate()}>Скачать модель при необходимости и озвучить</button>
   {canCombine&&<button type="button" className={secondary} disabled={busy||disabled||!supported} onClick={()=>generate(false,true)}>Озвучить все части одной записью</button>}
   {busy&&<button type="button" className={secondary} onClick={cancel}>{phase==='upload'?'Отменить загрузку':'Отменить'}</button>}
  </div>
  {progress!==null&&phase==='generate'&&<progress className="w-full" max="100" value={progress} aria-label="Загрузка модели Kokoro"/>}
  <p role="status" aria-live="polite" className="text-sm text-indigo-900">{status}</p>
  {clips.map((clip,i)=><div key={clip.url} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
   <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{clips.length===1&&!split?'Полная запись':(split?'Дорожка ':'Запись ')+(i+1)} · {clip.seconds.toFixed(1)} с</strong><a className="font-bold text-xs text-indigo-800 underline" download={`kokoro-${voice}-${i+1}.wav`} href={clip.url}>Скачать WAV</a></div>
   <audio className="mt-2 w-full" controls preload="metadata" src={clip.url} aria-label={`Предпросмотр записи, часть ${i+1}`}/>
   <p className="mt-1 text-xs text-slate-600">{clip.text}</p>
   {!canUploadKokoroClip(clip)&&<p className="mt-1 text-xs font-bold text-amber-900">Больше {KOKORO_UPLOAD_MAX_SECONDS} с: полную запись можно послушать и скачать. Для хранения на платформе допустим файл до двух минут.</p>}
   {uploaded[i]&&<p className="text-xs text-green-800">Файл сохранён на сервере.</p>}
  </div>)}
  {phase==='ready'&&oversized&&!split&&<div className="space-y-2 text-sm text-amber-900"><p>При разделении ученик увидит несколько отдельных плееров и будет включать дорожки последовательно вручную.</p><button type="button" className={secondary} disabled={disabled} onClick={()=>generate(true,Boolean(job.current?.combine))}>Разделить на отдельные записи только для хранения</button></div>}
  {split&&clips.length>0&&<p className="text-xs text-amber-900">Дорожки будут отдельными плеерами в уроке. Включаются вручную, по порядку.</p>}
  {phase==='ready'&&!oversized&&clips.length>0&&<div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3">
   <label className="flex items-start gap-2 text-sm text-amber-950"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} className="mt-1"/><span>Разрешаю загрузить эти записи на сервер Lesson Engine. Их сможет открыть любой, у кого есть ссылка на файл; это не приватное хранилище, удаление файлов не гарантируется. Я прослушал записи, проверил произношение и текст и не включил личные данные учеников.</span></label>
   <button type="button" className={button} disabled={!consent||busy||disabled} onClick={save}>Добавить проверенные записи в урок</button>
  </div>}
 </section>;
}
