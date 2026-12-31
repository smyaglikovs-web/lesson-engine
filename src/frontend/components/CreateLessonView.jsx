import {layoutWarnings} from '../../lessonLayout.js';
import React, { useState, useRef, useEffect } from 'react';
import { Zap, FileText, LayoutGrid, Code2, Upload, X, Sparkles, Download, CheckCircle2, ArrowRight, LoaderCircle, RotateCcw, Clock3 } from 'lucide-react';
import { VisualBuilderView } from './VisualBuilderView.jsx';
import { restoreEditorDraft, importEditorLesson } from './builder/lessonDraft.js';
import { chooseStableLessonId, createStableLessonId, prepareBuilderSave } from './builder/builderSave.js';
import { newDraftSlot, readDraftSlots, readDraftMaterial, createDraftWriteGuard } from './builder/draftSlots.js';
import './builder/create-lesson-design.css';
import './builder/builder-ai-design.css';
import { compressAndUploadImage } from '../utils/youtube.js';
import { apiFetch } from '../utils/api.js';
import { useFeedback } from './ui/FeedbackProvider.jsx';
import { useProgressiveLesson } from './builder/useProgressiveLesson.js';
import { ProgressiveLessonPanel } from './builder/ProgressiveLessonPanel.jsx';
import { ScaffoldReviewPanel } from './builder/ScaffoldReviewPanel.jsx';
import { prepareScaffoldProposal, scaffoldFieldLimits } from './builder/scaffoldLesson.js';
import { topicRouteChoices,pdfFieldLimits,aiErrorMessage,actualProviderLabel,preparePdfDraft } from './builder/aiRouteChoices.js';

const DEFAULT_LESSON = {
  title: 'New Interactive Lesson',
  level: 'B1',
  topic: 'General English',
  description: 'Interactive lesson created with Lesson Engine.',
  pages: [
    {
      id: 'p1',
      title: 'Part 1: Introduction',
      blocks: [
        { id: 'b1', type: 'heading', level: 1, text: 'Welcome to the Lesson' },
        { id: 'b2', type: 'text', text: 'Read the story and complete the tasks below.' }
      ]
    }
  ]
};

export const CreateLessonView = (props) => {
  const {draftOwner,initialLesson}=props;
  const root=draftOwner&&'lesson-draft:'+draftOwner+':'+(initialLesson?.id||(initialLesson?'import:'+initialLesson.title:'new'));
  return <DraftSession key={root||'no-owner'} {...props} root={root}/>;
};

// A mounted editor has one immutable draft key (including its JSON backup
// and progressive checkpoint). Switching slots remounts it; hooks/timers
// cannot accidentally write the previous lesson into the new one.
function DraftSession({root,...props}) {
  const [inventory,setInventory]=useState(()=>readDraftSlots(root));
  const [selection,setSelection]=useState(()=>({key:inventory.slots[0]?.key||(inventory.unavailable?newDraftSlot(root,createStableLessonId()):root),mode:null}));
  const refresh=()=>setInventory(readDraftSlots(root));
  useEffect(()=>{
    const changed=e=>{if(!e.key||e.key===root||e.key.startsWith(root+':'))refresh();};
    window.addEventListener('storage',changed);
    return()=>window.removeEventListener('storage',changed);
  },[root]);
  const startNew=mode=>{refresh();setSelection({key:newDraftSlot(root,createStableLessonId()),mode});};
  const open=key=>{refresh();setSelection({key,mode:null});};
  return <CreateLessonEditor key={selection.key||'unsaved'} {...props} draftKey={selection.key}
    initialMode={selection.mode} otherDrafts={inventory.slots.filter(slot=>slot.key!==selection.key)}
    storageUnavailable={inventory.unavailable} onStartNew={startNew} onOpenDraft={open} onDraftChange={refresh}/>;
}

