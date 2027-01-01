import React,{useEffect,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,BookOpen,Check,Headphones,Layers,PenLine,RefreshCw,Volume2,X} from 'lucide-react';
import {apiFetch,isAuthSessionCurrent} from '../utils/api.js';
import './assigned-vocab-collections.css';

const PATH='/api/student/vocab-collections';
const MODES={
  recognize:{label:'Выбрать значение',hint:'Выберите перевод слова.'},
  listen:{label:'На слух',hint:'Прослушайте слово и выберите написание.'},
  recall:{label:'Вспомнить слово',hint:'Напишите изученное английское слово или выражение.'},
  write:{label:'Диктант',hint:'Прослушайте и напишите слово.'},
  context:{label:'В контексте',hint:'Вставьте изученное слово или выражение.'}
};
const LABELS={assigned:'Новый набор',in_progress:'В процессе',completed:'Пройден'};
const post=(id,action,body,signal)=>apiFetch(`${PATH}/${encodeURIComponent(id)}/${action}`,{method:'POST',body:JSON.stringify(body),signal});
const pct=value=>typeof value==='number'&&Number.isFinite(value)?Math.round(value*100)+'%':'—';
const count=value=>Number.isSafeInteger(value)&&value>=0?value:0;
const validCollection=c=>c&&typeof c.id==='string'&&typeof c.title==='string'&&c.progress&&Object.hasOwn(LABELS,c.status);

function SessionSpeech({text,disabled,onHeard}){
  const [voice,setVoice]=useState(null),[playing,setPlaying]=useState(false),[error,setError]=useState('');
  const utteranceRef=useRef(null);
  const synth=typeof window!=='undefined'?window.speechSynthesis:null;
  // Do not fall back to a hosted voice or send the learner's word to any
  // service. The user's preference is American English, local voice only.
  const american=()=>synth?.getVoices?.().find(v=>v.localService===true&&/^en[-_]US$/i.test(v.lang))||null;
  useEffect(()=>{
    const refresh=()=>setVoice(american());
    refresh();synth?.addEventListener?.('voiceschanged',refresh);
    return ()=>{synth?.removeEventListener?.('voiceschanged',refresh);if(utteranceRef.current){utteranceRef.current=null;synth?.cancel();}};
  },[synth]);
  const speak=()=>{
    if(playing){utteranceRef.current=null;synth?.cancel();setPlaying(false);return;}
    const v=american();
    if(!v||typeof window.SpeechSynthesisUtterance!=='function'){setError('Локальный американский голос недоступен.');return;}
    try{
      synth.cancel();setError('');
      const u=new window.SpeechSynthesisUtterance(text);u.lang='en-US';u.voice=v;u.rate=.9;
      utteranceRef.current=u;setPlaying(true);
      u.onstart=()=>{if(utteranceRef.current===u)onHeard(true);};
      u.onend=()=>{if(utteranceRef.current===u){utteranceRef.current=null;setPlaying(false);onHeard(true);}};
      u.onerror=()=>{if(utteranceRef.current===u){utteranceRef.current=null;setPlaying(false);setError('Не удалось воспроизвести слово.');}};
      synth.speak(u);
    }catch{utteranceRef.current=null;setPlaying(false);setError('Не удалось запустить локальный голос.');}
  };
  return <div className="av-speech">
    <button className="av-action av-secondary" type="button" disabled={disabled||!voice} onClick={speak}>
      {playing?<X size={19} aria-hidden="true"/>:<Volume2 size={19} aria-hidden="true"/>}{playing?'Остановить':'Прослушать'}
    </button>
    {!voice&&<p className="av-note">Локальный голос en-US не найден. Можно пропустить вопрос без оценки.</p>}
    {error&&<p role="alert" className="av-error">{error}</p>}
  </div>;
}

function Progress({collection}){
  const progress=collection.progress;
  return <div className="av-metrics" aria-label="Прогресс набора">
    <span><strong>{count(progress.correct)}</strong> верно с первой попытки</span>
    <span><strong>{pct(progress.firstTryAccuracy)}</strong> точность</span>
    <span><strong>{count(progress.mistakes)}</strong> повторить</span>
  </div>;
}

function CollectionList({collections,truncated,busy,onStart}){
  if(!collections.length)return <div className="av-empty"><BookOpen size={24} aria-hidden="true"/><p>Здесь появятся наборы слов, назначенные преподавателем.</p></div>;
  return <><div className="av-grid">{collections.map((c,index)=><article key={c.id} className="av-card" data-tone={index%3}>
    <header className="av-card-top"><span className="av-stamp"><Layers size={20} aria-hidden="true"/></span><span className="av-pill" data-status={c.status}>{LABELS[c.status]}</span></header>
    <h3>{c.title}</h3>
    <p className="av-note">{count(c.word_count)} слов{c.level?' · '+c.level:''}</p>
    <Progress collection={c}/>
    <button className="av-action" type="button" disabled={busy} onClick={()=>onStart(c.id)}>
      {c.status==='assigned'?'Начать':'Открыть'}<ArrowRight size={17} aria-hidden="true"/>
    </button>
  </article>)}</div>{truncated&&<p className="av-note">Показаны 100 последних наборов.</p>}</>;
}

