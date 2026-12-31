import {apiFetch} from './api.js';
import {WAV_HEADER_BYTES,SHORT_WAV_BYTES,LONG_WAV_BYTES,LONG_CHUNK_BYTES,LONG_AUDIO_TRANSPORT,WAV_SHARE_CONSENT,canonicalWavHeader,wavChunkCount,wavPartBytes,encodedBytesForRaw,isAudioId} from '../../audioWavPlan.js';
const consent={'X-Audio-Share-Consent':WAV_SHARE_CONSENT};
async function encodeBlob(blob){
 if(typeof FileReader==='function')return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('Не удалось подготовить запись.'));reader.readAsDataURL(blob);});
 const bytes=new Uint8Array(await blob.arrayBuffer());let text='';for(let i=0;i<bytes.length;i+=16384)text+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(text);
}
// A mutable transfer checkpoint belongs to a single in-memory preview Blob.
// Network retries are only initiated by the teacher after explicit consent.
export async function uploadWavRecording(clip,{onProgress=()=>{},api=apiFetch,isCurrent=()=>true}={}){
 const blob=clip?.blob;
 if(!(blob instanceof Blob)||blob.size!==clip.bytes||blob.size>LONG_WAV_BYTES)throw Error('Некорректная запись.');
 if(!isCurrent())throw Error('Загрузка отменена.');
 if(blob.size<=SHORT_WAV_BYTES)return api('/api/ai/audio-upload',{method:'POST',headers:{...consent,'Content-Type':'audio/wav'},body:blob});
 const state=clip.transfer??=(Object.create(null));
 const check=()=>{if(state.abandoned||!isCurrent()){abandonWavRecording(clip,api);throw Error('Загрузка отменена.');}};
 check();if(state.completed)return state.completed;
 if(state.expires){delete state.id;delete state.next;delete state.expires;}
 if(!state.id){
  const header=blob.slice(0,WAV_HEADER_BYTES);if(!canonicalWavHeader(new Uint8Array(await header.arrayBuffer()),blob.size))throw Error('Некорректный заголовок записи.');
  check();const r=await api('/api/audio-upload/start',{method:'POST',headers:{...consent,'Content-Type':'application/octet-stream'},body:header});
  if(r?.success!==true||!isAudioId(r.uploadId)||r.totalBytes!==blob.size||r.chunkBytes!==LONG_CHUNK_BYTES||r.chunks!==wavChunkCount(blob.size))throw Error('Сервер не подтвердил подготовку загрузки.');
  state.id=r.uploadId;state.next=0;check();
 }
 const count=wavChunkCount(blob.size);
 try{
  for(let i=state.next??0;i<count;i++){
   check();const start=i*LONG_CHUNK_BYTES,size=wavPartBytes(blob.size,i),encoded=await encodeBlob(blob.slice(start,start+size));
   if(encoded?.length!==encodedBytesForRaw(size))throw Error('Не удалось подготовить фрагмент записи.');
   check();const r=await api('/api/audio-upload/'+state.id+'/chunk/'+i,{method:'POST',headers:{...consent,'Content-Type':'text/plain'},body:encoded});
   if(r?.success!==true||r.index!==i)throw Error('Сервер не подтвердил загрузку фрагмента.');
   state.next=i+1;check();onProgress({sent:Math.min(blob.size,(i+1)*LONG_CHUNK_BYTES),total:blob.size});
  }
  check();const done=await api('/api/audio-upload/'+state.id+'/finish',{method:'POST',headers:consent});
  if(done?.success!==true||done.transport!==LONG_AUDIO_TRANSPORT||done.audioUrl!=='/api/audio/'+state.id||done.bytes!==blob.size||done.visibility!=='public-by-id'||done.engine!=='kokoro-local'||!Number.isFinite(done.durationSeconds)||Math.abs(done.durationSeconds-(blob.size-WAV_HEADER_BYTES)/48000)>1e-6)throw Error('Сервер не подтвердил полную запись.');
  state.completed=done;check();return done;
 }catch(error){if(error?.status===410||error?.status===404)state.expires=true;throw error;}
}
export function abandonWavRecording(clip,api=apiFetch){
 const state=clip?.transfer;if(!state)return;state.abandoned=true;if(!state.id||state.completed||state.expires||state.cancelSent)return;state.cancelSent=true;
 // Only best effort. If the tab closes or the connection is lost, the
 // server expires unpublished fragments; completed files cannot be cancelled.
 api('/api/audio-upload/'+state.id+'/cancel',{method:'POST',headers:consent}).catch(()=>{});
}
const localPath=src=>typeof src==='string'&&src.startsWith('/api/audio/')&&isAudioId(src.slice('/api/audio/'.length));
// Each bounded part, including its body, can fail and retry instead of leaving
// a learner stuck on an indefinitely stalled network request.
async function readBounded(fetchImpl,url,signal,read,timeoutMs){
 const controller=new AbortController();let timedOut=false;
 const abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});
 if(signal?.aborted)abort();
 const timer=setTimeout(()=>{timedOut=true;controller.abort();},timeoutMs);
 try{
  const response=await fetchImpl(url,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'});
  if(!response.ok)throw Error('Запись недоступна.');
  return await read(response);
 }catch(error){if(timedOut)throw Error('Сеть не ответила. Повторите загрузку записи.');throw error;}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
export async function fetchLongWav(src,{signal,fetchImpl=fetch,onProgress=()=>{},timeoutMs=20000}={}){
 if(!localPath(src))throw Error('Некорректная ссылка на локальную запись.');
 const meta=await readBounded(fetchImpl,src+'/manifest',signal,r=>r.json(),timeoutMs);if(meta.transport!==LONG_AUDIO_TRANSPORT||meta.mimeType!=='audio/wav'||!Number.isSafeInteger(meta.bytes)||meta.bytes<=SHORT_WAV_BYTES||meta.bytes>LONG_WAV_BYTES||meta.chunkBytes!==LONG_CHUNK_BYTES||meta.chunks!==wavChunkCount(meta.bytes))throw Error('Некорректное описание записи.');
 const bytes=new Uint8Array(meta.bytes);
 for(let i=0;i<meta.chunks;i++){
  const size=wavPartBytes(meta.bytes,i),encoded=await readBounded(fetchImpl,src+'/chunk/'+i,signal,r=>r.text(),timeoutMs);
  if(encoded.length!==encodedBytesForRaw(size))throw Error('Неверный размер записи.');
  const bin=atob(encoded);if(bin.length!==size)throw Error('Запись повреждена.');
  const offset=i*LONG_CHUNK_BYTES;for(let j=0;j<size;j++)bytes[offset+j]=bin.charCodeAt(j);
  onProgress({loaded:offset+size,total:meta.bytes});
 }
 if(!canonicalWavHeader(bytes.subarray(0,WAV_HEADER_BYTES),bytes.length))throw Error('Запись повреждена.');
 return new Blob([bytes],{type:'audio/wav'});
}
