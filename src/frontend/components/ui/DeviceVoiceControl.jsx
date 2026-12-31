import React,{useEffect,useRef,useState} from 'react';

// Only an explicitly reported local English voice may read this text. Never
// fall back to a network/system-default voice or run speech automatically.
function localEnglishVoice(synth) {
  return synth?.getVoices?.().find(v=>v.localService===true&&/^en(?:[-_]|$)/i.test(v.lang))||null;
}
export function DeviceVoiceControl({text,speed=0.94}) {
  const [voice,setVoice]=useState(null);
  const [phase,setPhase]=useState('idle');
  const [error,setError]=useState('');
  const utterance=useRef(null);
  const synth=typeof window!=='undefined'?window.speechSynthesis:null;
  function stop() {
    if(utterance.current){utterance.current=null;synth?.cancel();}
    setPhase('idle');
  }
  useEffect(()=>{
    const refresh=()=>setVoice(localEnglishVoice(synth));
    refresh();synth?.addEventListener?.('voiceschanged',refresh);
    return()=>{synth?.removeEventListener?.('voiceschanged',refresh);if(utterance.current){utterance.current=null;synth?.cancel();}};
  },[synth]);
  useEffect(()=>{stop();setError('');},[text,speed]);
  function play() {
    if(phase==='playing'&&utterance.current){synth.pause();setPhase('paused');return;}
    if(phase==='paused'&&utterance.current){synth.resume();setPhase('playing');return;}
    const current=localEnglishVoice(synth);
    if(!current||typeof window.SpeechSynthesisUtterance!=='function'||!text?.trim()){setVoice(current);return;}
    try {
      setError('');synth.cancel();
      const u=new window.SpeechSynthesisUtterance(text);
      u.voice=current;u.lang=current.lang;u.rate=Number(speed)||0.94;
      utterance.current=u;
      const finish=()=>{if(utterance.current===u){utterance.current=null;setPhase('idle');}};
      u.onend=finish;u.onerror=()=>{if(utterance.current===u){finish();setError('Не удалось воспроизвести локальным голосом.');}};
      setPhase('playing');synth.speak(u);
    } catch {stop();setError('Не удалось запустить локальный голос.');}
  }
  const available=Boolean(voice&&text?.trim()&&typeof window!=='undefined'&&typeof window.SpeechSynthesisUtterance==='function');
  return <div className="space-y-2 rounded-xl border border-slate-200 bg-white/80 p-3 text-sm text-slate-800" aria-label="Локальный голос устройства">
    <strong>Голос устройства · без облачного ИИ</strong>
    <p className="text-xs text-slate-600">{available?'Читает текст локальным английским голосом. Это не аудиофайл; голос зависит от устройства.':'Локальный английский голос не найден. Можно добавить запись или озвучить позже.'}</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50" disabled={!available} onClick={play}>
        {phase==='playing'?'Пауза':phase==='paused'?'Продолжить':'Прослушать локальным голосом'}
      </button>
      {phase!=='idle'&&<button type="button" className="rounded-lg border border-slate-200 px-3 py-2 font-semibold" onClick={stop}>Остановить</button>}
    </div>
    {error&&<p role="alert" className="text-xs text-rose-700">{error}</p>}
  </div>;
}
