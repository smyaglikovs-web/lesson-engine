// Independent PCM/WAV parser: no TTS SDK or third-party binary is distributed.
import {LONG_WAV_SECONDS,SHORT_WAV_BYTES,LONG_AUDIO_TRANSPORT} from '../../audioWavPlan.js';
export const WAV_MAX_SECONDS=LONG_WAV_SECONDS;
export const WAV_MAX_INPUT_BYTES=44+24000*4*WAV_MAX_SECONDS+65536;
export const WAV_MAX_OUTPUT_BYTES=44+24000*2*WAV_MAX_SECONDS;
const SAMPLE_RATE=24000;
export function normalizeLocalWav(buffer){
 if(!(buffer instanceof ArrayBuffer)||buffer.byteLength<46||buffer.byteLength>WAV_MAX_INPUT_BYTES)throw Error('Размер WAV превышает допустимый. Используйте запись до 120 секунд.');
 const v=new DataView(buffer),tag=i=>String.fromCharCode(v.getUint8(i),v.getUint8(i+1),v.getUint8(i+2),v.getUint8(i+3));
 if(tag(0)!=='RIFF'||tag(8)!=='WAVE'||v.getUint32(4,true)!==buffer.byteLength-8)throw Error('Повреждённый или неподдерживаемый WAV.');
 let format=null,data=null;
 for(let offset=12;offset<buffer.byteLength;){
  if(offset+8>buffer.byteLength)throw Error('Некорректный заголовок WAV.');
  const name=tag(offset),size=v.getUint32(offset+4,true),start=offset+8,end=start+size,padded=end+(size&1);
  if(end>buffer.byteLength||padded>buffer.byteLength)throw Error('Некорректный размер WAV.');
  if(name==='fmt '){if(format||size<16||size>64)throw Error('Некорректный формат WAV.');format={code:v.getUint16(start,true),channels:v.getUint16(start+2,true),rate:v.getUint32(start+4,true),byteRate:v.getUint32(start+8,true),align:v.getUint16(start+12,true),bits:v.getUint16(start+14,true)};}
  if(name==='data'){if(data)throw Error('Некорректные данные WAV.');data={start,size};}
  offset=padded;
 }
 if(!format||!data||format.channels!==1||format.rate!==SAMPLE_RATE||!((format.code===1&&format.bits===16)||(format.code===3&&format.bits===32))||format.align!==format.bits/8||format.byteRate!==SAMPLE_RATE*format.align||!data.size||data.size%format.align)throw Error('Нужен WAV mono, 24 кГц, PCM16 или Float32 (формат Kokoro).');
 const samples=data.size/format.align,seconds=samples/SAMPLE_RATE;
 if(seconds>WAV_MAX_SECONDS)throw Error('Запись длиннее 120 секунд. Создайте несколько коротких аудиоблоков.');
 const output=new ArrayBuffer(44+2*samples),out=new DataView(output);const write=(i,s)=>{for(let k=0;k<s.length;k++)out.setUint8(i+k,s.charCodeAt(k));};
 write(0,'RIFF');out.setUint32(4,output.byteLength-8,true);write(8,'WAVE');write(12,'fmt ');out.setUint32(16,16,true);out.setUint16(20,1,true);out.setUint16(22,1,true);out.setUint32(24,24000,true);out.setUint32(28,48000,true);out.setUint16(32,2,true);out.setUint16(34,16,true);write(36,'data');out.setUint32(40,samples*2,true);
 for(let i=0;i<samples;i++){if(format.code===1){out.setInt16(44+2*i,v.getInt16(data.start+2*i,true),true);continue;}let x=v.getFloat32(data.start+4*i,true);if(!Number.isFinite(x))throw Error('Некорректные значения сигнала в записи.');x=Math.max(-1,Math.min(1,x));out.setInt16(44+2*i,Math.round(x*(x<0?32768:32767)),true);}
 return {wav:output,seconds,bytes:output.byteLength,sourceFormat:format.code===3?'float32':'pcm16'};
}
export function savedLocalTrack(clip,response,index,text){
 if(response?.success!==true||response?.engine!=='kokoro-local'||response?.visibility!=='public-by-id'||response?.bytes!==clip.bytes||!Number.isFinite(response?.durationSeconds)||Math.abs(response.durationSeconds-clip.seconds)>.01||!/^\/api\/audio\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(response?.audioUrl||''))throw Error('Сервер не подтвердил сохранение записи.');
 // The file's voice cannot be inferred. Don't claim a particular engine/voice generated it.
 if(clip.bytes>SHORT_WAV_BYTES&&response.transport!==LONG_AUDIO_TRANSPORT)throw Error('Сервер не подтвердил полную запись.');
 return {id:index+1,title:'Часть '+(index+1),text,audioUrl:response.audioUrl,engine:'uploaded-wav',durationSeconds:clip.seconds,...(response.transport===LONG_AUDIO_TRANSPORT?{audioTransport:LONG_AUDIO_TRANSPORT}:{})};
}
