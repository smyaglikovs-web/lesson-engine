import {WAV_HEADER_BYTES,SHORT_WAV_BYTES,LONG_WAV_BYTES,LONG_WAV_SECONDS,LONG_CHUNK_BYTES,LONG_AUDIO_TRANSPORT,WAV_SHARE_CONSENT,canonicalWavHeader,wavChunkCount,wavPartBytes,encodedBytesForRaw,isAudioId} from '../audioWavPlan.js';
const TTL_SECONDS=3600;
const result=(status,code,error)=>({status,data:{code,error}});
const storageError=()=>result(503,'audio_storage_unavailable','Хранилище записи недоступно. Скачайте полный WAV на устройство и повторите позже.');
const invalid=()=>result(422,'invalid_wav','Некорректный заголовок или фрагмент WAV.');
const missing=()=>result(404,'audio_upload_not_found','Незавершённая загрузка не найдена.');
const expired=()=>result(410,'audio_upload_expired','Срок загрузки истёк. Повторите сохранение записи.');
const conflict=()=>result(409,'audio_upload_conflict','Фрагменты не совпадают или загрузка ещё не завершена.');
const now=()=>Math.floor(Date.now()/1000);
const doneMetadata=s=>({success:true,audioUrl:'/api/audio/'+s.id,engine:'kokoro-local',durationSeconds:(s.total_bytes-WAV_HEADER_BYTES)/48000,bytes:s.total_bytes,visibility:'public-by-id',transport:LONG_AUDIO_TRANSPORT});
const validConsent=req=>req.headers.get('x-audio-share-consent')===WAV_SHARE_CONSENT;
const shareError=()=>result(403,'share_consent_required','Подтвердите общий доступ по ссылке к полной записи.');
async function readExact(request,size){
 const declared=request.headers.get('content-length');if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)!==size))return null;
 const reader=request.body?.getReader();if(!reader)return null;
 const out=new Uint8Array(size);let offset=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;if(offset+value.byteLength>size){await reader.cancel().catch(()=>{});return null;}out.set(value,offset);offset+=value.byteLength;}}catch{return null;}finally{reader.releaseLock();}
 return offset===size?out:null;
}
async function ownedSession(env,id,owner){
 if(!isAudioId(id))return null;
 return env.DB.prepare('SELECT * FROM long_audio_uploads WHERE id=? AND owner_id=?').bind(id,owner).first();
}
export async function beginLongWav(env,request,owner){
 if(!validConsent(request))return shareError();
 if(request.headers.get('content-type')!=='application/octet-stream')return result(415,'unsupported_audio_type','Нужен заголовок PCM WAV.');
 if(!env.DB)return storageError();
 const header=await readExact(request,WAV_HEADER_BYTES);if(!header)return invalid();
 const total=new DataView(header.buffer).getUint32(4,true)+8;
 if(total>LONG_WAV_BYTES)return result(413,'audio_too_large','Одна запись может длиться до '+LONG_WAV_SECONDS+' секунд.');
 if(total<=SHORT_WAV_BYTES||!canonicalWavHeader(header,total))return invalid();
 const id=crypto.randomUUID(),created=now(),chunks=wavChunkCount(total),headerB64=btoa(String.fromCharCode(...header));
 try{
  // Only abandoned, unpublished sessions from this teacher expire. No old
  // completed recording or lesson is ever deleted here.
  await env.DB.batch([
   env.DB.prepare("DELETE FROM audio_clips WHERE id IN (SELECT id FROM long_audio_uploads WHERE owner_id=? AND state='pending' AND expires_at<=?)").bind(owner,created),
   env.DB.prepare("DELETE FROM long_audio_uploads WHERE owner_id=? AND state='pending' AND expires_at<=?").bind(owner,created),
  ]);
  // Count + insert is one atomic statement, including simultaneous Worker isolates.
  const inserted=await env.DB.prepare("INSERT INTO long_audio_uploads (id,owner_id,total_bytes,chunk_count,header_b64,state,expires_at) SELECT ?,?,?,?,?,'pending',? WHERE (SELECT count(*) FROM long_audio_uploads WHERE owner_id=? AND state='pending')<6").bind(id,owner,total,chunks,headerB64,created+TTL_SECONDS,owner).run();
  if((inserted?.meta?.changes??inserted?.changes)!==1)return result(429,'audio_pending_limit','Слишком много незавершённых загрузок. Повторите после завершения или отмены.');
  return {status:201,data:{success:true,uploadId:id,totalBytes:total,chunkBytes:LONG_CHUNK_BYTES,chunks}};
 }catch{return storageError();}
}
export async function putLongWavChunk(env,request,owner,id,indexText){
 if(!validConsent(request))return shareError();
 if(request.headers.get('content-type')!=='text/plain')return result(415,'unsupported_audio_type','Нужен фрагмент Base64.');
 if(!/^(0|[1-9]\d*)$/.test(indexText||''))return invalid();
 try{
  const s=await ownedSession(env,id,owner);if(!s)return missing();
  if(s.state!=='pending')return conflict();
  if(s.expires_at<=now())return expired();
  const index=Number(indexText);if(!Number.isSafeInteger(index)||index<0||index>=s.chunk_count)return invalid();
  const rawSize=wavPartBytes(s.total_bytes,index),length=encodedBytesForRaw(rawSize);
  const bytes=await readExact(request,length);if(!bytes)return invalid();
  let encoded;try{encoded=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{return invalid();}
  const padding=(3-rawSize%3)%3;
  const main=padding?encoded.slice(0,-padding):encoded;
  if(encoded.length!==length||/[^A-Za-z0-9+/]/.test(main)||padding&&encoded.slice(-padding)!=='='.repeat(padding))return invalid();
  // Canonical Base64 padding must represent exactly the declared raw bytes.
  if(padding&&btoa(atob(encoded.slice(-4)))!==encoded.slice(-4))return invalid();
  if(index===0&&atob(encoded.slice(0,60)).slice(0,WAV_HEADER_BYTES)!==atob(s.header_b64))return invalid();
  // Immutable chunks. Identical retries are acknowledged; conflicting retries
  // cannot overwrite earlier data, even if a finalize races with them.
  const write=await env.DB.prepare("INSERT OR IGNORE INTO audio_clips (id,chunk_idx,mime_type,data_b64) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM long_audio_uploads WHERE id=? AND owner_id=? AND state='pending' AND expires_at>?)").bind(id,index,'audio/wav',encoded,id,owner,now()).run();
  const changed=write?.meta?.changes??write?.changes;
  if(changed!==1){
   const old=await env.DB.prepare('SELECT data_b64 FROM audio_clips WHERE id=? AND chunk_idx=?').bind(id,index).first();
   if(old?.data_b64!==encoded)return conflict();
  }
  return {status:200,data:{success:true,index}};
 }catch{return storageError();}
}
export async function finishLongWav(env,request,owner,id){
 if(!validConsent(request))return shareError();
 try{
  const s=await ownedSession(env,id,owner);if(!s)return missing();
  if(s.state==='complete')return {status:200,data:doneMetadata(s)};
  if(s.expires_at<=now())return expired();
  const {results}=await env.DB.prepare('SELECT chunk_idx,length(data_b64) AS size FROM audio_clips WHERE id=? ORDER BY chunk_idx').bind(id).all();
  if(results?.length!==s.chunk_count||results.some((r,i)=>r.chunk_idx!==i||r.size!==encodedBytesForRaw(wavPartBytes(s.total_bytes,i))))return conflict();
  const updated=await env.DB.prepare("UPDATE long_audio_uploads SET state='complete' WHERE id=? AND owner_id=? AND state='pending' AND expires_at>?").bind(id,owner,now()).run();
  const final=await ownedSession(env,id,owner);if(final?.state!=='complete')return conflict();
  return {status:(updated?.meta?.changes??updated?.changes)===1?201:200,data:doneMetadata(final)};
 }catch{return storageError();}
}
export async function cancelLongWav(env,request,owner,id){
 try{
  const s=await ownedSession(env,id,owner);if(!s)return missing();if(s.state!=='pending')return conflict();
  // Recheck state in both atomic statements; a completed recording cannot be cancelled.
  await env.DB.batch([
   env.DB.prepare("DELETE FROM audio_clips WHERE id IN (SELECT id FROM long_audio_uploads WHERE id=? AND owner_id=? AND state='pending')").bind(id,owner),
   env.DB.prepare("DELETE FROM long_audio_uploads WHERE id=? AND owner_id=? AND state='pending'").bind(id,owner),
  ]);
  const final=await ownedSession(env,id,owner);if(final?.state==='complete')return conflict();if(final)return storageError();
  return {status:200,data:{success:true}};
 }catch{return storageError();}
}
const PUBLIC_CACHE='public, max-age=31536000, immutable';
function requestedRange(header,total){
 if(!header||!header.startsWith('bytes='))return {start:0,end:total-1,partial:false};
 const m=/^bytes=(\d*)-(\d*)$/.exec(header);if(!m||(!m[1]&&!m[2]))return null;
 const start=m[1]?Number(m[1]):Math.max(0,total-Number(m[2]));
 const end=m[1]&&m[2]?Math.min(total-1,Number(m[2])):total-1;
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>end||start>=total)return null;
 return {start,end,partial:true};
}
const unavailable=()=>new Response('Audio not found',{status:404,headers:{'Cache-Control':'no-store'}});
function decode64(encoded){if(typeof Uint8Array.fromBase64==='function')return Uint8Array.fromBase64(encoded);const bin=atob(encoded);const bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);return bytes;}
/** New long assets alone use this metadata. Return null for every old id,
 * preserving the existing legacy route and its arbitrary historical chunk size. */
