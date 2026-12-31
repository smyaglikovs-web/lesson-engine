import {prepareLesson} from '../../../lessonInput.js';

// Match server-side explicit provider gates. Treat configuration status as
// capability only, not a live guarantee or permission to send source data.
export function topicRouteChoices(status,source='',kind='scaffold',hosted=false,fallback=false) {
  const providers=Array.isArray(status?.providers)?status.providers:[], cloud=status?.mode!=='private'&&status?.mode!=='disabled';
  const groq=providers.find(p=>p.provider==='groq'),cf=providers.find(p=>p.provider==='cloudflare');
  const compact=kind==='scaffold',sourceProvided=Boolean(source.trim());
  const groqCompact=cloud&&groq?.scaffold===true,localFull=!compact&&Boolean(status?.local?.text);
  const otherFull=!compact&&cloud&&providers.some(p=>!['private','cloudflare'].includes(p.provider)&&p.fullLesson===true);
  const cfAllowed=cloud&&!sourceProvided&&(compact?cf?.scaffoldFallback===true:cf?.fullLesson===true);
  const cfConsent=hosted===true&&fallback===true&&cfAllowed;
  const hostedReady=hosted===true&&(compact?groqCompact||cfConsent:otherFull||cfConsent);
  const cap=Number.isInteger(groq?.maxCompletionTokens)?groq.maxCompletionTokens:null;
  return {groqCompact,localFull,otherFull,cfAllowed,cfConsent,sourceProvided,cap,
    primaryAvailable:compact?groqCompact:localFull||otherFull,
    hostedAvailable:compact?groqCompact||cfAllowed:otherFull||cfAllowed,
    ready:localFull||hostedReady};
}
const utf8=value=>new TextEncoder().encode(value).length;
export function pdfFieldLimits({text='',images=[],topic=''}={}) {
  const textBytes=utf8(text),imageBytes=images.reduce((sum,v)=>sum+(typeof v==='string'?v.length:1400001),0);
  const topicOver=topic.trim().length>200||utf8(topic.trim())>400;
  return {textBytes,imageBytes,topicOver,hasMaterial:Boolean(text.trim()||images.length),
    aiOver:textBytes>2500||topicOver,manualOver:textBytes>100000||imageBytes>1400000||images.length>6||topicOver};
}
export function aiErrorMessage(error,fallback='Не удалось создать черновик.') {
  const message=typeof error?.message==='string'&&error.message.trim()?error.message:fallback;
  const seconds=error?.data?.retryAfterSeconds;
  return Number.isInteger(seconds)&&seconds>=1&&seconds<=86400&&!message.includes(`${seconds} сек`)?`${message} Повторите не раньше чем через ${seconds} сек.`:message;
}
export const actualProviderLabel=data=>data?.provider==='groq'?'Groq Free':data?.provider==='cloudflare'?'Cloudflare Workers Free':data?.provider==='private'?'Приватная модель':data?.provider==='openrouter'?'OpenRouter Free':'';

// Check the source against what the teacher really requested, before the
// existing editor import/replacement workflow. No inferred keys or source loss.
export function preparePdfDraft(data,{mode,text='',images=[]}) {
  if(!data?.success||data.mode!==mode||data.requiresTeacherReview!==true||typeof data.jsonText!=='string')throw Error('Не получен проверяемый черновик источника.');
  const raw=JSON.parse(data.jsonText),lesson=prepareLesson(raw),blocks=lesson.pages.flatMap(p=>p.blocks);
  const sourceBlocks=blocks.filter(b=>b.type==='text'),imageBlocks=blocks.filter(b=>b.type==='image');
  if(sourceBlocks.length!==(text.trim()?1:0)||text.trim()&&sourceBlocks[0]?.text!==text||imageBlocks.length!==images.length||imageBlocks.some((b,i)=>b.url!==images[i]))throw Error('Черновик не сохранил весь исходник. Материал не заменён.');
  if(blocks.some(b=>!['heading','text','image','open_input','teacher_notes'].includes(b.type)))throw Error('Исходник не должен содержать автоматически выставленные ключи.');
  if(mode==='pdf_source_only'&&(data.noProviderCall!==true||blocks.some(b=>['open_input','teacher_notes'].includes(b.type))))throw Error('Импорт без ИИ не должен создавать задания.');
  if(mode==='pdf_starter'&&(data.provider!=='groq'||images.length||blocks.filter(b=>b.type==='open_input').length!==1))throw Error('AI-основа PDF должна содержать одно открытое задание.');
  return {...data,jsonText:JSON.stringify(lesson)};
}
