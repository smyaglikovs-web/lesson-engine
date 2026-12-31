import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, ChevronDown, Cpu, Edit3, Eye, Layers3, LoaderCircle, Minus, Plus, Server, Sparkles, X } from 'lucide-react';
import { apiFetch } from '../../utils/api.js';
import { BlockRenderer } from '../BlockRenderer.jsx';
import { EditableBlockCard } from './EditableBlockCard.jsx';
import { AI_BLOCK_TYPES, AI_OPERATIONS, SOURCE_LIMIT, LOCAL_SOURCE_LIMIT, aiType, aiLabel, canRevise, material, sourceForSelection,
  makeBuilderRequest, validateAiProposal, browserAiAvailability, runBrowserAi } from './builderAi.js';
import './builder-ai-design.css';

const actionIcons={generate:Sparkles,revise:Edit3,expand:Plus,shorten:Minus,append:Layers3};
function metric(block){
  const words=(block.text||block.prompt||block.explanation||block.question||'').trim().split(/\s+/).filter(Boolean).length;
  const collection=block.cards||block.pairs||block.sentences||block.items||block.options;
  if(Array.isArray(collection))return `${collection.length} элемент(ов)`;
  if(words)return `${words} слов`;
  return aiLabel(block.type);
}
function nativePreview(block,value,onChange){
  return <BlockRenderer block={block} value={value} onChange={onChange} isTeacher={true}/>;
}
export function BuilderAiModal({ target, lesson, page, onClose, onApply }) {
  const block=target.block;
  const dialog=useRef(null), body=useRef(null), requestRef=useRef(null), mounted=useRef(true);
  const isInsert=target.operation==='generate';
  const actions=isInsert?['generate']:canRevise(block?.type)?['revise','expand','shorten','append']:['append'];
  const [operation,setOperation]=useState(actions.includes(target.operation)?target.operation:actions[0]);
  const [targetType,setTargetType]=useState(isInsert?target.requestedType:target.operation==='append'?'multiple_choice':aiType(block?.type));
  const [instruction,setInstruction]=useState(isInsert?(lesson.topic||lesson.title||''):'');
  const [level,setLevel]=useState(lesson.level?.match(/[ABC][12]/)?.[0] || 'B1');
  const [source,setSource]=useState(isInsert?':none':':block');
  const [provider,setProvider]=useState('browser');
  const [browserStatus,setBrowserStatus]=useState('checking');
  const [serverStatus,setServerStatus]=useState(null);
  const [statusError,setStatusError]=useState('');
  const [allowHosted,setAllowHosted]=useState(false);
  const [busy,setBusy]=useState(false);
  const [progress,setProgress]=useState(null);
  const [error,setError]=useState('');
  const [result,setResult]=useState(null);
  const [reviewed,setReviewed]=useState(false);
  const [answers,setAnswers]=useState({});
  const [editing,setEditing]=useState({});
  const [beforeVisible,setBeforeVisible]=useState(false);
  const sourceText=sourceForSelection(lesson,page,source,block);
  const limit=provider==='browser'?LOCAL_SOURCE_LIMIT:SOURCE_LIMIT;
  const options=lesson.pages.flatMap(p=>(p.blocks||[]).filter(b=>b.type!=='teacher_notes' && b.id!==block?.id && material(b).trim())
    .map(b=>({id:b.id,title:`${p.title||'Страница'} · ${String(b.title||b.question||b.text||b.instruction||b.prompt||aiLabel(b.type)).slice(0,70)}`})));
  const editAction=['revise','expand','shorten'].includes(operation);
  const selectedType=editAction?aiType(block?.type):targetType;
  const serverLocal=Boolean(serverStatus?.local?.text);
  const serverHosted=Array.isArray(serverStatus?.providers)&&serverStatus.providers.some(p=>p.text);
  const localReady=['available','downloadable','downloading'].includes(browserStatus);
  const statusText=browserStatus==='available'?'Модель готова':browserStatus==='downloadable'||browserStatus==='downloading'?'Может потребоваться скачивание модели':browserStatus==='checking'?'Проверяем браузер…':'Не доступен в этом браузере';
  useEffect(()=>{
    mounted.current=true;
    const el=dialog.current;el.showModal();
    browserAiAvailability().then(value=>{if(mounted.current)setBrowserStatus(value);});
    apiFetch('/api/ai/status',{timeoutMs:10000}).then(value=>{if(mounted.current)setServerStatus(value);}).catch(()=>{if(mounted.current)setStatusError('Не удалось проверить настройки сервера.');});
    return ()=>{mounted.current=false;requestRef.current?.abort();el.close();};
  },[]);
  const close=()=>{requestRef.current?.abort();onClose();};
  const resetConsent=()=>setAllowHosted(false);
  function chooseAction(next){
    setOperation(next);setTargetType(next==='append'?'multiple_choice':aiType(block?.type));setInstruction('');setError('');resetConsent();
  }
  async function generate(){
    if(busy||requestRef.current)return;
    let request;
    try{request=makeBuilderRequest({operation,targetType:selectedType,original:block,sourceText,instruction,level,allowHosted,provider});}
    catch(e){setError(e.message);return;}
    const controller=new AbortController();requestRef.current=controller;
    setBusy(true);setError('');setProgress(null);resetConsent();
    try{
      const data=provider==='browser'
        ?await runBrowserAi(request,selectedType,{availability:browserStatus,signal:controller.signal,onProgress:setProgress})
        :await apiFetch('/api/ai/transform-block',{method:'POST',timeoutMs:65000,body:JSON.stringify(request)});
      if(!mounted.current||controller.signal.aborted)return;
      if(!data?.success)throw Error(data?.error||'ИИ не подготовил блок.');
      const blocks=validateAiProposal(data.newBlocks,selectedType,operation).map(b=>({...b,id:'preview-'+crypto.randomUUID()}));
      setResult({...data,blocks,operation,targetType:selectedType});setReviewed(false);setAnswers({});setEditing({});setBeforeVisible(false);
      requestAnimationFrame(()=>body.current?.scrollTo({top:0}));
    }catch(e){if(mounted.current&&!controller.signal.aborted)setError(e.message||'Не удалось создать вариант. Черновик не изменён.');}
    finally{if(requestRef.current===controller)requestRef.current=null;if(mounted.current){setBusy(false);setProgress(null);}}
  }
  function changeBlock(id,value){
    setResult(previous=>({...previous,blocks:previous.blocks.map(b=>b.id===id?value:b)}));
    setReviewed(false);setAnswers(previous=>({...previous,[id]:undefined}));
  }
  const validated=(()=>{try{return result?validateAiProposal(result.blocks,result.targetType,result.operation):null;}catch{return null;}})();
  function apply(placement){
    if(!reviewed)return;
    try{onApply(validateAiProposal(result.blocks,result.targetType,result.operation),placement);}
    catch(e){setError(e.message);}
  }
  return <dialog ref={dialog} onCancel={close} aria-label="Редактор с ИИ" className="lego-ai-modal">
    <div className="lego-ai-header">
      <div className="lego-ai-heading"><span className="lego-ai-sticker"><Sparkles size={23}/></span><div><span className="lego-ai-eyebrow">LEGO · Мастерская ИИ</span><h2>{result?'Проверьте вариант':AI_OPERATIONS[operation].label}</h2><p>{isInsert?`Новый блок на странице «${page.title||'Страница'}»`:`Блок ${target.index+1} · ${aiLabel(block.type)}`} · исходный урок не изменяется</p></div></div>
      <button type="button" className="lego-ai-icon" aria-label="Закрыть без изменений" onClick={close}><X size={21}/></button>
    </div>

    <div ref={body} className="lego-ai-body">
      {result ? <>
        <div className="lego-ai-result-info" role="status"><CheckCircle2 size={20}/><div><strong>Вариант готов, но не добавлен</strong><p>{result.provider==='browser'?'Локальный ИИ браузера':result.model||result.provider||'Настроенный сервер'}{result.isFallback?' · запасной бесплатный вариант':''}. Проверьте текст, вопросы и правильные ответы.</p></div></div>
        {block&&<div className="lego-ai-compare"><span><strong>Исходный</strong> · {metric(block)}</span><ArrowRight size={17}/><span><strong>Вариант</strong> · {result.blocks.map(metric).join(', ')}</span><button type="button" className="lego-ai-secondary" aria-expanded={beforeVisible} onClick={()=>setBeforeVisible(v=>!v)}>{beforeVisible?'Скрыть исходный':'Показать исходный'}</button></div>}
        {beforeVisible&&block&&<div className="lego-ai-review-card"><p className="lego-ai-eyebrow">Исходный блок · без изменений</p>{nativePreview(block,answers.original,value=>setAnswers(a=>({...a,original:value})))}</div>}
        {result.blocks.map((b,i)=>{
          let valid=true;try{validateAiProposal([b],result.targetType,result.operation==='append'?'append':result.operation);}catch{valid=false;}
          return <div key={b.id} className="lego-ai-review-card">
            <div className="lego-ai-review-head"><strong>Вариант {i+1} · {aiLabel(b.type)}</strong><button type="button" className="lego-ai-secondary" aria-pressed={Boolean(editing[b.id])} onClick={()=>setEditing(v=>({...v,[b.id]:!v[b.id]}))}>{editing[b.id]?<Eye size={16}/>:<Edit3 size={16}/>} {editing[b.id]?'Просмотр':'Править до вставки'}</button></div>
            {editing[b.id]||!valid?<EditableBlockCard block={b} onChange={value=>changeBlock(b.id,value)} lesson={lesson} pages={lesson.pages} sourceText={sourceText} extractLessonContext={()=>sourceText} lessonTitle={lesson.title} level={level}/>:nativePreview(b,answers[b.id],value=>setAnswers(a=>({...a,[b.id]:value})))}
            {!valid&&<p className="lego-ai-warning">Проверьте обязательные поля. Неполный вариант нельзя добавить.</p>}
          </div>;
        })}
        <label className="lego-ai-consent lego-ai-review-check"><input type="checkbox" checked={reviewed} disabled={!validated} onChange={e=>setReviewed(e.target.checked)}/> Я проверил текст, варианты и ключи этого результата.</label>
      </> : <fieldset disabled={busy} className="lego-ai-form">
        {!isInsert&&<div className="lego-ai-action-grid" role="group" aria-label="Действие ИИ">{actions.map(action=>{const Icon=actionIcons[action];return <button key={action} type="button" aria-pressed={operation===action} onClick={()=>chooseAction(action)}><Icon size={20}/><strong>{AI_OPERATIONS[action].label}</strong><small>{AI_OPERATIONS[action].detail}</small></button>;})}</div>}
        {!editAction&&<label className="lego-ai-label">Тип нового блока<select aria-label="Тип нового блока" value={targetType} onChange={e=>{setTargetType(e.target.value);resetConsent();}}>{AI_BLOCK_TYPES.map(([type,label])=><option key={type} value={type}>{label}</option>)}</select></label>}
        <div className="lego-ai-fields">
          <label className="lego-ai-label">Материал для ИИ<select value={source} onChange={e=>{setSource(e.target.value);resetConsent();}}>
            <option value=":none">Без исходного материала</option>{block&&<option value=":block">Только выбранный блок</option>}<option value=":page">Текущая страница</option><option value=":all">Весь урок (кроме заметок учителя)</option>
            {options.map(o=><option key={o.id} value={o.id}>{o.title}</option>)}
          </select></label>
          <label className="lego-ai-label">Уровень CEFR<select value={level} onChange={e=>{setLevel(e.target.value);resetConsent();}}>{['A1','A2','B1','B2','C1','C2'].map(l=><option key={l}>{l}</option>)}</select></label>
        </div>
        {sourceText&&<details className="lego-ai-source"><summary>Посмотреть, какой текст получит ИИ ({sourceText.length} знаков)</summary><pre>{sourceText}</pre></details>}
        {sourceText.length>limit&&<p className="lego-ai-warning">Материал превышает {limit.toLocaleString('ru-RU')} символов. Выберите более короткий материал: текст не будет обрезан автоматически.</p>}
        <label className="lego-ai-label">Инструкция {operation==='revise'?'':'(необязательно если есть материал)'}<textarea rows={3} maxLength={1200} value={instruction} onChange={e=>{setInstruction(e.target.value);resetConsent();}} placeholder={operation==='revise'?'Например: сделай правило яснее, не меняя смысл':'Например: At the café — make a short A2 vocabulary exercise'}/></label>
        {(operation==='expand'||operation==='shorten')&&<p className="lego-ai-tip">{AI_OPERATIONS[operation].detail}. Можно уточнить длину, число примеров и уровень.</p>}
        <section className="lego-ai-provider" aria-label="Где выполнить ИИ">
          <h3>Где выполнить ИИ</h3>
          <label className="lego-ai-provider-option"><input type="radio" name="lego-ai-provider" checked={provider==='browser'} onChange={()=>{setProvider('browser');resetConsent();}}/><Cpu size={21}/><span><strong>В браузере · локально</strong><small>{statusText}. Текст не отправляется на сервер; модель зависит от устройства, лучше работает с английским.</small></span></label>
          <label className="lego-ai-provider-option"><input type="radio" name="lego-ai-provider" checked={provider==='server'} onChange={()=>{setProvider('server');resetConsent();}}/><Server size={21}/><span><strong>Настроенный сервер</strong><small>{serverLocal?'Приватная модель настроена.':serverHosted?'Есть настроенный бесплатный провайдер.':statusError||'Без настроенного сервера генерация недоступна.'} Не происходит автоматического перехода к платным моделям.</small></span></label>
          {provider==='server'&&<label className="lego-ai-consent"><input type="checkbox" checked={allowHosted} onChange={e=>setAllowHosted(e.target.checked)}/> Разрешаю отправку указанного текста настроенному бесплатному облачному провайдеру для этого запроса. Без отметки — только приватный сервер.</label>}
        </section>
        {provider==='browser'&&!localReady&&browserStatus!=='checking'&&<p className="lego-ai-warning">Локальная модель недоступна. Выберите настроенный сервер или добавьте блок вручную, без ИИ.</p>}
        {busy&&<div role="status" className="lego-ai-busy"><LoaderCircle size={20} className="animate-spin"/>{progress!==null?`Скачивание локальной модели: ${progress}%`:'Готовим вариант. Урок остаётся без изменений.'}</div>}
      </fieldset>}
      {error&&<div role="alert" className="lego-ai-error">{error}</div>}
    </div>

    <div className="lego-ai-footer">
      {result?<><button type="button" className="lego-ai-secondary" onClick={()=>{setResult(null);setError('');setReviewed(false);}}><ArrowLeft size={17}/> Изменить запрос</button>
        <div className="lego-ai-footer-actions">
          {['revise','expand','shorten'].includes(result.operation)?<>
            <button type="button" className="lego-ai-secondary" disabled={!reviewed||!validated} onClick={()=>apply('after')}>Добавить рядом без замены</button>
            <button type="button" className="lego-ai-primary" disabled={!reviewed||!validated} onClick={()=>apply('replace')}>Заменить блок</button>
          </>:<button type="button" className="lego-ai-primary" disabled={!reviewed||!validated} onClick={()=>apply('insert')}><CheckCircle2 size={18}/>{isInsert?'Вставить в страницу':'Добавить после блока'}</button>}
        </div></>:<><button type="button" className="lego-ai-secondary" onClick={close}>{busy?'Закрыть без изменений':'Отмена'}</button>
        <button type="button" className="lego-ai-primary" disabled={busy||sourceText.trim().length>limit||(provider==='browser'&&!localReady)||(provider==='server'&&Boolean(serverStatus)&&!serverLocal&&(!serverHosted||!allowHosted))} onClick={generate}>{busy?<LoaderCircle size={18} className="animate-spin"/>:<Sparkles size={18}/>} Показать результат</button></>}
    </div>
  </dialog>;
}
