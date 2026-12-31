import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from './src/worker.js';
import { ensureTables } from './src/db/schema.js';
import { signJWT } from './src/api/auth.js';
import { LOCAL_WAV_MAX_BYTES, LOCAL_WAV_MAX_SECONDS, LOCAL_WAV_SHARE_CONSENT, validateLocalWav } from './src/api/localAudioUpload.js';

const secret='synthetic-local-wav-test-secret';
const sqlite=new DatabaseSync(':memory:');
let brokenBatch=false;
const DB={prepare(sql){const stmt=sqlite.prepare(sql);let params=[];return{
  bind(...args){params=args;return this;},
  run(){return stmt.run(...params);},
  first(){return stmt.get(...params);},
  all(){return {results:stmt.all(...params)};}
};},batch(statements){
  sqlite.exec('BEGIN');try{
    const result=[];
    for(const statement of statements){result.push(statement.run());if(brokenBatch)throw Error('synthetic D1 storage failure');}
    sqlite.exec('COMMIT');return result;
  }catch(error){sqlite.exec('ROLLBACK');throw error;}
}};
const env={DB,JWT_SECRET:secret,AI:{run(){throw Error('No AI call in WAV upload');}}};
await ensureTables(env);

function wav(sampleCount=24000){
  const PCM=sampleCount*2, b=Buffer.alloc(44+PCM);
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVE',8);
  b.write('fmt ',12);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);
  b.writeUInt32LE(24000,24);b.writeUInt32LE(48000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
  b.write('data',36);b.writeUInt32LE(PCM,40);
  // Deterministic synthetic test bytes; no recorded voice or external resource.
  for(let i=44;i<b.length;i+=2)b.writeInt16LE((i%200)-100,i);
  return new Uint8Array(b);
}
const rows=()=>sqlite.prepare('SELECT count(*) n FROM audio_clips').get().n;
async function upload(body,{role='teacher',actor='synthetic-audio-teacher',consent=LOCAL_WAV_SHARE_CONSENT,contentType='audio/wav',headers={},useEnv=env,tokenSecret=secret}={}){
  const token=role?await signJWT({role,id:actor,name:'Synthetic user'},tokenSecret):null;
  const req=new Request('https://synthetic.invalid/api/ai/audio-upload',{method:'POST',
    headers:{...(token?{Authorization:'Bearer '+token}:{}),...(contentType?{'Content-Type':contentType}:{}),
      ...(consent?{'X-Audio-Share-Consent':consent}:{}),...headers},body,...(body instanceof ReadableStream?{duplex:'half'}:{})});
  const response=await worker.fetch(req,useEnv);
  return {status:response.status,headers:response.headers,data:await response.json()};
}
const readAudio=(path,range)=>worker.fetch(new Request('https://synthetic.invalid'+path,{headers:range?{Range:range}:{}}),env);

test('auth, explicit public-by-ID consent, exact WAV MIME, and configured JWT are required before any writes',async t=>{
  const before=rows(),body=wav();
  for(const role of ['student',null]){
    const response=await upload(body,{role,actor:'wrong-role'});
    assert.equal(response.status,403);
  }
  assert.equal((await upload(body,{actor:'bad-signature',tokenSecret:'wrong-synthetic-secret'})).status,403);
  for(const consent of ['', 'private', 'yes']){
    const r=await upload(body,{actor:'bad-consent:'+consent,consent});assert.equal(r.status,403);assert.equal(r.data.code,'share_consent_required');assert.equal(r.headers.get('Cache-Control'),'no-store');
  }
  for(const contentType of ['', 'audio/mpeg', 'audio/wav; charset=utf-8']){
    const r=await upload(body,{actor:'wrong-type:'+contentType,contentType});assert.equal(r.status,415);
  }
  t.mock.method(console,'warn',()=>{});
  const missingSecret=await upload(body,{actor:'old-fallback-test',useEnv:{...env,JWT_SECRET:''},tokenSecret:'change-me-in-cloudflare-dashboard-jwt-secret'});
  assert.equal(missingSecret.status,503);assert.equal(rows(),before);
});

