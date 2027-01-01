const encoder = new TextEncoder();
const WEBAPP_MAX_AGE = 15 * 60;
export const byteLength = value => encoder.encode(value).length;
export const idString = value => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? String(value) : null;
export const opaqueId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,48}$/.test(value) ? value : null;
export const botTokenOk = value => typeof value === 'string' && /^\d{1,20}:[A-Za-z0-9_-]{20,128}$/.test(value);
export const webhookSecretOk = value => typeof value === 'string' && /^[A-Za-z0-9_-]{32,256}$/.test(value);
export function timingEqual(a,b){
  if(typeof a!=='string'||typeof b!=='string'||a.length>256||b.length>256)return false;
  const x=encoder.encode(a),y=encoder.encode(b);let diff=x.length^y.length;
  for(let i=0;i<Math.max(x.length,y.length);i++)diff|=(x[i]||0)^(y[i]||0);
  return diff===0;
}
async function hmac(keyBytes, message){
  const key=await crypto.subtle.importKey('raw',keyBytes,{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(message)));
}
export function hex(bytes){return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');}
export async function shortDigest(value){return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value)))).slice(0,10);}
// Telegram's signed initData is the only client-side credential. Verify exact
// decoded query values, reject ambiguous duplicate fields, and do not trust
// initDataUnsafe, chat IDs, names, session state, or identity in JSON body.
export async function verifyInitData(raw,botToken,now=Math.floor(Date.now()/1000)){
  if(!botTokenOk(botToken)||typeof raw!=='string'||!raw||byteLength(raw)>8192)return null;
  const fields=new Map();
  try{
    const decode=x=>decodeURIComponent(x.replace(/\+/g,' '));
    for(const segment of raw.split('&')){
      const idx=segment.indexOf('=');if(idx<1)return null;
      const name=decode(segment.slice(0,idx)),value=decode(segment.slice(idx+1));
      if(!/^[a-zA-Z0-9_]{1,64}$/.test(name)||fields.has(name)||/[\r\n]/.test(value))return null;
      fields.set(name,value);
    }
    const hash=fields.get('hash'),date=fields.get('auth_date');
    if(!/^[0-9a-f]{64}$/.test(hash||'')||!/^\d{1,12}$/.test(date||''))return null;
    const stamp=Number(date);if(!Number.isSafeInteger(stamp)||stamp>now+30||now-stamp>WEBAPP_MAX_AGE)return null;
    const data=[...fields].filter(([key])=>key!=='hash').sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>`${k}=${v}`).join('\n');
    const key=await hmac(encoder.encode('WebAppData'),botToken);
    const expected=hex(await hmac(key,data));if(!timingEqual(hash,expected))return null;
    const user=JSON.parse(fields.get('user')||'null');
    const telegramUserId=idString(user?.id);
    if(!telegramUserId||user.is_bot===true)return null;
    return {telegramUserId,chatId:telegramUserId};
  }catch{return null;}
}
export async function boundedJson(request,max=16384){
  if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw Object.assign(new Error('json'),{status:415});
  const header=request.headers.get('content-length');if(header&&(!/^\d+$/.test(header)||Number(header)>max))throw Object.assign(new Error('size'),{status:413});
  if(!request.body)throw Object.assign(new Error('json'),{status:400});
  const reader=request.body.getReader(),chunks=[];let total=0;
  try{
    while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max){await reader.cancel();throw Object.assign(new Error('size'),{status:413});}chunks.push(value);}
    const bytes=new Uint8Array(total);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength;}
    const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('shape');return data;
  }catch(e){if(e?.status)throw e;throw Object.assign(new Error('json'),{status:400});}
}