function Question({question,busy,onSubmit}){
  const [answer,setAnswer]=useState(''),[heard,setHeard]=useState(false);
  const mode=MODES[question.mode]||{};
  const multiple=Array.isArray(question.options)&&question.options.length>0;
  const audio=Boolean(question.audioText);
  const ready=Boolean(answer.trim())&&(!audio||heard)&&!busy;
  return <form className="av-question av-card" onSubmit={e=>{e.preventDefault();if(ready)onSubmit({answer});}}>
    <div className="av-question-label"><span>{mode.label||'Практика'}</span>{question.retry&&<span className="av-pill">Повторение</span>}</div>
    <h3 className="av-prompt">{question.prompt}</h3>
    <p className="av-note">{mode.hint}</p>
    {audio&&<SessionSpeech text={question.audioText} disabled={busy} onHeard={setHeard}/>}
    {question.context&&<p className="av-context" lang="en-US">{question.context.before}<span>___</span>{question.context.after}</p>}
    {multiple?<div className="av-options" role="group" aria-label="Варианты ответа">
      {question.options.map(o=><button type="button" key={o.id} aria-pressed={answer===o.id} className="av-choice" disabled={busy} onClick={()=>setAnswer(o.id)}>{o.label}{answer===o.id&&<Check size={18} aria-hidden="true"/>}</button>)}
    </div>:<label className="av-label">Ваш ответ
      <input value={answer} onChange={event=>setAnswer(event.target.value)} disabled={busy} placeholder="Ответ по-английски" lang="en-US" maxLength={1000} autoComplete="off" autoCapitalize="none" spellCheck={false}/>
    </label>}
    <div className="av-actions">
      <button className="av-action" type="submit" disabled={!ready}><Check size={18} aria-hidden="true"/> Проверить</button>
      <button className="av-action av-secondary" type="button" disabled={busy} onClick={()=>onSubmit({revealed:true})}>Показать ответ</button>
      <button className="av-action av-secondary" type="button" disabled={busy} onClick={()=>onSubmit({skipped:true})}>Пропустить</button>
    </div>
  </form>;
}

function Feedback({feedback,onContinue,busy}){
  const heading=feedback.skipped?'Пропущено — без оценки':feedback.revealed?'Ответ открыт — повторим позже':feedback.correct?'Верно!':'Стоит повторить';
  return <div className="av-feedback av-card" data-correct={feedback.correct===true} role="status" aria-live="polite">
    <div className="av-result-title">{feedback.correct===true?<Check size={25} aria-hidden="true"/>:<RefreshCw size={24} aria-hidden="true"/>}<h3>{heading}</h3></div>
    {Array.isArray(feedback.expected)&&feedback.expected.length>0&&<p className="av-expected">{feedback.expected.join(' / ')}</p>}
    {feedback.word&&<p><strong>{feedback.word}</strong>{feedback.translation?' — '+feedback.translation:''}</p>}
    {feedback.example&&<p className="av-note" lang="en-US">{feedback.example}</p>}
    {feedback.willRetry&&<p className="av-note">Слово ещё встретится в этом раунде.</p>}
    <button className="av-action" type="button" disabled={busy} onClick={onContinue}>Продолжить <ArrowRight size={18} aria-hidden="true"/></button>
  </div>;
}

function SessionPanel({view,feedback,busy,onAnswer,onAdvance,onContinue,onBack}){
  const {collection,session}=view;
  const stats=session.summary||{};
  const total=count(stats.total),answered=Math.min(count(stats.answered),total);
  const headline=stats.isReview?'Повторение':`Раунд ${count(stats.roundNumber)} из ${count(stats.roundCount)}`;
  return <div className="av-session">
    <header className="av-session-top"><button className="av-action av-secondary" type="button" disabled={busy} onClick={onBack}><ArrowLeft size={17} aria-hidden="true"/> К наборам</button><span className="av-pill"><PenLine size={15} aria-hidden="true"/> Прогресс сохранён</span></header>
    <div className="av-card av-session-heading"><div><p className="av-kicker">{headline}</p><h3>{collection.title}</h3></div><div className="av-round"><strong>{answered}/{total}</strong><small>в раунде</small></div>
      {total>0&&<progress value={answered} max={total} aria-label="Прогресс раунда"/>}<Progress collection={collection}/></div>
    {feedback?<Feedback feedback={feedback} busy={busy} onContinue={onContinue}/>:
      session.question?<Question key={session.id+':'+session.revision+':'+session.question.id} question={session.question} busy={busy} onSubmit={onAnswer}/>:
      <div className="av-card av-finished"><BookOpen size={29} aria-hidden="true"/>
        <h3>{session.finished?'Набор пройден':'Раунд завершён'}</h3><p className="av-note">Результаты уже сохранены в личном кабинете.</p>
        <div className="av-actions">{session.canAdvance&&<button type="button" className="av-action" disabled={busy} onClick={()=>onAdvance('next')}>Следующий раунд <ArrowRight size={18}/></button>}
          {session.canReview&&<button type="button" className="av-action av-secondary" disabled={busy} onClick={()=>onAdvance('review')}><RefreshCw size={16}/> Повторить ошибки</button>}
          <button type="button" className="av-action av-secondary" disabled={busy} onClick={onBack}>К наборам</button></div>
      </div>}
  </div>;
}