test('accepts only canonical 24 kHz mono PCM16, exact RIFF/data lengths, no metadata/trailing chunks',()=>{
  const body=wav(),good=validateLocalWav(body);
  assert.deepEqual(good,{durationSeconds:1,bytes:48044});
  assert.equal(validateLocalWav(new Uint8Array(44)),null);
  assert.equal(validateLocalWav(wav(LOCAL_WAV_MAX_SECONDS*24000+1)),null);
  assert.equal(LOCAL_WAV_MAX_BYTES,1152044);
  const variants=[
    b=>b[0]=0, b=>b[8]=0, b=>b[12]=0, b=>b[36]=0,
    b=>new DataView(b.buffer).setUint32(4,40,true),
    b=>new DataView(b.buffer).setUint32(16,18,true),
    b=>new DataView(b.buffer).setUint16(20,3,true),
    b=>new DataView(b.buffer).setUint16(22,2,true),
    b=>new DataView(b.buffer).setUint32(24,16000,true),
    b=>new DataView(b.buffer).setUint32(28,96000,true),
    b=>new DataView(b.buffer).setUint16(32,4,true),
    b=>new DataView(b.buffer).setUint16(34,24,true),
    b=>new DataView(b.buffer).setUint32(40,47998,true)
  ];
  for(const mutate of variants){const malformed=wav();mutate(malformed);assert.equal(validateLocalWav(malformed),null);}
  const trailing=new Uint8Array(body.length+2);trailing.set(body);assert.equal(validateLocalWav(trailing),null);
  const odd=body.slice(0,-1),dv=new DataView(odd.buffer);dv.setUint32(4,odd.length-8,true);dv.setUint32(40,odd.length-44,true);assert.equal(validateLocalWav(odd),null);
});

test('rejects oversized declared or streamed payload, short/long declared length, corrupt WAV without storage',async()=>{
  const before=rows(),body=wav();
  const declared=await upload(body,{actor:'too-long-header',headers:{'Content-Length':String(LOCAL_WAV_MAX_BYTES+1)}});
  assert.equal(declared.status,413);
  let cancelled=false;
  const streamed=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(LOCAL_WAV_MAX_BYTES));controller.enqueue(new Uint8Array(1));},cancel(){cancelled=true;}});
  const overflow=await upload(streamed,{actor:'too-long-stream'});
  assert.equal(overflow.status,413);assert.ok(cancelled);
  for(const length of [body.length-1,body.length+1,'invalid']){
    const r=await upload(body,{actor:'length:'+length,headers:{'Content-Length':String(length)}});assert.equal(r.status,422);
  }
  body[0]=0;
  assert.equal((await upload(body,{actor:'invalid-magic'})).status,422);
  assert.equal(rows(),before);
});

