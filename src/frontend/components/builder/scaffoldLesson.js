import { prepareLesson,prepareBlock } from '../../../lessonInput.js';
import { scaffoldWordCount,exactScaffoldAudioParts,MAX_GENERATED_SCAFFOLD_CHARS,scaffoldReadingStatus } from '../../../scaffoldReadingPlan.js';

// Match the compact server limits; count the values actually sent, including
// surrounding whitespace in a nonempty supplied reading (preserved verbatim).
export function scaffoldFieldLimits({topic='',context='',text=''}={}) {
  const count=(value,maxBytes,maxChars)=>{
    const bytes=new TextEncoder().encode(value).length,chars=value.length;
    return {bytes,chars,maxBytes,maxChars,over:bytes>maxBytes||chars>maxChars};
  };
  const fields={
    topic:count(topic.trim(),400,200),
    context:count(context.trim(),600,600),
    text:count(text.trim()?text:'',2500,2500)
  };
  const oversized=[['topic','тему'],['context','контекст'],['text','материал']].filter(([key])=>fields[key].over).map(([,label])=>label);
  return {...fields,over:oversized.length>0,error:oversized.length?
    'Сократите '+oversized.join(', ')+' до указанных лимитов UTF-8 или разделите материал на отдельные фрагменты LEGO/PDF. Текст не будет обрезан автоматически.':''};
}


// Validate compact mode separately, so a failed provider response cannot
// silently become a full generated lesson or insert remote media.
export function prepareScaffoldProposal(data,{allowCloudflareFallback=false}={}) {
  if(data?.provider==='cloudflare'&&(!allowCloudflareFallback||data.isFallback!==true))throw Error('Не было отдельного согласия на резерв Cloudflare. Черновик не применён.');
  if(!data?.success||data.mode!=='scaffold'||data.outline!==true||data.requiresTeacherReview!==true||typeof data.jsonText!=='string')
    throw Error('Не получен проверяемый стартовый план.');
  const raw=JSON.parse(data.jsonText);
  if(!Array.isArray(raw?.pages)||raw.pages.length<3||raw.pages.length>4||
      !raw.pages.every(p=>Array.isArray(p?.blocks)&&p.blocks.length))throw Error('Стартовый план должен содержать 3–4 непустые части.');
  const lesson=prepareLesson(raw);
  const blocks=lesson.pages.flatMap(p=>p.blocks);
  const readings=blocks.filter(b=>b.type==='text'), sample=blocks.filter(b=>b.type==='multiple_choice');
  if(readings.length!==1||sample.length!==1||!Number.isInteger(sample[0].correct)||
      sample[0].correct<0||sample[0].correct>=sample[0].options.length||
      blocks.some(b=>!['heading','text','teacher_notes','multiple_choice'].includes(b.type)))
    throw Error('Проверьте структуру: один основной текст и одно задание без дополнительных сгенерированных упражнений.');
  const audio=data.audioDraft?.block;
  const pageId=data.audioDraft?.pageId;
  if(audio?.type!=='audio'||audio.transcript!==readings[0].text||audio.url||audio.tracks?.length||
      !lesson.pages.some(p=>p.id===pageId))throw Error('Сценарий аудио должен точно совпадать с основным текстом.');
  const id=typeof audio.id==='string'&&/^[\w-]+$/.test(audio.id)&&!(audio.id in Object.prototype)&&!blocks.some(b=>b.id===audio.id)?audio.id:'b-'+crypto.randomUUID();
  const reading=readings[0].text,parts=exactScaffoldAudioParts(reading),words=scaffoldWordCount(reading);
  // Keep the full exact reading as one authored recording in LEGO. Server-side
  // provider safety checks still validate internal paragraph parts independently;
  // the local Heart worker will chunk inference without separate player tracks.
  const audioBlock=prepareBlock({id,type:'audio',mode:'device_voice',
    title:typeof audio.title==='string'&&audio.title.trim()?audio.title:'Listen to the reading',
    transcript:reading,url:'',...(parts.length>1?{scriptDraft:[reading]}:{})});
  let readingQuality={words,status:'unverified'};
  const quality=data.readingQuality;
  if(quality!==undefined){
    if(!quality||quality.words!==words)throw Error('Не удалось проверить объём основного текста. Черновик не применён.');
    if(quality.sourcePreserved===true&&quality.status==='source')readingQuality={words,status:'source'};
    else if(quality.sourcePreserved===false&&[quality.minWords,quality.maxWords,quality.targetWords].every(n=>Number.isInteger(n)&&n>=1&&n<=350)&&quality.minWords<=quality.targetWords&&quality.targetWords<=quality.maxWords&&words>=Math.ceil(quality.minWords*.9)&&reading.length<=MAX_GENERATED_SCAFFOLD_CHARS&&parts.every(part=>part.length<=1800)&&quality.status===scaffoldReadingStatus(words,quality.minWords,quality.maxWords))
      readingQuality={words,status:quality.status,minWords:quality.minWords,maxWords:quality.maxWords,targetWords:quality.targetWords,functionalGenre:quality.functionalGenre===true};
    else throw Error('Не удалось проверить критерии объёма основного текста. Черновик не применён.');
  }
  return {reviewId:crypto.randomUUID(),lesson:{...lesson,pages:lesson.pages.map(p=>p.id===pageId?{...p,blocks:[...p.blocks,audioBlock]}:p)},
    reading,readingQuality,audioPartsCount:1,audioNeedsManualSplit:reading.length>3600,question:sample[0].question,provider:['groq','cloudflare'].includes(data.provider)?data.provider:null,isFallback:data.provider==='cloudflare'&&data.isFallback===true};
}
