import {LOCAL_SCRIPT_MAX_CHARS} from '../../audioWavPlan.js';
import * as ort from 'onnxruntime-web/wasm';
import {KOKORO_REVISION,isKokoroVoice,pcm16Wav,joinKokoroSamples,KOKORO_LOCAL_MAX_TRACKS,KOKORO_LOCAL_MAX_CHUNKS} from './kokoroLocalCore.js';
import {createPermissiveEnglish,encodeKokoroPhones,heartStyleAt} from './kokoroPermissiveG2P.js';
import {preparePinnedModel,checkAsset} from './kokoroPinnedModel.js';
import {MISAKI_DATA,KOKORO_STATIC,LOCAL_TTS_ROOT} from './kokoroPermissiveAssets.js';
const origin=self.location.origin;
ort.env.wasm.wasmPaths=origin+LOCAL_TTS_ROOT+'ort/';ort.env.wasm.numThreads=self.crossOriginIsolated?2:1;ort.env.wasm.proxy=false;
let session=null,phonemize=null,vocab=null,voiceData=null,busy=false;
const post=(type,details={})=>self.postMessage({type,...details});
let staticCachePromise;
async function pinnedLocal(path,entry){
 const url=origin+LOCAL_TTS_ROOT+path;
 const cache=await (staticCachePromise??=(async()=>{try{return await globalThis.caches?.open('lesson-engine-kokoro-misaki-v2');}catch{return null;}})());
 let saved;try{saved=await cache?.match(url);}catch{}
 if(saved){try{return await checkAsset(await saved.arrayBuffer(),entry.bytes,entry.sha256);}catch{try{await cache?.delete(url);}catch{}}}
 const res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer'});if(!res.ok)throw Error('Не удалось загрузить локальный ресурс озвучки.');
 const bytes=await checkAsset(await res.arrayBuffer(),entry.bytes,entry.sha256);
 try{await cache?.put(url,new Response(bytes,{headers:{'Content-Length':String(entry.bytes)}}));}catch{}
 return bytes;
}
const json=buffer=>JSON.parse(new TextDecoder().decode(buffer));
async function loadEnglish(){
 const [gold,silver,taggerModel,tokenizerRules,bartManifest,bartWeights]=await Promise.all(['us_gold.json','us_silver.json','tagger.json','spacy-tokenizer.json','bart-us.json','bart-us.bin'].map(async name=>{const data=await pinnedLocal('misaki/'+name,MISAKI_DATA[name]);return name.endsWith('.json')?json(data):new Float32Array(data);}));
 return createPermissiveEnglish({gold,silver,taggerModel,tokenizerRules,bartManifest,bartWeights});
}
self.onmessage=async({data})=>{
 if(data.type!=='generate'||busy)return;busy=true;
 try{
  const {voice,speed,groups}=data;
  const normalized=t=>t.replace(/\s+/g,' ').trim();
  if(!isKokoroVoice(voice)||speed!==1||!Array.isArray(groups)||!groups.length||groups.length>KOKORO_LOCAL_MAX_TRACKS||groups.some(g=>typeof g?.text!=='string'||!g.text.trim()||g.text.length>LOCAL_SCRIPT_MAX_CHARS||!Array.isArray(g.chunks)||!g.chunks.length||g.chunks.some(c=>typeof c!=='string'||!c.trim()||c.length>350)||normalized(g.chunks.join(' '))!==normalized(g.text))||groups.reduce((n,g)=>n+g.chunks.length,0)>KOKORO_LOCAL_MAX_CHUNKS)throw Error('Неверные параметры локальной озвучки.');
  if(!phonemize){post('lexicon');[phonemize,vocab,voiceData]=await Promise.all([loadEnglish(),pinnedLocal('models/tokenizer.json',KOKORO_STATIC['models/tokenizer.json']).then(x=>json(x).model.vocab),pinnedLocal('voices/af_heart.bin',KOKORO_STATIC['voices/af_heart.bin']).then(x=>new Float32Array(x))]);}
  // Validate all text and phoneme sequences *before* running or downloading the large synthesis model.
  const encoded=groups.map(g=>g.chunks.map(text=>{const {phonemes}=phonemize(text);return encodeKokoroPhones(phonemes,vocab);}));
  if(!session){const model=await preparePinnedModel({onProgress:progress=>post('model-progress',progress)});post('init');session=await ort.InferenceSession.create(model,{executionProviders:['wasm']});}
  for(let i=0;i<groups.length;i++){
   const start=performance.now(),buffers=[];
   for(let j=0;j<encoded[i].length;j++){
    post('synth',{part:i+1,total:groups.length,chunk:j+1,chunks:encoded[i].length});const {ids,phones}=encoded[i][j];
    const {waveform}=await session.run({input_ids:new ort.Tensor('int64',ids,[1,ids.length]),style:new ort.Tensor('float32',heartStyleAt(voiceData,phones),[1,256]),speed:new ort.Tensor('float32',new Float32Array([1]),[1])});
    const samples=waveform?.data;if(!(samples instanceof Float32Array)||!samples.length)throw Error('Неверная запись от локального движка.');buffers.push(samples.slice());
   }
   const samples=joinKokoroSamples(buffers),wav=pcm16Wav(samples,24000);
   self.postMessage({type:'clip',index:i,text:groups[i].text,wav,seconds:samples.length/24000,bytes:wav.byteLength,generationMs:performance.now()-start,revision:KOKORO_REVISION},[wav]);
  }
  post('done');
 }catch(error){post('error',{message:String(error?.message||error)});}finally{busy=false;}
};