export async function serveLongWav(env,request,id,suffix){
 if(!isAudioId(id))return null;
 const s=await env.DB.prepare('SELECT id,total_bytes,chunk_count,state FROM long_audio_uploads WHERE id=?').bind(id).first();
 if(!s)return null;if(s.state!=='complete')return unavailable();
 if(suffix.length===1&&suffix[0]==='manifest'){
  return Response.json({transport:LONG_AUDIO_TRANSPORT,mimeType:'audio/wav',bytes:s.total_bytes,chunks:s.chunk_count,chunkBytes:LONG_CHUNK_BYTES},{headers:{'Cache-Control':PUBLIC_CACHE}});
 }
 if(suffix.length===2&&suffix[0]==='chunk'&&/^(0|[1-9]\d*)$/.test(suffix[1])){
  const index=Number(suffix[1]);if(!Number.isSafeInteger(index)||index>=s.chunk_count)return unavailable();
  const row=await env.DB.prepare('SELECT data_b64 FROM audio_clips WHERE id=? AND chunk_idx=?').bind(id,index).first();
  if(!row||row.data_b64.length!==encodedBytesForRaw(wavPartBytes(s.total_bytes,index)))return unavailable();
  // One bounded text response. The student browser decodes it locally,
  // avoiding full-file base64 processing within the Free Worker CPU budget.
  return new Response(row.data_b64,{headers:{'Content-Type':'text/plain; charset=utf-8','Content-Length':String(row.data_b64.length),'Cache-Control':PUBLIC_CACHE}});
 }
 if(suffix.length)return unavailable();
 const total=s.total_bytes,range=requestedRange(request.headers.get('Range'),total);
 if(!range)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+total}});
 const first=Math.floor(range.start/LONG_CHUNK_BYTES),last=Math.floor(range.end/LONG_CHUNK_BYTES);let index=first,queue=[];
 // Direct audio/range links remain standard WAV. Fetch only overlapping
 // chunks, in small D1 batches; app player normally uses bounded chunk route.
 const stream=new ReadableStream({async pull(controller){
  try{
   if(index>last){controller.close();return;}
   if(!queue.length){const {results}=await env.DB.prepare('SELECT chunk_idx,data_b64 FROM audio_clips WHERE id=? AND chunk_idx>=? AND chunk_idx<=? ORDER BY chunk_idx').bind(id,index,Math.min(last,index+3)).all();queue=results||[];}
   const row=queue.shift();if(!row||row.chunk_idx!==index)throw Error('Missing audio chunk');
   const bytes=decode64(row.data_b64);if(bytes.byteLength!==wavPartBytes(total,index))throw Error('Invalid audio chunk');
   const offset=index*LONG_CHUNK_BYTES;
   controller.enqueue(bytes.subarray(Math.max(0,range.start-offset),Math.min(bytes.length,range.end-offset+1)));index++;
  }catch(e){controller.error(e);}
 }});
 const headers={'Content-Type':'audio/wav','Content-Length':String(range.end-range.start+1),'Accept-Ranges':'bytes','Cache-Control':PUBLIC_CACHE};
 if(range.partial)headers['Content-Range']=`bytes ${range.start}-${range.end}/${total}`;
 return new Response(stream,{status:range.partial?206:200,headers});
}
