import React,{useEffect,useRef,useState} from 'react';
import {uploadWavRecording,abandonWavRecording} from '../../utils/longWavTransport.js';
import {normalizeLocalWav,savedLocalTrack,WAV_MAX_INPUT_BYTES,WAV_MAX_SECONDS} from '../../utils/importLocalWav.js';
const button='rounded-lg bg-indigo-700 px-3 py-2 text-sm font-bold text-white disabled:opacity-50';
export function LocalWavImport({parts,onApply,onBusyChange,disabled=false}){
 const [clips,setClips]=useState([]),[consent,setConsent]=useState(false),[uploaded,setUploaded]=useState([]),[phase,setPhase]=useState('idle'),[status,setStatus]=useState('');
 const active=useRef(true),previews=useRef([]),attempt=useRef(0),working=useRef(false),source=useRef('');const signature=JSON.stringify(parts),latest=useRef(signature);latest.current=signature;
 const busy=phase==='reading'||phase==='upload';
 function revoke(){for(const x of previews.current){abandonWavRecording(x);URL.revokeObjectURL(x.url);}previews.current=[];}
 function setBusy(x){working.current=x;onBusyChange?.(x);}
 function clear(){revoke();setClips([]);setUploaded([]);setConsent(false);source.current='';}
 useEffect(()=>{active.current=true;return()=>{active.current=false;attempt.current++;revoke();onBusyChange?.(false);};},[]);
 useEffect(()=>{if(source.current&&source.current!==signature){attempt.current++;clear();setPhase('idle');setStatus('Сценарий изменён. Добавьте и проверьте WAV ещё раз.');setBusy(false);}},[signature]);
 async function select(event){
  const files=Array.from(event.target.files||[]);event.target.value='';if(!files.length||disabled||working.current)return;
  if(parts.length!==files.length||parts.length>12||parts.some(t=>typeof t!=='string'||!t.trim())){setStatus(`Укажите текст всех частей и выберите ровно ${parts.length} WAV в том же порядке (до 12 частей).`);return;}
  if(files.some(f=>f.size>WAV_MAX_INPUT_BYTES||!f.name.toLowerCase().endsWith('.wav'))){setStatus('Нужны WAV-файлы до 120 секунд.');return;}
  const current=++attempt.current,temp=[];clear();source.current=signature;setPhase('reading');setBusy(true);setStatus('Проверяем файлы на этом устройстве…');
  try{
   for(const f of files){const normalized=normalizeLocalWav(await f.arrayBuffer());if(!active.current||current!==attempt.current)return;const blob=new Blob([normalized.wav],{type:'audio/wav'}),url=URL.createObjectURL(blob);temp.push({fileName:f.name,seconds:normalized.seconds,bytes:normalized.bytes,blob,url});}
   if(!active.current||current!==attempt.current)return;
   previews.current=temp;setClips([...temp]);setPhase('ready');setStatus('Прослушайте каждый файл и убедитесь, что он соответствует тексту. Ничего ещё не отправлено.');
  }catch(error){for(const x of temp)URL.revokeObjectURL(x.url);if(active.current&&current===attempt.current){setStatus(error.message);setPhase('idle');}}
  finally{if(previews.current!==temp){for(const x of temp)URL.revokeObjectURL(x.url);}if(active.current&&current===attempt.current)setBusy(false);}
 }
 async function save(){
  if(disabled||working.current||phase!=='ready'||!consent||!clips.length||source.current!==signature)return;
  const current=++attempt.current,original=[...parts],next=[...uploaded];setConsent(false);setPhase('upload');setBusy(true);
  try{
   for(let i=0;i<clips.length;i++){
    if(!active.current||current!==attempt.current||latest.current!==signature)return;
    if(next[i])continue;setStatus(`Загружаем запись ${i+1} из ${clips.length}…`);
    const result=await uploadWavRecording(clips[i],{isCurrent:()=>active.current&&current===attempt.current&&latest.current===signature,onProgress:({sent,total})=>{if(active.current&&current===attempt.current)setStatus('Загружаем запись '+(i+1)+' из '+clips.length+'… '+Math.round(100*sent/total)+'%');}});
    next[i]=savedLocalTrack(clips[i],result,i,original[i]);if(clips.length===1)next[i].title='Полная запись';if(!active.current||current!==attempt.current||latest.current!==signature)return;setUploaded([...next]);
   }
   if(!active.current||current!==attempt.current||latest.current!==signature)return;
   onApply(next,original.join('\n\n'));source.current='';setPhase('saved');setStatus('Записи добавлены в блок. Сохраните урок обычным способом.');
  }catch(error){if(active.current&&current===attempt.current){setPhase('ready');setStatus(`Сохранено ${next.filter(Boolean).length} из ${clips.length}. ${error.message} Повторите только оставшиеся после подтверждения. При потере ответа может остаться дополнительный файл. Прежняя запись в уроке не изменена.`);}}
  finally{if(active.current&&current===attempt.current)setBusy(false);}
 }
 return <section className="space-y-3 rounded-xl border border-indigo-200 bg-white p-4" aria-label="Добавить локальную WAV-запись">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-indigo-950">Локальная WAV-запись</h3><span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900">Без облачного TTS</span></div>
  <p className="text-xs text-slate-600">Откройте <a className="font-bold text-indigo-700 underline" href="https://huggingface.co/spaces/webml-community/kokoro-webgpu" target="_blank" rel="noopener noreferrer">официальный локальный демо-плеер Kokoro</a>, выберите Heart (American English), создайте запись и скачайте WAV. Платформа не передаёт туда ваш сценарий. Выберите WAV (mono 24 кГц, PCM16 или Float32) до {WAV_MAX_SECONDS} секунд на часть; файл сначала проверяется и проигрывается только на этом устройстве.</p>
  <label className="block text-sm font-bold text-indigo-900">{parts.length===1?'Выберите WAV':'Выберите '+parts.length+' WAV в порядке частей'} <input type="file" aria-label="Выбрать локальные WAV" accept=".wav,audio/wav,audio/x-wav,audio/vnd.wave" multiple={parts.length>1} disabled={disabled||busy} onChange={select} className="mt-2 block w-full text-sm"/></label>
  {phase==='upload'&&<button type="button" className={button} onClick={()=>{attempt.current++;clear();setPhase('idle');setStatus('Загрузка отменена; прежняя запись урока сохранена.');setBusy(false);}}>Отменить загрузку</button>}
  <p role="status" aria-live="polite" className="text-sm text-indigo-900">{status}</p>
  {clips.map((clip,i)=><div key={clip.url} className="rounded-lg border border-slate-200 bg-slate-50 p-3"><strong className="block break-all text-sm">{clips.length===1?'Полная запись':'Дорожка '+(i+1)} · {clip.fileName} · {clip.seconds.toFixed(1)} с</strong><audio aria-label={`Предпросмотр записи, часть ${i+1}`} className="mt-2 w-full" preload="metadata" controls src={clip.url}/><p className="mt-1 text-xs text-slate-600">{parts[i]}</p>{uploaded[i]&&<p className="text-xs text-green-800">Файл сохранён на сервере.</p>}</div>)}
  {phase==='ready'&&clips.length>0&&<div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3"><label className="flex items-start gap-2 text-sm text-amber-950"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} className="mt-1"/><span>Я прослушал записи и подтверждаю, что они соответствуют тексту. Разрешаю загрузить их на сервер Lesson Engine. Аудиофайл сможет открыть любой, у кого есть ссылка; это не приватное хранилище, удаление файлов не гарантируется. В них нет личных данных учеников.</span></label><button type="button" className={button} disabled={!consent||busy||disabled} onClick={save}>Добавить проверенные записи в урок</button></div>}
 </section>;
}