test('maximum WAV saved atomically in legacy chunks and played anonymously by opaque capability with exact byte ranges',async()=>{
  const before=rows(),body=wav(LOCAL_WAV_MAX_SECONDS*24000),r=await upload(body,{actor:'valid-upload'});
  assert.equal(r.status,201,r.data.error);
  assert.equal(r.headers.get('Cache-Control'),'no-store');
  assert.equal(r.data.success,true);assert.equal(r.data.engine,'kokoro-local');assert.equal(r.data.visibility,'public-by-id');
  assert.equal(r.data.durationSeconds,LOCAL_WAV_MAX_SECONDS);assert.equal(r.data.bytes,LOCAL_WAV_MAX_BYTES);
  assert.match(r.data.audioUrl,/^\/api\/audio\/[a-f0-9-]{36}$/);
  const id=r.data.audioUrl.split('/').at(-1),chunks=sqlite.prepare('SELECT * FROM audio_clips WHERE id=? ORDER BY chunk_idx').all(id);
  assert.equal(chunks.length,Math.ceil(body.length/49152));
  assert.equal(rows()-before,chunks.length);
  assert.ok(chunks.every((c,i)=>c.chunk_idx===i&&c.mime_type==='audio/wav'&&c.data_b64.length<=65536));
  const full=await readAudio(r.data.audioUrl);
  assert.equal(full.status,200);assert.equal(full.headers.get('Content-Type'),'audio/wav');assert.equal(full.headers.get('Accept-Ranges'),'bytes');
  assert.equal(full.headers.get('Cache-Control'),'public, max-age=31536000, immutable');assert.deepEqual(new Uint8Array(await full.arrayBuffer()),body);
  const range=await readAudio(r.data.audioUrl,'bytes=49145-49160');
  assert.equal(range.status,206);assert.equal(range.headers.get('Content-Type'),'audio/wav');
  assert.equal(range.headers.get('Content-Range'),'bytes 49145-49160/'+body.length);
  assert.deepEqual(new Uint8Array(await range.arrayBuffer()),body.slice(49145,49161));
  const suffix=await readAudio(r.data.audioUrl,'bytes=-16');assert.equal(suffix.status,206);assert.deepEqual(new Uint8Array(await suffix.arrayBuffer()),body.slice(-16));
  const retry=await upload(wav(1),{actor:'valid-upload'});assert.equal(retry.status,201);assert.notEqual(retry.data.audioUrl,r.data.audioUrl);
});

test('failed D1 transaction rolls back every new chunk, old MP3 and older WAV still stream unchanged',async()=>{
  const before=rows(),body=wav();
  brokenBatch=true;
  try {const r=await upload(body,{actor:'failed-db'});assert.equal(r.status,503);assert.equal(r.data.code,'audio_storage_unavailable');assert.equal(r.data.audioUrl,undefined);}
  finally{brokenBatch=false;}
  assert.equal(rows(),before);
  const mp3=Buffer.from('ID3 synthetic old clip only');
  sqlite.prepare('INSERT INTO audio_clips(id,chunk_idx,mime_type,data_b64) VALUES(?,?,?,?)').run('legacy-mp3',0,'audio/mpeg',mp3.toString('base64'));
  sqlite.prepare('INSERT INTO audio_clips(id,chunk_idx,mime_type,data_b64) VALUES(?,?,?,?)').run('legacy-wav',0,'audio/wav',Buffer.from(body).toString('base64'));
  const r=await readAudio('/api/audio/legacy-mp3');assert.equal(r.status,200);assert.equal(r.headers.get('Content-Type'),'audio/mpeg');assert.deepEqual(Buffer.from(await r.arrayBuffer()),mp3);
  const old=await readAudio('/api/audio/legacy-wav','bytes=0-43');assert.equal(old.status,206);assert.equal(old.headers.get('Content-Type'),'audio/wav');assert.deepEqual(new Uint8Array(await old.arrayBuffer()),body.slice(0,44));
});

test('separate per-teacher minute/hour upload rate guard throttles stored bytes; other teacher unaffected',async t=>{
  let now=Date.now();t.mock.method(Date,'now',()=>now);
  const body=wav(1),before=rows();
  for(let period=0;period<4;period++){
    for(let i=0;i<3;i++)assert.equal((await upload(body,{actor:'rate-teacher'})).status,201);
    const limited=await upload(body,{actor:'rate-teacher'});assert.equal(limited.status,429);assert.equal(limited.data.code,'audio_upload_rate');assert.ok(limited.data.retryAfterSeconds>0);
    now+=61000;
  }
  const hourly=await upload(body,{actor:'rate-teacher'});assert.equal(hourly.status,429);assert.ok(hourly.data.retryAfterSeconds>3000);
  assert.equal(rows(),before+12);
  const other=await upload(body,{actor:'separate-teacher'});assert.equal(other.status,201);
});
