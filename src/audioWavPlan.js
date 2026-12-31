// Canonical mono PCM16 24kHz WAV. The old raw upload stays bounded at 24s;
// longer files are carried in small, authenticated transport chunks.
export const WAV_SAMPLE_RATE=24000;
export const WAV_HEADER_BYTES=44;
export const SHORT_WAV_SECONDS=24;
export const LONG_WAV_SECONDS=120;
export const SHORT_WAV_BYTES=WAV_HEADER_BYTES+WAV_SAMPLE_RATE*2*SHORT_WAV_SECONDS;
export const LONG_WAV_BYTES=WAV_HEADER_BYTES+WAV_SAMPLE_RATE*2*LONG_WAV_SECONDS;
export const LONG_CHUNK_BYTES=3*98304;
export const LONG_AUDIO_TRANSPORT='chunked-wav-v1';
export const LOCAL_SCRIPT_MAX_CHARS=3600;
export const WAV_SHARE_CONSENT='public-by-id-v1';
export const wavChunkCount=bytes=>Math.ceil(bytes/LONG_CHUNK_BYTES);
export const wavPartBytes=(total,index)=>Math.min(LONG_CHUNK_BYTES,total-index*LONG_CHUNK_BYTES);
export const encodedBytesForRaw=bytes=>Math.ceil(bytes/3)*4;
const ascii=(b,o,s)=>Array.from(s).every((c,i)=>b[o+i]===c.charCodeAt(0));
export function canonicalWavHeader(header,total,maxBytes=LONG_WAV_BYTES){
 if(!(header instanceof Uint8Array)||header.byteLength<WAV_HEADER_BYTES||!Number.isSafeInteger(total)||total<=WAV_HEADER_BYTES||total>maxBytes)return null;
 const v=new DataView(header.buffer,header.byteOffset,header.byteLength),dataBytes=v.getUint32(40,true);
 if(!ascii(header,0,'RIFF')||!ascii(header,8,'WAVE')||!ascii(header,12,'fmt ')||!ascii(header,36,'data')||
 v.getUint32(4,true)!==total-8||v.getUint32(16,true)!==16||v.getUint16(20,true)!==1||v.getUint16(22,true)!==1||
 v.getUint32(24,true)!==WAV_SAMPLE_RATE||v.getUint32(28,true)!==WAV_SAMPLE_RATE*2||v.getUint16(32,true)!==2||
 v.getUint16(34,true)!==16||dataBytes!==total-WAV_HEADER_BYTES||dataBytes%2!==0)return null;
 return {bytes:total,durationSeconds:dataBytes/(WAV_SAMPLE_RATE*2)};
}
export const isAudioId=id=>typeof id==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
