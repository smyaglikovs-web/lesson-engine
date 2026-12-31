import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { signJWT } from './src/api/auth.js';
import { LONG_CHUNK_BYTES,LONG_WAV_SECONDS,LONG_WAV_BYTES,WAV_SHARE_CONSENT,LONG_AUDIO_TRANSPORT } from './src/audioWavPlan.js';
import { uploadWavRecording,fetchLongWav,abandonWavRecording } from './src/frontend/utils/longWavTransport.js';
import { savedLocalTrack } from './src/frontend/utils/importLocalWav.js';
const secret='synthetic-local-long-test-secret';
const bytes=(seconds)=>{const b=Buffer.alloc(44+48000*seconds);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVE',8);b.write('fmt ',12);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(24000,24);b.writeUInt32LE(48000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40);for(let i=44;i<b.length;i+=2)b.writeInt16LE((i*71)%32768-16384,i);return b;};
const hash=b=>createHash('sha256').update(b).digest('hex');
const hdr={'X-Audio-Share-Consent':WAV_SHARE_CONSENT};
const bundled=await build({entryPoints:['src/worker.js'],bundle:true,write:false,platform:'browser',format:'esm'});
const mf=new Miniflare({modules:true,script:bundled.outputFiles[0].text,compatibilityDate:'2024-09-23',d1Databases:['DB'],bindings:{JWT_SECRET:secret}});
const tokens=new Map();
const actor=async(role,id=role)=>{const key=role+':'+id;if(!tokens.has(key))tokens.set(key,await signJWT({role,id,name:'Synthetic local test'},secret));return tokens.get(key);};
const request=async(path,{token,body,headers={},method='GET',...rest}={})=>mf.dispatchFetch('http://localhost'+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...headers},body,...rest});
const apiFor=token=>async(path,options)=>{const r=await request(path,{...options,token});const data=await r.json();if(!r.ok){const error=Error(data.error);error.status=r.status;error.data=data;throw error;}return data;};
const post=(path,token,body,headers=hdr)=>request(path,{token,method:'POST',body,headers});
const start=(token,w)=>post('/api/audio-upload/start',token,w.subarray(0,44),{...hdr,'Content-Type':'application/octet-stream'});
const put=(token,id,index,b)=>post('/api/audio-upload/'+id+'/chunk/'+index,token,b,{...hdr,'Content-Type':'text/plain'});
const pub=(path,options={})=>request(path,options);
const cleanup=()=>mf.dispose();
test.after(cleanup);

test('real Workerd: 60s and 120s exact one-asset roundtrips, lost-chunk response and incomplete visibility; no paid AI',async()=>{
 for(const seconds of [60,LONG_WAV_SECONDS]){
  const t0=performance.now(),w=bytes(seconds),clip={blob:new Blob([w],{type:'audio/wav'}),seconds,bytes:w.length},token=await actor('teacher','round-trip-'+seconds),api=apiFor(token);let lost=false,calls=0;
  const controlled=async(path,options)=>{calls++;const r=await api(path,options);if(path.endsWith('/start')){assert(!r.audioUrl);assert.equal((await pub('/api/audio/'+r.uploadId)).status,404);assert.equal((await pub('/api/audio/'+r.uploadId+'/manifest')).status,404);assert.equal((await post('/api/audio-upload/'+r.uploadId+'/finish',token)).status,409);}if(path.endsWith('/chunk/0')&&seconds===60&&!lost){lost=true;throw Error('Synthetic lost acknowledgement');}return r;};
  if(seconds===60){await assert.rejects(uploadWavRecording(clip,{api:controlled}),/lost acknowledgement/);assert.equal(clip.transfer.next,0);assert.equal((await pub('/api/audio/'+clip.transfer.id+'/chunk/0')).status,404);}
  const progress=[],out=await uploadWavRecording(clip,{api:controlled,onProgress:p=>progress.push(p)});assert.equal(out.durationSeconds,seconds);assert.equal(out.transport,LONG_AUDIO_TRANSPORT);assert.equal(out.bytes,w.length);assert.equal(progress.at(-1).sent,w.length);assert.equal(out.audioUrl,'/api/audio/'+clip.transfer.id);assert.equal((await api('/api/audio-upload/'+clip.transfer.id+'/finish',{method:'POST',headers:hdr})).audioUrl,out.audioUrl);assert.equal((await post('/api/audio-upload/'+clip.transfer.id+'/cancel',token)).status,409);
  const uploadMs=performance.now()-t0;let downloaded=0;const back=await fetchLongWav(out.audioUrl,{fetchImpl:pub,onProgress:p=>{downloaded=p.loaded;}});assert.equal(back.size,w.length);assert.equal(downloaded,w.length);assert.equal(hash(Buffer.from(await back.arrayBuffer())),hash(w));
  const reconstructedMs=performance.now()-t0-uploadMs;const direct=await pub(out.audioUrl);assert.equal(direct.status,200);assert.equal(direct.headers.get('content-type'),'audio/wav');assert.equal(hash(Buffer.from(await direct.arrayBuffer())),hash(w));
  const range=await pub(out.audioUrl,{headers:{Range:'bytes='+(LONG_CHUNK_BYTES-5)+'-'+(LONG_CHUNK_BYTES+8)}});assert.equal(range.status,206);assert.deepEqual(Buffer.from(await range.arrayBuffer()),w.subarray(LONG_CHUNK_BYTES-5,LONG_CHUNK_BYTES+9));assert.equal(range.headers.get('content-range'),'bytes '+(LONG_CHUNK_BYTES-5)+'-'+(LONG_CHUNK_BYTES+8)+'/'+w.length);
  const suffix=await pub(out.audioUrl,{headers:{Range:'bytes=-5'}});assert.deepEqual(Buffer.from(await suffix.arrayBuffer()),w.subarray(-5));assert.equal((await pub(out.audioUrl,{headers:{Range:'bytes='+w.length+'-'}})).status,416);
  const track=savedLocalTrack(clip,out,0,'Original synthetic script');assert.equal(track.audioTransport,LONG_AUDIO_TRANSPORT);assert.equal(track.audioUrl,out.audioUrl);
  console.log('Workerd duration='+seconds+'s bytes='+w.length+' requests='+calls+' upload='+Math.round(uploadMs)+'ms client reconstruction='+Math.round(reconstructedMs)+'ms SHA256='+hash(w));
 }
 assert.equal(LONG_WAV_BYTES,5760044);
});

