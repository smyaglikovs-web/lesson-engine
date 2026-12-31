import {KOKORO_MODEL_BYTES,KOKORO_MODEL_SHA256,KOKORO_MODEL_URL,KOKORO_REVISION} from './kokoroLocalCore.js';
import {LOCAL_TTS_ROOT} from './kokoroPermissiveAssets.js';
export async function checkAsset(buffer,bytes,sha256,cryptoImpl=globalThis.crypto){
 if(buffer.byteLength!==bytes)throw Error('Размер ресурса Kokoro не совпадает.');const digest=await cryptoImpl.subtle.digest('SHA-256',buffer);const hash=[...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');if(hash!==sha256)throw Error('Проверка целостности ресурса Kokoro не пройдена.');
 return buffer;
}
// Only fixed immutable public model bytes may be downloaded. No authored text or credentials.
export async function preparePinnedModel({origin=self.location.origin,fetchImpl=fetch,cacheStorage=globalThis.caches,cryptoImpl=globalThis.crypto,onProgress=()=>{},modelBytes=KOKORO_MODEL_BYTES,modelHash=KOKORO_MODEL_SHA256}={}){
 const key=`${origin}${LOCAL_TTS_ROOT}model/${KOKORO_REVISION}/model_quantized.onnx`;
 let cache=null;try{cache=await cacheStorage?.open(`lesson-engine-kokoro-${KOKORO_REVISION}`);}catch{/* Memory-only fallback */}
 let response;try{response=await cache?.match(key);}catch{}
 if(response){try{const cached=await response.arrayBuffer();await checkAsset(cached,modelBytes,modelHash,cryptoImpl);onProgress({phase:'cached',loaded:modelBytes,total:modelBytes});return cached;}catch{try{await cache?.delete(key);}catch{}}}
 onProgress({phase:'download',loaded:0,total:modelBytes});
 const res=await fetchImpl(KOKORO_MODEL_URL,{method:'GET',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'follow'});
 if(!res.ok||!res.body)throw Error('Не удалось скачать открытую модель Kokoro. Попробуйте позже; текст никуда не отправлялся.');
 const reader=res.body.getReader(),bytes=new Uint8Array(modelBytes);let loaded=0,lastReported=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;if(loaded+value.byteLength>modelBytes)throw Error('Размер модели Kokoro превышает ожидаемый.');bytes.set(value,loaded);loaded+=value.byteLength;if(loaded===modelBytes||loaded-lastReported>=1024*1024){lastReported=loaded;onProgress({phase:'download',loaded,total:modelBytes});}}}catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
 if(loaded!==modelBytes)throw Error('Загрузка модели Kokoro не завершена.');onProgress({phase:'verify',loaded,total:modelBytes});await checkAsset(bytes.buffer,modelBytes,modelHash,cryptoImpl);
 try{await cache?.put(key,new Response(bytes.buffer,{headers:{'Content-Type':'application/octet-stream','Content-Length':String(modelBytes)}}));}catch{/* Memory-only fallback; current session remains functional. */}
 return bytes.buffer;
}
