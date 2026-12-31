import {LONG_WAV_SECONDS,LONG_WAV_BYTES,LOCAL_SCRIPT_MAX_CHARS,SHORT_WAV_BYTES,LONG_AUDIO_TRANSPORT} from '../../audioWavPlan.js';
export const KOKORO_MODEL='onnx-community/Kokoro-82M-v1.0-ONNX';
export const KOKORO_REVISION='1939ad2a8e416c0acfeecc08a694d14ef25f2231';
export const KOKORO_MODEL_BYTES=92361116;
export const KOKORO_MODEL_SHA256='fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478';
export const KOKORO_MODEL_URL=`https://huggingface.co/${KOKORO_MODEL}/resolve/${KOKORO_REVISION}/onnx/model_quantized.onnx`;
export const KOKORO_VOICE='af_heart';
export const KOKORO_VOICE_LABEL='Heart · American English';
export const KOKORO_UPLOAD_MAX_SECONDS=LONG_WAV_SECONDS;
export const KOKORO_UPLOAD_MAX_BYTES=LONG_WAV_BYTES;
export const KOKORO_LOCAL_MAX_TRACKS=12;
export const KOKORO_LOCAL_MAX_CHUNKS=20;
export function isKokoroVoice(voice){return voice===KOKORO_VOICE;}
// Sentence-aware grouping preserves all words and punctuation; never silently truncate.
export function splitKokoroParts(parts,maxChars=350){
 if(!Array.isArray(parts)||!parts.length||parts.some(t=>typeof t!=='string'||!t.trim()||t.length>LOCAL_SCRIPT_MAX_CHARS))throw Error('Заполните все части сценария (до 3600 символов в каждой).');
 if(![180,350,1200].includes(maxChars))throw Error('Неверный размер фрагмента.');
 const result=[];
 for(const source of parts){
  const text=source.trim();const sentences=typeof Intl.Segmenter==='function'?[...new Intl.Segmenter('en',{granularity:'sentence'}).segment(text)].map(x=>x.segment.trim()).filter(Boolean):[text];
  let current='';
  function flush(){if(current){result.push(current);current='';}}
  function add(sentence){if((current+' '+sentence).trim().length>maxChars)flush();current=(current+' '+sentence).trim();}
  for(const sentence of sentences){
   if(sentence.length<=maxChars){add(sentence);continue;}
   for(const word of sentence.split(/\s+/)){if(word.length>maxChars)throw Error('Слишком длинное слово. Проверьте сценарий.');add(word);}
  }
  flush();
 }
 const normalize=t=>t.replace(/\s+/g,' ').trim();
 if(normalize(result.join(' '))!==normalize(parts.join(' ')))throw Error('Не удалось разделить сценарий без потери текста.');
 if(result.length>KOKORO_LOCAL_MAX_CHUNKS)throw Error('Сценарий слишком длинный для одной локальной сессии. Создайте несколько блоков аудио.');
 return result;
}
// Internal model chunks are not native player tracks. Preserve one complete authored part by default.
// A teacher may explicitly create separate short tracks only if a full WAV exceeds the upload limit.
export function planKokoroTracks(parts,splitForUpload=false){
 // Validate global bounds before individual chunks; at most 20 internal computations per local request.
 const all=splitKokoroParts(parts,splitForUpload?1200:350);
 const groups=splitForUpload?all.map(text=>({text,chunks:splitKokoroParts([text],350)})):parts.map(text=>({text,chunks:splitKokoroParts([text],350)}));
 if(groups.length>KOKORO_LOCAL_MAX_TRACKS||groups.reduce((n,g)=>n+g.chunks.length,0)>KOKORO_LOCAL_MAX_CHUNKS)throw Error('Сценарий слишком длинный для одной локальной сессии. Создайте несколько блоков аудио.');
 return groups;
}
export function joinKokoroSamples(buffers){
 if(!Array.isArray(buffers)||!buffers.length||buffers.some(b=>!(b instanceof Float32Array)||!b.length))throw Error('Некорректная запись.');
 const count=buffers.reduce((n,b)=>n+b.length,0)+2400*(buffers.length-1);const merged=new Float32Array(count);let offset=0;
 for(const [i,b]of buffers.entries()){if(i)offset+=2400;merged.set(b,offset);offset+=b.length;}return merged;
}
export function pcm16Wav(samples,sampleRate=24000){
 if(!(samples instanceof Float32Array)||!samples.length||sampleRate!==24000)throw Error('Некорректная запись.');
 const buffer=new ArrayBuffer(44+samples.length*2),v=new DataView(buffer);const tag=(i,s)=>{for(let k=0;k<s.length;k++)v.setUint8(i+k,s.charCodeAt(k));};
 tag(0,'RIFF');v.setUint32(4,buffer.byteLength-8,true);tag(8,'WAVE');tag(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sampleRate,true);v.setUint32(28,sampleRate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,'data');v.setUint32(40,samples.length*2,true);
 for(let i=0;i<samples.length;i++){if(!Number.isFinite(samples[i]))throw Error('Некорректная запись.');const x=Math.max(-1,Math.min(1,samples[i]));v.setInt16(44+2*i,Math.round(x*(x<0?32768:32767)),true);}
 return buffer;
}
export function canUploadKokoroClip(clip){return Number.isFinite(clip?.seconds)&&clip.seconds>0&&clip.seconds<=KOKORO_UPLOAD_MAX_SECONDS&&Number.isInteger(clip?.bytes)&&clip.bytes>44&&clip.bytes<=KOKORO_UPLOAD_MAX_BYTES&&clip.bytes===44+Math.round(clip.seconds*48000);}
export function kokoroTrack(clip,response,index,voice){
 if(response?.success!==true||response?.visibility!=='public-by-id'||response?.engine!=='kokoro-local'||response?.bytes!==clip.bytes||Math.abs(Number(response?.durationSeconds)-clip.seconds)>.01||!Number.isFinite(response?.durationSeconds)||!/^\/api\/audio\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(response?.audioUrl||''))throw Error('Сервер не подтвердил сохранение записи.');
 if(clip.bytes>SHORT_WAV_BYTES&&response.transport!==LONG_AUDIO_TRANSPORT)throw Error('Сервер не подтвердил полную запись.');
 return {id:index+1,title:'Часть '+(index+1),text:clip.text,audioUrl:response.audioUrl,speaker:voice,engine:'kokoro-local',durationSeconds:clip.seconds,...(response.transport===LONG_AUDIO_TRANSPORT?{audioTransport:LONG_AUDIO_TRANSPORT}:{})};
}