const CreateLessonEditor = ({ draftOwner, initialLesson, onSaveLesson, onCancel, draftKey, initialMode, otherDrafts, storageUnavailable, onStartNew, onOpenDraft, onDraftChange }) => {
  const { toast, confirm } = useFeedback();
  const mounted = useRef(true);
  const operation = useRef(false);
  const authored = useRef(Boolean(initialLesson));
  const jsonDirty = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const backupKey = draftKey && draftKey + ':before-json';
  const [draft, setDraft] = useState(() => readDraftMaterial(draftKey));
  const draftIdKey=draftKey&&draftKey+':id';
  const guardRef=useRef(null);if(!guardRef.current)guardRef.current=createDraftWriteGuard(draftKey);
  const stableId=useRef(null);
  if(!stableId.current){
    let stored=null;
    try{if(draft!==null&&draftIdKey)stored=localStorage.getItem(draftIdKey);}catch{}
    stableId.current=chooseStableLessonId(initialLesson?.id,stored);
  }
  const pendingDraft=useRef(null);
  const draftTimer=useRef(null);
  const [draftStatus, setDraftStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [jsonError, setJsonError] = useState('');
  const [previousGenerated, setPreviousGenerated] = useState(null);
  function flushDraft(showStatus=true) {
    clearTimeout(draftTimer.current);draftTimer.current=null;
    const pending=pendingDraft.current;
    if(!pending)return true;
    if(!draftKey)return false;
    try{
      const guard=guardRef.current;
      if(!guard.current()){if(showStatus&&mounted.current)setDraftStatus('Черновик изменён в другой вкладке или хранилище недоступно. Ваши правки остались в редакторе. Скачайте JSON или сохраните урок вручную.');return false;}
      // The backup and ID are separate from raw JSON; malformed JSON never
      // replaces the last editable canvas if backup storage fails.
      if(pending.kind==='json'&&!localStorage.getItem(backupKey))guard.write(backupKey,JSON.stringify(pending.backup));
      guard.write(draftIdKey,pending.id);
      guard.write(draftKey,typeof pending.value==='string'?pending.value:JSON.stringify(pending.value));
      if(pending.kind==='visual')guard.remove(backupKey);
      pendingDraft.current=null;
      if(showStatus&&mounted.current)setDraftStatus('Черновик сохранён на устройстве');
      return true;
    }catch{
      if(showStatus&&mounted.current)setDraftStatus('Не удалось сохранить черновик. Скачайте JSON или сохраните урок вручную.');
      return false;
    }
  }
  function storeDraft(value,kind='visual') {
    if(!draftKey||draft!==null||!mounted.current)return;
    pendingDraft.current={value,kind,id:stableId.current,backup:kind==='json'?latestLessonRef.current:null};
    clearTimeout(draftTimer.current);
    setDraftStatus('Сохраняем локальный черновик…');
    draftTimer.current=setTimeout(()=>flushDraft(),250);
  }
  useEffect(()=>{
    const flush=()=>flushDraft(false);
    const visibility=()=>{if(document.visibilityState==='hidden')flush();};
    const beforeUnload=e=>{if(!flushDraft(false)){e.preventDefault();e.returnValue='';}};
    window.addEventListener('pagehide',flush);window.addEventListener('beforeunload',beforeUnload);
    document.addEventListener('visibilitychange',visibility);
    return()=>{window.removeEventListener('pagehide',flush);window.removeEventListener('beforeunload',beforeUnload);document.removeEventListener('visibilitychange',visibility);flush();};
  },[draftKey]);
  function discardDraft(resetIdentity=false) {
    clearTimeout(draftTimer.current);pendingDraft.current=null;
    try{if(draftKey){
      const guard=guardRef.current;
      if(!guard.current()){
        if(mounted.current)setDraftStatus('Черновик изменён в другой вкладке или хранилище недоступно. Другой черновик не удалён.');return;
      }
      guard.remove(draftKey);guard.remove(backupKey);guard.remove(draftIdKey);
    }}catch{if(mounted.current)setDraftStatus('Не удалось удалить локальный черновик.');return;}
    if(mounted.current){
      if(resetIdentity&&!initialLesson?.id){
        stableId.current=createStableLessonId();
        applyVisual({...initialLesson||DEFAULT_LESSON,id:stableId.current},false);
      }
      setDraft(null);setDraftStatus('');onDraftChange();
    }
  }
  async function saveLesson(value) {
    if (operation.current) return;
    operation.current = true;
    setSaving(true);
    setErrorMsg('');
    try {
      flushDraft();
      const ready=prepareBuilderSave({...value,id:stableId.current},initialLesson);
      storeDraft(ready);flushDraft();
      if (await onSaveLesson(ready)) discardDraft();
      else if (mounted.current) setErrorMsg('Урок не сохранён. Материал остаётся в редакторе — попробуйте снова.');
    } catch (e) {
      if (mounted.current) { const message=e.message||'Ошибка сохранения. Материал остаётся в редакторе.'; setErrorMsg(message); toast.error(message); }
    } finally { operation.current = false; if (mounted.current) setSaving(false); }
  }
  function parseEditor(text) { return importEditorLesson(text, stableId.current, initialLesson); }
  const startingLesson = {...initialLesson||DEFAULT_LESSON,id:stableId.current};
  const [mode, setMode] = useState(initialMode||(initialLesson ? 'visual' : 'topic_ai'));
  const [builderSeedLesson, setBuilderSeedLesson] = useState(startingLesson);
  const latestLessonRef = useRef(startingLesson);
  const [jsonText, setJsonText] = useState(JSON.stringify(startingLesson, null, 2));
  function applyVisual(value, persist = true) {
    value={...value,id:stableId.current};
    latestLessonRef.current = value;
    setBuilderSeedLesson(value);
    const text = JSON.stringify(value, null, 2);
    setJsonText(text);
    jsonDirty.current = false;
    setJsonError('');
    if (persist) { authored.current = true; storeDraft(value); }
  }
  function restoreDraft() {
    let raw=draft;
    if(!guardRef.current.current()){
      const latest=readDraftMaterial(draftKey);
      if(latest===null||!guardRef.current.acceptLatest()){setDraftStatus('Черновик изменён в другой вкладке или недоступен. Старый снимок не заменяет новые данные.');return;}
      raw=latest;
      try{stableId.current=chooseStableLessonId(initialLesson?.id,localStorage.getItem(draftIdKey));}catch{}
    }
    setDraft(null);
    setDraftStatus('Локальный черновик восстановлен');
    authored.current = true;
    try {
      applyVisual(restoreEditorDraft(raw, stableId.current, initialLesson), false);
      setMode('visual');
    } catch (e) {
      try {
        const backup = backupKey && localStorage.getItem(backupKey);
        if (backup) {
          const value = restoreEditorDraft(backup, stableId.current, initialLesson);
          latestLessonRef.current = value;
          setBuilderSeedLesson(value);
        }
      } catch { /* The raw JSON is still recoverable. */ }
      setJsonText(raw);
      jsonDirty.current = true;
      setJsonError('Черновик открыт в JSON. ' + e.message);
      setMode('json');
    }
  }

  const [topicInput, setTopicInput] = useState('');
  const [topicLevel, setTopicLevel] = useState('B1');
  const [optionalSourceText, setOptionalSourceText] = useState('');
  const [topicContext,setTopicContext]=useState('');
  const [topicFormat, setTopicFormat] = useState('live');
  const [topicHosted,setTopicHosted]=useState(false);
  const [topicCfFallback,setTopicCfFallback]=useState(false);
  const resetTopicConsent=()=>{setTopicHosted(false);setTopicCfFallback(false);};
  const [scanHosted,setScanHosted]=useState(false);
  const [aiStatus,setAiStatus]=useState(null);
  const [aiStatusError,setAiStatusError]=useState(false);
  useEffect(()=>{
    let active=true;
    apiFetch('/api/ai/status',{timeoutMs:10000,cache:'no-store'}).then(value=>{if(active){setAiStatus(value);setAiStatusError(false);}}).catch(()=>{if(active)setAiStatusError(true);});
    return()=>{active=false;};
  },[]);
  const progressiveAvailable=Array.isArray(aiStatus?.providers)&&aiStatus.providers.some(p=>p.provider==='groq'&&p.progressiveLesson===true);
  const staged=useProgressiveLesson({storageKey:draftKey&&draftKey+':progressive-v1',
    cooldownKey:draftOwner&&'lesson-groq-cooldown:'+draftOwner,available:progressiveAvailable});
  const groqStarterConfigured=Array.isArray(aiStatus?.providers)&&aiStatus.providers.some(p=>p.provider==='groq'&&p.scaffold===true);
  const [generationKind,setGenerationKind]=useState(()=>staged.job||staged.corrupted?'progressive':'scaffold');
  const [scaffoldProposal,setScaffoldProposal]=useState(null);
  const scaffoldMode=generationKind==='scaffold';
  const topicRoute=topicRouteChoices(aiStatus,optionalSourceText,generationKind,topicHosted,topicCfFallback);
  const scaffoldLimits=scaffoldMode?scaffoldFieldLimits({topic:topicInput,context:topicContext,text:optionalSourceText}):null;
  const [topicDuration,setTopicDuration]=useState(45);
  const stagedActive=staged.running||staged.inFlight;
  const stagedMode=generationKind==='progressive';
  const progressiveSource={topic:topicInput,level:topicLevel,context:topicContext,text:optionalSourceText,format:topicFormat,durationMinutes:topicDuration};
  const topicProviderMessage=aiStatusError?'Не удалось проверить настройки ИИ. LEGO остаётся доступен.':!aiStatus?'Проверяем настройки бесплатных провайдеров…':scaffoldMode?(topicRoute.groqCompact?'Настроен бесплатный Groq для стартового плана.':'Groq для стартового плана не подтверждён.'):(topicRoute.localFull?'Доступна приватная модель полного урока.':topicRoute.otherFull?'Настроен бесплатный провайдер полного урока.':'Groq с текущим лимитом не создаёт полный урок за один запрос.');


  const [docText, setDocText] = useState('');
  const [docSelection,setDocSelection]=useState(null);
  const docTextRef=useRef(null);
  const [docImages, setDocImages] = useState([]);
  const [docTopic, setDocTopic] = useState('');
  const [docLevel, setDocLevel] = useState('C1');
  const [scanningDoc, setScanningDoc] = useState(false);
  const [readingFile, setReadingFile] = useState(false);
  const pdfInputRef = useRef(null);
  const activeDocText=docSelection===null?docText:docSelection;
  const pdfLimits=pdfFieldLimits({text:activeDocText,images:docImages,topic:docTopic});
  const pdfAiReady=groqStarterConfigured&&scanHosted&&docImages.length===0&&Boolean(activeDocText.trim())&&!pdfLimits.aiOver;
  const pdfManualReady=pdfLimits.hasMaterial&&!pdfLimits.manualOver;

  const [generating, setGenerating] = useState(false);
  const [banner, setBanner] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const busy = generating || scanningDoc || readingFile || saving;
  const busyText = saving ? 'Сохраняем урок…' : generating ? 'Создаём урок по теме…' : scanningDoc ? 'Готовим черновик материала…' : 'Читаем файл…';

  const handleModeSwitch = (nextMode) => {
    if (operation.current || stagedActive) return;
    if (draft!==null){onStartNew(nextMode);return;}
    if (mode === nextMode) return;
    flushDraft();
    if (mode === 'visual') setBuilderSeedLesson(latestLessonRef.current);
    if (mode === 'json' && jsonDirty.current) {
      try {
        applyVisual(restoreEditorDraft(jsonText, stableId.current, initialLesson));
      } catch (e) {
        setJsonError(e.message);
        toast.error('Проверьте JSON, прежде чем менять режим.');
        return;
      }
    }
    if (nextMode === 'json') {
      setJsonText(JSON.stringify(latestLessonRef.current, null, 2));
      jsonDirty.current = false;
      setJsonError('');
    }
    setErrorMsg('');resetTopicConsent();setScanHosted(false);
    setMode(nextMode);
  };
  async function openOtherDraft(key){
    if(operation.current||stagedActive||busy)return;
    // The current slot remains exactly where it is. Never leave failed
    // in-memory autosave or an unpersisted progressive checkpoint behind.
    if(!flushDraft()){
      setErrorMsg('Текущий черновик не сохранён на устройстве. Скачайте JSON или сохраните урок, прежде чем открывать другой.');return;
    }
    if(staged.job){
      try{if(JSON.stringify(staged.job)!==localStorage.getItem(draftKey+':progressive-v1'))throw Error();}
      catch{setErrorMsg('Этапы ещё не сохранены на устройстве. Не закрывайте их.');return;}
    }
    if((scaffoldProposal||topicInput||topicContext||optionalSourceText||docText||docImages.length)&&
      !await confirm({title:'Открыть другой черновик?',message:'Сохранённые блоки останутся на устройстве. Несохранённые поля темы, исходника и AI-предпросмотра будут закрыты.',confirmText:'Открыть черновик'}))return;
    if(mounted.current&&!operation.current&&flushDraft())onOpenDraft(key);
  }
  async function allowReplacement() {
    return !authored.current || await confirm({
      title: 'Заменить текущий черновик?',
      message: 'Новый результат заменит материал конструктора. Пока урок не сохранён, его опубликованная версия не изменится. Предыдущий черновик можно вернуть до выхода из редактора.',
      confirmText: 'Создать новый вариант'
    });
  }
  function acceptGenerated(data, message) {
    const value = parseEditor(data.jsonText);
    if (authored.current) setPreviousGenerated(latestLessonRef.current);
    applyVisual(value);
    setMode('visual');
    setBanner(message);
  }
  async function acceptScaffold(proposal) {
    if(operation.current||!proposal?.lesson||proposal!==scaffoldProposal)return;
    operation.current=true;
    try {
      if(!await allowReplacement()||!mounted.current)return;
      flushDraft();
      acceptGenerated({jsonText:JSON.stringify(proposal.lesson)},'Основа урока готова: текст, локальный голос устройства и одно задание. Добавляйте нужные блоки в LEGO.');
      setScaffoldProposal(null);
      flushDraft();
    } finally {operation.current=false;}
  }
  async function acceptStaged(checkpoint) {
    if (operation.current||stagedActive||!checkpoint?.finalJsonText) return;
    operation.current=true;
    try {
      if(!await allowReplacement()||!mounted.current)return;
      const current=staged.currentCheckpoint();
      if(current?.id!==checkpoint.id||current?.finalJsonText!==checkpoint.finalJsonText)throw Error('Поэтапный черновик изменился в другой вкладке. Проверьте его заново.');
      flushDraft();
      acceptGenerated({jsonText:checkpoint.finalJsonText},'Четыре части готовы. В конструкторе можно отредактировать и сохранить урок.');
      // Do not remove the independently recoverable stage checkpoint until
      // the accepted visual draft is safely persisted on this device.
      flushDraft();
      if(!pendingDraft.current)staged.discard();
    } finally {operation.current=false;}
  }
  async function discardStaged() {
    if(stagedActive)return;
    if(await confirm({title:'Удалить поэтапный черновик?',message:'Полученные части и параметры этого запуска будут удалены с устройства. Текущий урок и обычный черновик останутся без изменений.',confirmText:'Удалить этапы',danger:true}))staged.discard();
  }
  async function undoGeneration() {
    if (!previousGenerated || operation.current || stagedActive) return;
    if (!await confirm({ title: 'Вернуть предыдущий вариант?', message: 'Текущие изменения нового варианта будут заменены предыдущим черновиком.', confirmText: 'Вернуть' })) return;
    const value = previousGenerated;
    setPreviousGenerated(null);
    applyVisual(value);
    setMode('visual');
    setBanner('Предыдущий черновик восстановлен.');
  }
  function changeJson(text) {
    setJsonText(text);
    jsonDirty.current = true;
    authored.current = true;
    setJsonError('');
    storeDraft(text, 'json');
  }
  async function readJsonFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || operation.current) return;
    operation.current = true;
    try {
      if (authored.current && !await confirm({ title: 'Загрузить JSON вместо текущего материала?', message: 'Сначала проверим файл. Если в нём ошибки, текущий черновик останется без изменений.', confirmText: 'Загрузить JSON' })) return;
      if (!mounted.current) return;
      setReadingFile(true);
      const text = await file.text();
      if (!mounted.current) return;
      parseEditor(text); // Never replace a draft with an invalid imported file.
      if (authored.current) setPreviousGenerated(latestLessonRef.current);
      changeJson(text);
      setBanner('JSON загружен. Проверьте и откройте в конструкторе.');
    } catch (e) { if (mounted.current) setJsonError('Файл не импортирован. ' + (e.message || 'Не удалось прочитать файл.')); }
    finally { operation.current = false; if (mounted.current) setReadingFile(false); }
  }
  async function leaveEditor(){
    if(!flushDraft()&&!await confirm({title:'Выйти без сохранения текущих правок?',message:'Локальный черновик не сохранился. Можно остаться и скачать JSON или сохранить урок вручную.',confirmText:'Выйти без сохранения',danger:true}))return;
    onCancel();
  }
  function downloadDraft(text){
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = 'lesson-draft.json'; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function exportJson(){downloadDraft(jsonText);}
  async function restoreValidJson() {
    if (!await confirm({ title: 'Вернуть последнюю версию конструктора?', message: 'Текущий текст JSON будет заменён. Можно сначала скачать черновик.', confirmText: 'Вернуть версию' })) return;
    applyVisual(latestLessonRef.current);
  }

  const handleGenerateFromTopic = async () => {
    if (!topicInput.trim()) {
      setErrorMsg('Пожалуйста, введите тему урока (например: Job Interview или Ordering Food).');
      return;
    }

    if (operation.current) return;
    if(scaffoldMode&&scaffoldLimits.over){
      setErrorMsg(scaffoldLimits.error);
      return;
    }
    if(!topicRoute.ready){
      setErrorMsg(scaffoldMode?'Для стартового плана нужен настроенный бесплатный Groq или отдельно разрешённый бесплатный резерв Cloudflare только по теме. Проверьте согласие.':'Для полного урока нужен подходящий приватный или бесплатный провайдер. Текущий лимит Groq может быть недостаточен; резерв Cloudflare разрешается отдельно.');
      return;
    }
    operation.current = true;
    // Compact mode previews the result before requesting a replacement.
    if (!scaffoldMode&&!await allowReplacement()) { operation.current = false; return; }
    if (!mounted.current) { operation.current = false; return; }
    const allowHosted=topicHosted,allowCloudflareFallback=topicRoute.cfConsent;resetTopicConsent();flushDraft();
    setGenerating(true);
    setBanner('');
    setErrorMsg('');

    try {
      const data = await apiFetch('/api/ai/generate', {
        method: 'POST',
        timeoutMs: 65000,
        body: JSON.stringify({
          topic: topicInput.trim(),
          level: topicLevel,
          text: scaffoldMode&&optionalSourceText.trim()?optionalSourceText:optionalSourceText.trim(),
          ...(scaffoldMode?{mode:'scaffold',durationMinutes:Number(topicDuration)}:{sourceText:optionalSourceText.trim()}),
          context: topicContext.trim(),
          format: topicFormat, allowHosted, allowCloudflareFallback
        })
      });

      if (!mounted.current) return;
      if (data?.success && data.jsonText) {
        if(scaffoldMode){setScaffoldProposal(prepareScaffoldProposal(data,{allowCloudflareFallback}));setBanner('Основа готова.'+(actualProviderLabel(data)?' Провайдер: '+actualProviderLabel(data)+'.':'')+' Проверьте текст и пример упражнения, затем откройте в LEGO.');}
        else acceptGenerated(data, `Черновик «${topicInput.trim()}» готов.${actualProviderLabel(data)?' Провайдер: '+actualProviderLabel(data)+'.':''} Проверьте задания перед сохранением.`);
      } else setErrorMsg(data?.error || 'Ошибка генерации. Попробуйте ещё раз.');
    } catch (e) {
      if (mounted.current) setErrorMsg(aiErrorMessage(e,'Ошибка соединения с AI сервисом.'));
    } finally {
      operation.current = false;
      if (mounted.current) setGenerating(false);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || operation.current) return;
    operation.current = true;
    setReadingFile(true);
    setScanHosted(false);setDocSelection(null);
    setBanner('');
    setErrorMsg('');

    const name = file.name.toLowerCase();
    try {
      if (file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/.test(name)) {
        const compressed = await compressAndUploadImage(file, 1024, 0.75);
        if (!mounted.current) return;
        setDocImages(prev => [...prev, compressed]);
        setBanner(`Фото ${file.name} прикреплено как исходник. Автоматическое OCR пока не подтверждено.`);
      } else if (name.endsWith('.pdf') || file.type === 'application/pdf') {
        // The local parser is lazy-loaded only when a PDF is selected.
        const { readPdfForImport } = await import('../utils/pdfImport.js');
        const { text: extracted, images: photos } = await readPdfForImport(file);
        if (!mounted.current) return;
        if (!photos.length) {
          setDocText(extracted);
          setDocImages([]);
          setBanner(`Текст из ${file.name} извлечён. Проверьте его перед генерацией.`);
        } else {
          setDocImages(photos);
          setDocText(extracted);
          setBanner(`Первые ${photos.length} страниц подготовлены как исходные изображения (до 6 страниц за раз), без автоматического OCR.`);
        }
      } else if (/\.(txt|json)$/.test(name) || file.type.startsWith('text/')) {
        const text = await file.text();
        if (!mounted.current) return;
        setDocText(text);
        setDocImages([]);
        setBanner(`Текст ${file.name} загружен.`);
      } else {
        throw new Error('Поддерживаются PDF, PNG, JPG, WEBP, TXT и JSON. Для DOCX вставьте текст или экспортируйте в PDF.');
      }
      // A file name can contain personal details. Topic is separately authored by the teacher.
    } catch (err) {
      if (mounted.current) setErrorMsg('Не удалось прочитать файл: ' + err.message);
    } finally {
      operation.current = false;
      if (mounted.current) setReadingFile(false);
    }
  };

  const handleRemoveImage = (idx) => {
    setDocImages(prev => prev.filter((_, i) => i !== idx));setScanHosted(false);setDocSelection(null);
    if (docImages.length === 1 && docText.startsWith('[Сканированный PDF:')) setDocText('');
  };

  const selectDocFragment=()=>{
    const field=docTextRef.current,start=field?.selectionStart??0,end=field?.selectionEnd??0;
    if(end<=start||!docText.slice(start,end).trim()){setErrorMsg('Выделите нужный текст в поле исходника, затем нажмите кнопку выделения.');return;}
    setDocSelection(docText.slice(start,end));setScanHosted(false);setErrorMsg('');
  };
  const handleScanDocument = async (pdfMode) => {
    const manual=pdfMode==='pdf_source_only';
    if (!pdfLimits.hasMaterial) {setErrorMsg('Вставьте текст из учебника или загрузите PDF / фото страниц.');return;}
    if(manual?!pdfManualReady:!pdfAiReady){
      setErrorMsg(manual?'Исходник слишком велик. Выберите меньший фрагмент или несколько страниц.':'Для AI нужен короткий текст без сканов, настроенный бесплатный Groq и ваше согласие. Исходник можно добавить без ИИ.');return;
    }
    if (operation.current) return;
    operation.current = true;
    if (!await allowReplacement()) { operation.current = false; return; }
    if (!mounted.current) { operation.current = false; return; }
    const allowHosted=!manual&&scanHosted;setScanHosted(false);flushDraft();
    setScanningDoc(true);
    setBanner('');
    setErrorMsg('');

    try {
      const data = await apiFetch('/api/ai/scan-doc', {
        method: 'POST',
        timeoutMs: 65000,
        body: JSON.stringify({
          mode:pdfMode,text:activeDocText,
          images: docImages,
          topic: docTopic.trim() || 'Scanned Practice Lesson',
          level: docLevel, allowHosted
        })
      });

      if (!mounted.current) return;
      if (data?.success && data.jsonText) {const checked=preparePdfDraft(data,{mode:pdfMode,text:activeDocText,images:docImages});acceptGenerated(checked,manual?'Исходник добавлен без ИИ. Добавляйте нужные LEGO-блоки вручную.':'Текст сохранён дословно. Проверьте предложенное открытое задание; ключи не создавались.');}
      else setErrorMsg(data?.error || 'Ошибка распознавания документа.');
    } catch (e) {
      if (mounted.current) setErrorMsg(aiErrorMessage(e,'Ошибка соединения при импорте материала.'));
    } finally {
      operation.current = false;
      if (mounted.current) setScanningDoc(false);
    }
  };

  const tabs = [
    { id: 'topic_ai', label: 'Быстрая AI тема', icon: Zap, note: 'Тема и уровень', tone: 'violet' },
    { id: 'scan_pdf', label: 'PDF / Учебник', icon: FileText, note: 'Ваш материал', tone: 'peach' },
    { id: 'visual', label: 'Lego Конструктор', icon: LayoutGrid, note: 'Соберите из блоков', tone: 'lime' },
    { id: 'json', label: 'JSON', icon: Code2, note: 'Импорт и экспорт', tone: 'coral' }
  ];

  return (
    <div className="lesson-creation max-w-6xl mx-auto w-full min-w-0">
      <div className="creation-mode-heading">
        <div><span className="creation-kicker">Paper Studio / Уроки</span><h2>{initialLesson ? 'Редактирование урока' : 'Создание урока'}</h2></div>
        <span className="creation-mode-note">Выберите способ работы</span>
      </div>
      {draft!==null && <div className="creation-notice creation-draft" role="status">
        <div><strong>Есть локальный черновик</strong><p>Продолжите его или создайте {initialLesson?'другой вариант':'новый урок'}. Прежний черновик останется на этом устройстве.</p></div>
        <button type="button" className="creation-primary" onClick={restoreDraft}>Восстановить</button>
        {draftStatus.startsWith('Черновик изменён')&&<button type="button" className="creation-secondary" onClick={()=>downloadDraft(draft)}>Скачать снимок JSON</button>}
        <button type="button" className="creation-secondary" onClick={()=>onStartNew(initialLesson?'visual':'topic_ai')}>{initialLesson?'Начать с сохранённой версии':'Новый урок'}</button>
        <button type="button" className="creation-secondary creation-draft-delete" onClick={async () => {
          if (await confirm({ title: 'Удалить локальный черновик?', message: 'Восстановить несохранённые изменения после удаления не получится.', confirmText: 'Удалить', danger: true })) discardDraft(true);
        }}>Удалить черновик</button>
      </div>}
      {otherDrafts.length>0&&<details className="creation-notice creation-draft-shelf">
        <summary>Другие локальные черновики ({otherDrafts.length})</summary>
        <p>Они сохранены на этом устройстве; их можно открыть позже.</p>
        {otherDrafts.map(slot=><div className="creation-draft-row" key={slot.key}>
          <span>{slot.title}</span><button type="button" className="creation-secondary" disabled={busy||stagedActive} onClick={()=>openOtherDraft(slot.key)}>Открыть черновик</button>
        </div>)}
      </details>}
      {storageUnavailable&&<p role="alert" className="creation-notice creation-error">Хранилище устройства недоступно. Прежние черновики не удалены. Скачивайте JSON или сохраняйте урок вручную.</p>}
      {(draftStatus || busy) && <div role="status" aria-live="polite" className="creation-status">
        {busy ? <><LoaderCircle size={16} className="animate-spin" aria-hidden="true"/>{busyText}</> : <>{!draftStatus.startsWith('Черновик сохранён')&&!draftStatus.startsWith('Локальный черновик восстановлен')?null:<CheckCircle2 size={16} aria-hidden="true"/>}{draftStatus}</>}
      </div>}
      <fieldset disabled={busy} aria-busy={busy} className="min-w-0 space-y-4">
        <div className="creation-modes" role="group" aria-label="Способ создания урока">
          {tabs.map(tab => {
            const Icon = tab.icon;
            const active = draft===null&&mode === tab.id;
            return <button key={tab.id} type="button" data-tone={tab.tone} aria-label={tab.label} aria-pressed={active}
              disabled={stagedActive&&mode!==tab.id} onClick={() => handleModeSwitch(tab.id)} className="creation-mode">
              <span className="creation-mode-icon"><Icon size={20} aria-hidden="true"/></span>
              <span><strong>{tab.label}</strong><small>{tab.note}</small></span>
              {active && <CheckCircle2 className="creation-mode-check" size={17} aria-hidden="true"/>}
            </button>;
          })}
        </div>
      </fieldset>
      {draft!==null&&errorMsg&&<p role="alert" className="creation-notice creation-error">{errorMsg}</p>}
      {draft===null&&<fieldset disabled={busy} aria-busy={busy} className="min-w-0 space-y-4">
      {builderSeedLesson?.pages && layoutWarnings(builderSeedLesson).length>0 && (
        <p role="status" className="p-3 text-sm text-amber-900 bg-amber-50 rounded-xl">
          Не удалось определить границы таблицы. Сохранён исходный текст. Проверьте страницу и блок · {layoutWarnings(builderSeedLesson).join(', ')}
        </p>
      )}
      {banner && (
        <div className="creation-notice creation-success" role="status">
          <CheckCircle2 size={19} aria-hidden="true"/><span>{banner}</span>
          <button type="button" onClick={() => setBanner('')} aria-label="Закрыть сообщение" className="creation-notice-close"><X size={18}/></button>
        </div>
      )}

      {errorMsg && (
        <div className="creation-notice creation-error" role="alert">
          <span>{errorMsg}</span><button type="button" onClick={() => setErrorMsg('')} aria-label="Закрыть ошибку" className="creation-notice-close"><X size={18}/></button>
        </div>
      )}

      {(staged.job||staged.corrupted)&&mode!=='topic_ai'&&<div className="creation-notice">
        <Clock3 size={18} aria-hidden="true"/> <span>На устройстве есть отдельный поэтапный черновик{staged.job?' · '+staged.job.completed.length+' из 4 частей':''}.</span>
        <button type="button" className="creation-secondary" onClick={()=>{setGenerationKind('progressive');handleModeSwitch('topic_ai');}}>Открыть этапы</button>
      </div>}

      {previousGenerated && <button type="button" className="creation-secondary" disabled={stagedActive} onClick={undoGeneration}><RotateCcw size={15}/> Вернуть предыдущий урок</button>}

      {mode === 'topic_ai' && (
        <div className="creation-sheet max-w-3xl mx-auto space-y-6" data-tone="violet">
          <div className="creation-sheet-heading pb-4">
            <div className="flex items-center gap-2.5 mb-1">
              <div className="creation-sheet-icon">
                <Sparkles className="w-5 h-5" />
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                {scaffoldMode?'Основа урока по теме':'Генерация урока по теме'}
              </h2>
            </div>
            <p className="text-slate-500 text-xs leading-relaxed">
              {scaffoldMode?'Один запрос: план страниц, основной текст, сценарий аудио и одно пробное задание. Остальные блоки добавьте в LEGO по своему выбору.':'ИИ подготовит более полный черновик; всё можно отредактировать в конструкторе.'}
            </p>
          </div>

          <div className="progressive-mode-switch scaffold-mode-switch" role="group" aria-label="Способ AI генерации">
            <button type="button" aria-pressed={scaffoldMode} disabled={stagedActive} className="scaffold-choice"
              onClick={()=>{setGenerationKind('scaffold');resetTopicConsent();}}><strong>Стартовый план</strong><small>Рекомендуем · 1 запрос, дальше LEGO</small></button>
            <button type="button" aria-pressed={generationKind==='single'} disabled={stagedActive}
              onClick={()=>{setGenerationKind('single');resetTopicConsent();}}><strong>Обычная генерация</strong><small>Полный урок · нужен достаточный лимит</small></button>
            <button type="button" aria-pressed={stagedMode} disabled={stagedActive}
              onClick={()=>{setGenerationKind('progressive');resetTopicConsent();}}><strong>Поэтапно · бесплатный Groq</strong>
              <small>{staged.job?staged.job.completed.length+' из 4 частей · продолжить':progressiveAvailable?'Эксперимент · 4 части, паузы':'Эксперимент · не настроен'}</small></button>
          </div>

          {(!stagedMode||(!staged.job&&!staged.corrupted))&&<fieldset className="space-y-4 min-w-0" disabled={stagedActive}>
            <div>
              <label htmlFor="creation-topic" className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                Тема урока (Topic) *
              </label>
              <input id="creation-topic"
                type="text"
                value={topicInput}
                aria-describedby={scaffoldMode?'scaffold-topic-limit':undefined}
                aria-invalid={scaffoldMode&&scaffoldLimits.topic.over?true:undefined}
                onChange={e => {setTopicInput(e.target.value);resetTopicConsent();}}
                placeholder="например: Twenty One Pilots, Job Interview, Travel in Rome..."
                className="w-full px-4 py-3 bg-slate-50 border border-slate-300 focus:bg-white focus:border-indigo-600 rounded-2xl text-sm font-bold text-slate-900 outline-none transition"
              />
              {scaffoldMode&&<p className="creation-help">Если тема — конкретная книга, альбом, фильм или человек, укажите точное название, автора и тип произведения; при неоднозначности добавьте краткий контекст или исходник.</p>}
              {scaffoldMode&&<p id="scaffold-topic-limit" className={`creation-help ${scaffoldLimits.topic.over?'text-rose-700 font-semibold':''}`} aria-live="polite">
                {scaffoldLimits.topic.chars}/200 знаков · {scaffoldLimits.topic.bytes}/400 байт UTF-8 {scaffoldLimits.topic.over?'· превышен лимит':''}
              </p>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="creation-topic-level" className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                  Уровень CEFR
                </label>
                <select id="creation-topic-level"
                  value={topicLevel}
                  onChange={e => {setTopicLevel(e.target.value);resetTopicConsent();}}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-300 focus:bg-white focus:border-indigo-600 rounded-2xl text-xs font-bold text-slate-900 outline-none cursor-pointer"
                >
                  <option>A1</option><option>A2</option><option>B1</option><option>B2</option><option>C1</option><option>C2</option>
                </select>
              </div>

              <div>
                <label htmlFor="creation-format" className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                  Формат
                </label>
                <select id="creation-format"
                  value={topicFormat}
                  onChange={e => {setTopicFormat(e.target.value);resetTopicConsent();}}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-300 focus:bg-white focus:border-indigo-600 rounded-2xl text-xs font-bold text-slate-900 outline-none cursor-pointer"
                >
                  <option value="live">Урок с учителем (Live)</option>
                  <option value="homework">Домашнее задание (ДЗ)</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="creation-context" className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">Контекст занятия (необязательно)</label>
              <textarea id="creation-context" rows="2" maxLength={scaffoldMode?undefined:5000} value={topicContext}
                aria-describedby={scaffoldMode?'scaffold-context-limit':undefined} aria-invalid={scaffoldMode&&scaffoldLimits.context.over?true:undefined}
                onChange={e=>{setTopicContext(e.target.value);resetTopicConsent();}}
                placeholder="Например: взрослый ученик, поездка в Лондон, больше разговорной практики"
                className="w-full p-3 border rounded-xl text-sm" />
              {scaffoldMode?<p id="scaffold-context-limit" className={`creation-help ${scaffoldLimits.context.over?'text-rose-700 font-semibold':''}`} aria-live="polite">Цель, аудитория и предпочтения занятия · {scaffoldLimits.context.bytes}/600 байт UTF-8 {scaffoldLimits.context.over?'· превышен лимит':''}</p>:
                <p className="creation-help">Цель, аудитория и предпочтения занятия · до 5 000 знаков</p>}
            </div>

            <div>
              <label htmlFor="creation-source" className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                Дополнительный текст или статья (Необязательно)
              </label>
              <textarea id="creation-source"
                rows="4" maxLength={scaffoldMode?undefined:12000}
                aria-describedby={scaffoldMode?'scaffold-source-limit':undefined} aria-invalid={scaffoldMode&&scaffoldLimits.text.over?true:undefined}
                value={optionalSourceText}
                onChange={e => {setOptionalSourceText(e.target.value);resetTopicConsent();}}
                placeholder="Если у вас уже есть конкретный текст или транскрипт, вставьте его сюда..."
                className="w-full p-4 bg-slate-50 border border-slate-300 focus:bg-white focus:border-indigo-600 rounded-2xl text-xs font-sans text-slate-800 outline-none leading-relaxed"
              />
              {scaffoldMode&&<p id="scaffold-source-limit" className={`creation-help ${scaffoldLimits.text.over?'text-rose-700 font-semibold':''}`} aria-live="polite">{scaffoldLimits.text.bytes}/2500 байт UTF-8. Исходный текст сохраняется без обрезки. {scaffoldLimits.text.over?'Превышен лимит.':''}</p>}
            </div>
            {scaffoldMode&&scaffoldLimits.over&&<p role="status" className="creation-notice creation-error">{scaffoldLimits.error}</p>}
          </fieldset>}

          {stagedMode?<ProgressiveLessonPanel run={staged} input={progressiveSource} onDurationChange={setTopicDuration}
            onAccept={acceptStaged} onDiscard={discardStaged} onExit={leaveEditor}/>:<>
          <div className="lego-ai-provider">
            <p className="creation-help">{topicProviderMessage} Доступность проверяется при запросе.</p>
            {topicRoute.cap!==null&&<p className="creation-help">Лимит Groq: до <b>{scaffoldMode?Math.min(850,topicRoute.cap):topicRoute.cap}</b> выходных токенов на запрос (настройка, не остаток квоты).</p>}
            {topicRoute.hostedAvailable&&<label className="lego-ai-consent"><input type="checkbox" checked={topicHosted} onChange={e=>{setTopicHosted(e.target.checked);if(!e.target.checked)setTopicCfFallback(false);}}/>
              {scaffoldMode?'Разрешаю отправить тему, контекст и дополнительный материал настроенному бесплатному Groq для одного запроса. Аудио в облаке не создаётся.':'Разрешаю обращение к настроенному бесплатному облачному провайдеру с достаточным лимитом для этого запроса. Без отметки — только приватный сервер.'}</label>}
            {topicRoute.cfAllowed&&<label className="lego-ai-consent"><input type="checkbox" checked={topicCfFallback} disabled={!topicHosted} onChange={e=>setTopicCfFallback(e.target.checked)}/>
              {scaffoldMode?'Если Groq не даст результат, дополнительно разрешаю один запрос к Cloudflare Workers Free.':'Дополнительно разрешаю один запрос к Cloudflare Workers Free для полного урока.'} Только для общей темы без личных данных и исходного материала. Без платных моделей.</label>}
            {topicRoute.cfAllowed&&<p className="creation-help">Резерв расходует общую бесплатную квоту 10 000 нейронов в день (не токенов), без гарантии результата. Не включайте данные учеников.</p>}
            {topicRoute.sourceProvided&&<p className="creation-help">С исходным текстом резерв Cloudflare отключён: материал не передаётся другому облачному провайдеру автоматически.</p>}
            {!topicRoute.ready&&<p className="creation-help">{scaffoldMode?'Выберите согласие для доступного маршрута или откройте LEGO вручную.':'Для полного урока нужен подходящий провайдер. Попробуйте стартовый план или ручной LEGO.'}</p>}
          </div>
          <div className="creation-actions">
            <button
              type="button"
              onClick={leaveEditor}
              className="creation-secondary"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={generating || !topicInput.trim() || !topicRoute.ready || (scaffoldMode&&scaffoldLimits.over)}
              onClick={handleGenerateFromTopic}
              className="creation-primary"
            >
              <Sparkles className="w-4 h-4" />
              <span>{scaffoldMode?(generating?'Готовим основу…':'Создать основу урока'):(generating?'AI создаёт урок...':'Сгенерировать урок')}</span>
            </button>
          </div>
          {scaffoldMode&&scaffoldProposal&&<ScaffoldReviewPanel key={scaffoldProposal.reviewId} proposal={scaffoldProposal} onAccept={acceptScaffold} onDiscard={()=>setScaffoldProposal(null)}/>}
          </>}
        </div>
      )}

      {mode === 'scan_pdf' && (
        <div className="creation-sheet max-w-3xl mx-auto space-y-6" data-tone="peach">
          <div className="creation-sheet-heading pb-4">
            <div className="flex items-center gap-2.5 mb-1">
              <div className="creation-sheet-icon">
                <FileText className="w-5 h-5" />
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                PDF / Фото Учебника в Урок
              </h2>
            </div>
            <p className="text-slate-500 text-xs leading-relaxed">
              Текст из PDF сохраняется дословно. Бесплатный ИИ предложит одно открытое задание без ключей. Сканы можно добавить как исходник без ИИ и самостоятельно собрать LEGO-задания.
            </p>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="creation-doc-topic" className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                  Название учебника / Теста
                </label>
                <input id="creation-doc-topic"
                  type="text"
                  value={docTopic}
                  onChange={e => {setDocTopic(e.target.value);setScanHosted(false);}}
                  placeholder="например: Test 35: Advanced Vocabulary"
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-300 focus:bg-white rounded-2xl text-xs font-bold text-slate-900 outline-none"
                />
              </div>

              <div>
                <label htmlFor="creation-doc-level" className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                  Уровень
                </label>
                <select id="creation-doc-level"
                  value={docLevel}
                  onChange={e => {setDocLevel(e.target.value);setScanHosted(false);}}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-300 focus:bg-white rounded-2xl text-xs font-bold text-slate-900 outline-none cursor-pointer"
                >
                  <option>A1</option><option>A2</option><option>B1</option><option>B2</option><option>C1</option><option>C2</option>
                </select>
              </div>
            </div>

            {docImages.length > 0 && (
              <div className="p-3 bg-indigo-50/70 border border-indigo-100 rounded-2xl space-y-2">
                <span className="text-[10px] font-extrabold text-indigo-900 uppercase tracking-wider block">
                  Прикреплённые исходные изображения ({docImages.length}):
                </span>
                <div className="flex flex-wrap gap-2">
                  {docImages.map((imgB64, imgIdx) => (
                    <div key={imgIdx} className="relative group w-16 h-20 rounded-xl overflow-hidden border border-indigo-200 shadow-2xs">
                      <img src={imgB64} alt={`Скан страницы ${imgIdx+1}`} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => handleRemoveImage(imgIdx)} aria-label={`Удалить скан ${imgIdx+1}`}
                        className="absolute top-0.5 right-0.5 bg-rose-600 text-white w-4 h-4 rounded-full text-[9px] font-bold flex items-center justify-center cursor-pointer shadow"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex justify-between items-center flex-wrap gap-2">
                <label htmlFor="creation-doc-text" className="block text-xs font-extrabold text-slate-500 uppercase tracking-wider">
                  Содержимое учебника / Текст теста *
                </label>
                <label className="creation-upload">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{readingFile ? 'Читаем файл…' : 'Загрузить PDF / фото / текст'}</span>
                  <input
                    type="file"
                    ref={pdfInputRef}
                    onChange={handleFileUpload}
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.json" aria-label="Загрузить PDF, изображение или текстовый файл"
                    disabled={readingFile}
                    className="sr-only"
                  />
                </label>
              </div>

              <p className="creation-help">Сканированный PDF: до 6 страниц за загрузку. Для AI выберите нужную страницу или текстовый фрагмент. Для DOCX вставьте текст или сохраните документ как PDF.</p>
              <textarea id="creation-doc-text" ref={docTextRef}
                rows="10"
                value={docText}
                onChange={e => {setDocText(e.target.value);setDocSelection(null);setScanHosted(false);}}
                placeholder="Загрузите PDF / фото страниц или вставьте скопированный текст из учебника..."
                className="w-full p-4 bg-slate-50 border border-slate-300 focus:bg-white focus:border-indigo-600 rounded-2xl text-xs font-mono text-slate-900 outline-none leading-relaxed"
              />
              <div className="flex flex-wrap gap-2">
                <button type="button" className="creation-secondary" disabled={!docText.trim()||scanningDoc||readingFile} onClick={selectDocFragment}>Использовать выделенный фрагмент</button>
                {docSelection!==null&&<button type="button" className="creation-secondary" onClick={()=>{setDocSelection(null);setScanHosted(false);}}>Вернуть весь исходник</button>}
              </div>
              <p className={`creation-help ${pdfLimits.aiOver?'text-rose-700 font-semibold':''}`} aria-live="polite">{docSelection!==null?'Выбран фрагмент; весь исходник в поле сохранён. ':''}{pdfLimits.textBytes}/2500 байт UTF-8 для AI. {pdfLimits.aiOver?'Выделите меньший фрагмент или добавьте исходник без ИИ.':''}</p>
              {pdfLimits.manualOver&&<p className="creation-help text-rose-700" role="status">Исходник слишком велик для одного черновика. Выберите меньший текст или удалите лишние страницы (до 6 изображений, 1,4 МБ).</p>}
            </div>
          </div>

          <div className="lego-ai-provider">
            <p className="creation-help">{docImages.length?'Бесплатное автоматическое OCR сканов пока не подтверждено. Изображения можно добавить без ИИ, не отправляя их в облачную модель.':groqStarterConfigured?`Настроен бесплатный Groq: до ${Math.min(850,topicRoute.cap??850)} выходных токенов, одно открытое задание без ключа.`:'Groq не подтверждён. Исходник можно добавить без ИИ.'}</p>
            {!docImages.length&&groqStarterConfigured&&<label className="lego-ai-consent"><input type="checkbox" checked={scanHosted} disabled={pdfLimits.aiOver} onChange={e=>setScanHosted(e.target.checked)}/> Разрешаю один запрос выбранного текста к бесплатному Groq. Исходный текст сохраняется, ключи не создаются. Не включайте данные учеников.</label>}
          </div>
          <div className="creation-actions">
            <button
              type="button"
              onClick={leaveEditor}
              className="creation-secondary"
            >
              Отмена
            </button>
            <button type="button" disabled={scanningDoc||readingFile||!pdfManualReady} onClick={()=>handleScanDocument('pdf_source_only')} className="creation-secondary">
              <FileText className="w-4 h-4"/> Добавить исходник без ИИ
            </button>
            <button type="button" disabled={scanningDoc||readingFile||!pdfAiReady} onClick={()=>handleScanDocument('pdf_starter')} className="creation-primary">
              <Sparkles className="w-4 h-4"/><span>{scanningDoc?'Готовим черновик…':'Создать основу PDF с ИИ'}</span>
            </button>
          </div>
        </div>
      )}

      {mode === 'visual' && (
        <VisualBuilderView
          initialLesson={builderSeedLesson}
          onSaveLesson={saveLesson}
          onChangeLesson={l => {
            if (l !== latestLessonRef.current) {
              authored.current = true;
              storeDraft(l);
            }
            latestLessonRef.current = l;
          }}
          onCancel={leaveEditor}
        />
      )}

      {mode === 'json' && (
        <div className="creation-sheet space-y-4" data-tone="coral">
          <div className="creation-sheet-heading">
            <div className="flex items-center gap-2.5"><span className="creation-sheet-icon"><Code2 size={20}/></span><h2 className="text-xl font-extrabold">JSON · редактор урока</h2></div>
            <p className="creation-help">Загрузите JSON, внесите изменения или скачайте локальный черновик. Урок проверяется перед импортом и сохранением.</p>
          </div>
          <div className="creation-actions creation-json-actions">
            <label className="creation-upload"><Upload size={16}/> Загрузить JSON<input type="file" accept=".json,application/json" aria-label="Загрузить JSON" className="sr-only" onChange={readJsonFile}/></label>
            <button type="button" className="creation-secondary" onClick={exportJson}><Download size={16}/> Скачать черновик</button>
            <button type="button" className="creation-secondary" onClick={() => handleModeSwitch('visual')}><LayoutGrid size={16}/> Открыть в конструкторе <ArrowRight size={14}/></button>
            <button type="button" className="creation-primary" onClick={() => {
              try { setJsonError(''); saveLesson(parseEditor(jsonText)); }
              catch (e) { setJsonError(e.message); }
            }}>Сохранить урок</button>
          </div>
          {jsonError && <div className="creation-notice creation-error" role="alert"><span>{jsonError}</span>
            <button className="creation-secondary" type="button" onClick={restoreValidJson}><RotateCcw size={15}/> Вернуть версию конструктора</button>
          </div>}
          <textarea rows="22" aria-label="JSON урока" spellCheck={false} value={jsonText}
            onChange={e => changeJson(e.target.value)}
            className="creation-json-editor w-full p-4 font-mono rounded-lg outline-none leading-relaxed" />
          <div className="creation-actions"><button type="button" className="creation-secondary" onClick={leaveEditor}>Отмена</button></div>
        </div>
      )}
      </fieldset>}
      {draft!==null&&<p className="creation-help">Выберите любой из четырёх способов выше, чтобы начать новый материал без удаления черновика.</p>}
    </div>
  );
};
