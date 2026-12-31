import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock3, Eye, Layers3, LoaderCircle, Pause, Play, Sparkles } from 'lucide-react';
import { LessonPreview } from '../LessonPreview.jsx';
import { PROGRESSIVE_STAGES, formatCooldown, progressiveInput, utf8Bytes, validateFinalLesson } from './progressiveLesson.js';
import './progressive-lesson.css';

export function ProgressiveLessonPanel({run,input,onDurationChange,onAccept,onExit,onDiscard}) {
  const {job,warning,corrupted,running,inFlight,cooldown,available}=run;
  const [consent,setConsent]=useState(false);
  const [preview,setPreview]=useState(false);
  const [previewOpened,setPreviewOpened]=useState(false);
  const [reviewed,setReviewed]=useState(false);
  const [accepting,setAccepting]=useState(false);
  const [localError,setLocalError]=useState('');
  const completed=job?.completed.length||0;
  const done=completed===4;
  const active=running||inFlight;
  const source=(job?.input.text ?? input.text).trim();
  const sourceWords=source?source.split(/\s+/u).length:0;
  const sourceNote=sourceWords>0&&<p className="creation-help progressive-source-note">
    {sourceWords<12?'Источник короче 12 слов. Для такого фрагмента лучше создать отдельный блок LEGO или добавить проверенный материал.':
      'Исходный текст сохранится без изменений. ИИ создаёт задания, лексику, цели и заметки. Сам текст может быть выше или ниже указанного CEFR — проверьте его.'}
  </p>;
  const finalLesson=useMemo(()=>{
    try{return job?.finalJsonText?validateFinalLesson(job.finalJsonText):null;}catch{return null;}
  },[job?.finalJsonText]);
  let inputError='';
  if(!job)try{progressiveInput(input);}catch(e){inputError=e.message;}
  useEffect(()=>{
    // Permission is for this exact input/run, never restored from storage.
    setConsent(false);setLocalError('');
  },[input.topic,input.context,input.text,input.level,input.format,input.durationMinutes,job?.id,available]);
  useEffect(()=>{setConsent(false);},[running]);
  useEffect(()=>{setPreview(false);setPreviewOpened(false);setReviewed(false);},[job?.id,job?.finalJsonText]);

  function startOrResume() {
    setLocalError('');
    try {
      if(job?run.resume(consent):run.start(input,consent))setConsent(false);
    } catch(e){setLocalError(e.message);}
  }
  async function accept() {
    if(!reviewed||!previewOpened||!finalLesson||accepting)return;
    setAccepting(true);setLocalError('');
    try{await onAccept(job);}catch(e){setLocalError(e.message||'Не удалось открыть черновик.');}
    finally{setAccepting(false);}
  }
  return <section className="progressive-lesson" aria-label="Поэтапный урок">
    <div className="progressive-heading"><span className="progressive-stamp"><Layers3 size={21}/></span>
      <div><h3>Четыре части одного урока</h3><p>Бесплатный Groq · обычно 3–4 минуты, при лимитах дольше. Между запросами около минуты.</p></div>
    </div>
    {!job && !corrupted && <div className="progressive-setup">
      <label htmlFor="progressive-duration">Длительность, мин.</label>
      <input id="progressive-duration" type="number" min="15" max="120" step="1" value={input.durationMinutes}
        onChange={e=>onDurationChange(e.target.value)} />
      <div className="progressive-limits" aria-label="Ограничения материала">
        <span data-over={utf8Bytes(input.topic.trim())>400 || input.topic.trim().length>200}>Тема: {utf8Bytes(input.topic.trim())}/400 байт</span>
        <span data-over={utf8Bytes(input.context.trim())>600}>Контекст: {utf8Bytes(input.context.trim())}/600 байт</span>
        <span data-over={utf8Bytes(input.text.trim())>2500}>Материал: {utf8Bytes(input.text.trim())}/2500 байт</span>
      </div>
      <p className="creation-help">Лимиты бесплатного режима считаются в байтах UTF-8. Для длинного исходника выберите фрагмент PDF или добавьте материал отдельными блоками LEGO. Полный режим требует подходящего провайдера.</p>
      {sourceNote}
    </div>}
    {job && <div className="progressive-source">
      <strong>{job.input.topic}</strong><span>{job.input.level} · {job.input.format==='live'?'Урок с учителем':'Домашняя работа'} · {job.input.durationMinutes} мин.</span>
      {(job.input.context||job.input.text)&&<details><summary>Исходные материалы этого запуска</summary>
        {job.input.context&&<p><b>Контекст:</b> {job.input.context}</p>}
        {job.input.text&&<p><b>Материал:</b> {job.input.text}</p>}
      </details>}
      <p>Параметры зафиксированы для всех четырёх частей.</p>
      {sourceNote}
    </div>}
    <div className="progressive-meter"><strong>Готово: {completed} из 4</strong>
      <span>{done?'На проверке':inFlight?'ИИ готовит этап':running?'В процессе':job?'На паузе':'Новый урок'}</span>
    </div>
    <div className="progressive-track" role="progressbar" aria-label="Готовые этапы" aria-valuemin={0} aria-valuemax={4} aria-valuenow={completed}>
      <div style={{width:completed*25+'%'}}/>
    </div>
    <ol className="progressive-stages">
      {PROGRESSIVE_STAGES.map((title,i)=>{
        const state=i<completed?'done':i===completed&&active?'current':'waiting';
        return <li key={title} data-state={state} aria-current={state==='current'?'step':undefined}>
          <span className="progressive-number">{state==='done'?<CheckCircle2 size={19}/>:String(i+1).padStart(2,'0')}</span>
          <div><strong>{title}</strong><small>{state==='done'?'Готово':state==='current'?(inFlight?'Создаём…':'Ждём лимит'):'Ожидает'}</small></div>
        </li>;
      })}
    </ol>
    {warning && <p className="creation-notice creation-error" role="alert">{warning}</p>}
    {job?.error && <p className="creation-notice creation-error" role="alert">{job.error} Готовые части остались в черновике. Автоматического повтора не будет.</p>}
    {localError && <p className="creation-notice creation-error" role="alert">{localError}</p>}
    {!available && !done && <p className="creation-notice" role="status">Бесплатный поэтапный Groq не подтверждён сервером. Продолжение недоступно; уже полученные части сохраняются.</p>}
    {job && !done && <p className="progressive-wait" role="status">
      {inFlight?<><LoaderCircle size={18} className="animate-spin"/> Запрос выполняется. {running?'Можно поставить на паузу после текущего этапа. Не закрывайте страницу до ответа.':'Дальнейшие запросы остановлены.'}</>:
        cooldown>0?<><Clock3 size={18}/> Следующий запрос не раньше чем через <b aria-label="Осталось до следующего этапа">{formatCooldown(cooldown)}</b>. {running?'Продолжим автоматически.':'Продолжение только вручную.'}</>:
        running?<><LoaderCircle size={18} className="animate-spin"/> Готовимся к следующему запросу…</>:<>Следующий этап можно запустить вручную.</>}
    </p>}
    {!job && !corrupted && cooldown>0 && <p className="progressive-wait"><Clock3 size={18}/> Бесплатный лимит: начнём не раньше чем через {formatCooldown(cooldown)}.</p>}
    {!done && !active && !corrupted && <>
      {!job && inputError && <p className="creation-help">{inputError}</p>}
      <label className="lego-ai-consent progressive-consent">
        <input type="checkbox" checked={consent} disabled={!available} onChange={e=>setConsent(e.target.checked)}/>
        {job?'Разрешаю возобновить оставшиеся этапы в Groq.':'Разрешаю отправить тему, контекст, материал и результаты предыдущих частей в Groq для четырёх этапов.'} Без отметки запросов не будет.
      </label>
      <p className="creation-help">Промежуточные части и параметры сохраняются в локальном черновике браузера. Полученные части не записываются в урок до проверки. После обновления страницы потребуется снова разрешить продолжение. И лучше не вводить личные данные учеников.</p>
    </>}
    {done && finalLesson && <div className="progressive-review" data-testid="progressive-review">
      <h3>Урок готов к проверке</h3><p>Ничего не заменено и не сохранено на сервере. Проверьте четыре страницы, формулировки и ключи.</p>
      <ul>{finalLesson.pages.map((page,i)=><li key={i}>{i+1}. {page.title||PROGRESSIVE_STAGES[i]} <span>{page.blocks.length} блок.</span></li>)}</ul>
      <button type="button" className="creation-secondary" onClick={()=>{setPreview(true);setPreviewOpened(true);}}><Eye size={18}/> Предпросмотр четырёх частей</button>
      <label className="lego-ai-consent"><input type="checkbox" checked={reviewed} disabled={!previewOpened} onChange={e=>setReviewed(e.target.checked)}/> Проверил содержание и ответы. Готов открыть черновик в конструкторе.</label>
      <button type="button" className="creation-primary" disabled={!previewOpened||!reviewed||accepting} onClick={accept}><CheckCircle2 size={18}/> Открыть проверенный черновик</button>
      {preview&&<LessonPreview lesson={finalLesson} allowTeacherView onClose={()=>setPreview(false)}/>}
    </div>}
    <div className="creation-actions progressive-actions">
      <button type="button" className="creation-secondary" disabled={inFlight||accepting} onClick={()=>{run.pause();onExit();}}>Закрыть {job?'с сохранением этапов':'редактор'}</button>
      {(job||corrupted) && !active && <button type="button" className="creation-secondary" disabled={accepting} onClick={onDiscard}>Удалить поэтапный черновик</button>}
      {active&&<button type="button" className="creation-secondary" onClick={run.pause} disabled={!running}><Pause size={17}/> {running?'Пауза':'Остановлено'}</button>}
      {!done&&!active&&!corrupted&&<button type="button" className="creation-primary" disabled={!available||!consent||(!job&&Boolean(inputError))}
        onClick={startOrResume}>{job?<Play size={16}/>:<Sparkles size={16}/>} {job?'Продолжить этапы':'Начать поэтапно'}</button>}
    </div>
  </section>;
}