function CollectionsForIdentity(){
  const [collections,setCollections]=useState([]),[truncated,setTruncated]=useState(false);
  const [view,setView]=useState(null),[feedback,setFeedback]=useState(null),[busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true),[error,setError]=useState('');
  const activeRequest=useRef(null),mounted=useRef(false);
  const active=controller=>mounted.current&&activeRequest.current===controller&&!controller.signal.aborted&&isAuthSessionCurrent();
  const run=async task=>{
    if(activeRequest.current)return;
    const controller=new AbortController();activeRequest.current=controller;setBusy(true);setError('');
    try{await task(controller);}
    catch(e){if(active(controller))setError(e.message||'Не удалось загрузить данные. Попробуйте ещё раз.');}
    finally{if(active(controller)){activeRequest.current=null;setBusy(false);}else if(activeRequest.current===controller)activeRequest.current=null;}
  };
  const loadList=()=>run(async controller=>{
    setLoading(true);
    try{
      const data=await apiFetch(PATH,{method:'GET',signal:controller.signal});
      if(!data?.success||!Array.isArray(data.collections)||!data.collections.every(validCollection))throw Error('Не удалось прочитать список наборов.');
      if(active(controller)){setCollections(data.collections);setTruncated(data.truncated===true);}
    }catch(e){if(active(controller))setCollections([]);throw e;}
    finally{if(active(controller))setLoading(false);}
  });
  const acceptView=(data,id,controller)=>{
    if(!data?.success||!validCollection(data.collection)||data.collection.id!==id||
      typeof data.session?.id!=='string'||!Number.isSafeInteger(data.session?.revision))throw Error('Сервер не подтвердил состояние тренировки.');
    if(active(controller)){
      setView(data);setFeedback(data.feedback||null);
      setCollections(old=>old.map(c=>c.id===id?data.collection:c));
    }
  };
  const start=id=>run(async controller=>acceptView(await post(id,'start',{},controller.signal),id,controller));
  const mutate=(action,body)=>{
    if(!view||feedback||busy)return;
    const id=view.collection.id;
    run(async controller=>{
      try{acceptView(await post(id,action,body,controller.signal),id,controller);}
      catch(e){
        // A second browser or the Telegram Mini App may have answered first.
        // Never repeat the stale answer automatically: fetch the current state.
        if(e.status!==409||!active(controller))throw e;
        try{
          acceptView(await post(id,'start',{},controller.signal),id,controller);
          if(active(controller))setError(e.data?.code==='stale_session'?'Тренировка обновлена: открыт актуальный вопрос.':(e.message||'Состояние тренировки обновлено.'));
        }catch(refreshError){
          if(active(controller)){setView(null);setFeedback(null);}
          throw refreshError;
        }
      }
    });
  };
  const back=()=>{if(busy)return;setView(null);setFeedback(null);loadList();};
  useEffect(()=>{
    mounted.current=true;loadList();
    return ()=>{mounted.current=false;activeRequest.current?.abort();activeRequest.current=null;};
  },[]);
  return <section className="av-root" aria-label="Назначенные слова" aria-busy={busy}>
    <div className="av-heading"><div><p className="av-kicker">Word Lab</p><h2>Мои наборы слов</h2><p className="av-note">Личные тренировки с сохранением результатов.</p></div>
      {!view&&<button type="button" className="av-action av-secondary" disabled={busy} aria-label="Обновить список" onClick={loadList}><RefreshCw size={17} aria-hidden="true"/>Обновить</button>}</div>
    {error&&<div role="alert" className="av-error">{error}</div>}
    {view?<SessionPanel view={view} feedback={feedback} busy={busy} onBack={back}
      onContinue={()=>setFeedback(null)}
      onAnswer={body=>mutate('answer',{sessionId:view.session.id,questionId:view.session.question.id,revision:view.session.revision,...body})}
      onAdvance={kind=>mutate('advance',{sessionId:view.session.id,revision:view.session.revision,kind})}/>:
      loading?<p role="status" className="av-note">Загружаем словарные наборы…</p>:
        <CollectionList collections={collections} truncated={truncated} busy={busy} onStart={start}/>}
  </section>;
}

// Remount synchronously on identity change. No client-supplied student ID is
// sent; the server derives it from the bound account session. apiFetch fences
// cross-tab changes, and unmount aborts/discards every old response.
export function AssignedVocabCollections({studentId}){
  if(!studentId)return null;
  return <CollectionsForIdentity key={studentId}/>;
}