test('real Workerd: authentication, consent, invalid/conflicting parts, cancellation, stale expiry, no publication',async()=>{
 const t=await actor('teacher','controls'),other=await actor('teacher','other'),student=await actor('student','student'),w=bytes(60),db=await mf.getD1Database('DB');
 assert.equal((await start(student,w)).status,403);assert.equal((await post('/api/audio-upload/start',other,w.subarray(0,44),{'Content-Type':'application/octet-stream'})).status,403);
 const res=await start(t,w);assert.equal(res.status,201);const {uploadId:id}=await res.json();assert.equal((await put(other,id,0,w.subarray(0,LONG_CHUNK_BYTES).toString('base64'))).status,404);
 assert.equal((await put(t,id,0,'invalid')).status,422);const corrupted=Buffer.from(w.subarray(0,LONG_CHUNK_BYTES));corrupted[0]=0;assert.equal((await put(t,id,0,corrupted.toString('base64'))).status,422);
 const encoded=w.subarray(0,LONG_CHUNK_BYTES).toString('base64');assert.equal((await put(t,id,0,encoded)).status,200);assert.equal((await put(t,id,0,encoded)).status,200);corrupted[0]=w[0];corrupted[52]^=1;assert.equal((await put(t,id,0,corrupted.toString('base64'))).status,409);assert.equal((await post('/api/audio-upload/'+id+'/finish',t)).status,409);assert.equal((await post('/api/audio-upload/'+id+'/cancel',other)).status,404);
 await db.prepare('UPDATE long_audio_uploads SET expires_at=0 WHERE id=?').bind(id).run();assert.equal((await put(t,id,1,w.subarray(LONG_CHUNK_BYTES,2*LONG_CHUNK_BYTES).toString('base64'))).status,410);assert.equal((await post('/api/audio-upload/'+id+'/finish',t)).status,410);
 const next=await start(t,w);assert.equal(next.status,201);assert.equal((await db.prepare('SELECT count(*) n FROM audio_clips WHERE id=?').bind(id).first()).n,0);assert.equal(await db.prepare('SELECT * FROM long_audio_uploads WHERE id=?').bind(id).first(),null);const {uploadId:newId}=await next.json();assert.equal((await put(t,newId,0,encoded)).status,200);assert.equal((await post('/api/audio-upload/'+newId+'/cancel',t)).status,200);assert.equal((await pub('/api/audio/'+newId)).status,404);assert.equal((await db.prepare('SELECT count(*) n FROM audio_clips WHERE id=?').bind(newId).first()).n,0);
 const oversize=bytes(121);assert.equal((await start(t,oversize)).status,413);
});

test('real Workerd: old WAV and MP3 rows with 49,152-byte chunk size still have exact full and range playback',async()=>{
 const db=await mf.getD1Database('DB');for(const [id,mime,b]of [['01111111-1111-1111-1111-111111111111','audio/wav',bytes(3)],['02222222-2222-2222-2222-222222222222','audio/mpeg',Buffer.alloc(150003,7)]]){
  for(let offset=0,i=0;offset<b.length;i++,offset+=49152)await db.prepare('INSERT INTO audio_clips (id,chunk_idx,mime_type,data_b64) VALUES (?,?,?,?)').bind(id,i,mime,b.subarray(offset,offset+49152).toString('base64')).run();
  const r=await pub('/api/audio/'+id);assert.equal(r.headers.get('content-type'),mime);assert.deepEqual(Buffer.from(await r.arrayBuffer()),b);
  const range=await pub('/api/audio/'+id,{headers:{Range:'bytes=49149-49157'}});assert.equal(range.status,206);assert.deepEqual(Buffer.from(await range.arrayBuffer()),b.subarray(49149,49158));
 }
});

test('client cancellation after start reply sends no further chunks; long recording remains unpublished',async()=>{
 const token=await actor('teacher','cancel-client'),w=bytes(60),clip={blob:new Blob([w]),seconds:60,bytes:w.length},api=apiFor(token);let current=true,id,cancelDone=false;
 const apiMock=async(path,options)=>{if(path.endsWith('/cancel')){const out=await api(path,options);cancelDone=true;return out;}assert(path.endsWith('/start'),'no chunk after cancellation');const out=await api(path,options);id=out.uploadId;current=false;abandonWavRecording(clip,apiMock);return out;};
 await assert.rejects(uploadWavRecording(clip,{api:apiMock,isCurrent:()=>current}),/отменена/);for(let i=0;i<50&&!cancelDone;i++)await new Promise(r=>setTimeout(r,10));assert(cancelDone);assert.equal((await pub('/api/audio/'+id)).status,404);
});

test('guest network stall aborts and allows retry; parent abort is propagated',async()=>{
 const url='/api/audio/04999999-9999-9999-9999-999999999999';let signals=[];
 const stall=async(_url,{signal})=>new Promise((resolve,reject)=>{signals.push(signal);if(signal.aborted)reject(new DOMException('Aborted','AbortError'));else signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true});});
 await assert.rejects(fetchLongWav(url,{fetchImpl:stall,timeoutMs:20}),/Сеть не ответила/);assert(signals[0].aborted);
 const outer=new AbortController(),pending=fetchLongWav(url,{fetchImpl:stall,signal:outer.signal,timeoutMs:5000});outer.abort();await assert.rejects(pending,/Aborted/);assert(signals[1].aborted);
 // Retrying invokes a new request and succeeds against the real public API.
 const token=await actor('teacher','retry-after-network'),w=bytes(25),clip={blob:new Blob([w]),seconds:25,bytes:w.length},saved=await uploadWavRecording(clip,{api:apiFor(token)});
 await assert.rejects(fetchLongWav(saved.audioUrl,{timeoutMs:20,fetchImpl:(path,opts)=>path.endsWith('/manifest')?pub(path,opts):stall(path,opts)}),/Сеть не ответила/);
 assert.equal(hash(Buffer.from(await (await fetchLongWav(saved.audioUrl,{fetchImpl:pub})).arrayBuffer())),hash(w));
});

test('real Workerd: pending cap is atomic and finish/cancel cannot claim contradictory outcomes',async()=>{
 const capOwner='pending-cap',token=await actor('teacher',capOwner),db=await mf.getD1Database('DB'),w=bytes(25);const expires=Math.floor(Date.now()/1000)+3600;
 for(let i=0;i<6;i++)await db.prepare("INSERT INTO long_audio_uploads (id,owner_id,total_bytes,chunk_count,header_b64,state,expires_at) VALUES (?,?,?,?,?,'pending',?)").bind('cap-'+i,capOwner,w.length,5,w.subarray(0,44).toString('base64'),expires).run();
 assert.equal((await start(token,w)).status,429);assert.equal((await db.prepare('SELECT count(*) n FROM long_audio_uploads WHERE owner_id=?').bind(capOwner).first()).n,6);
 const racer=await actor('teacher','race-finish-cancel'),r=await start(racer,w),{uploadId:id,chunks}=await r.json();assert.equal(r.status,201);
 for(let i=0;i<chunks;i++)assert.equal((await put(racer,id,i,w.subarray(i*LONG_CHUNK_BYTES,(i+1)*LONG_CHUNK_BYTES).toString('base64'))).status,200);
 const [finish,cancel]=await Promise.all([post('/api/audio-upload/'+id+'/finish',racer),post('/api/audio-upload/'+id+'/cancel',racer)]),publicFile=await pub('/api/audio/'+id);
 if(finish.ok){assert.equal(cancel.status,409);assert.equal(publicFile.status,200);assert.equal(hash(Buffer.from(await publicFile.arrayBuffer())),hash(w));}else{assert.equal(cancel.status,200);assert.equal(publicFile.status,404);}
});
