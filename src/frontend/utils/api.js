export function getAuthToken() {
  if (typeof window === 'undefined') return '';
  try{return localStorage.getItem('auth_jwt')||localStorage.getItem('teacher_jwt')||'';}catch{return '';}
}

// A tab must never adopt another tab's token while still rendering an earlier
// identity. Bind only after the server verifies the account (or the guest state).
// Account changes cause a fresh document/app bootstrap, not reuse of old UI closures.
let boundToken=null;
let sessionRevision=0;
export function getBoundAuthToken(){return boundToken;}
export function invalidateAuthSession(){boundToken=null;sessionRevision++;}
export function bindAuthSession(token){
  if(typeof token!=='string'||getAuthToken()!==token){invalidateAuthSession();return false;}
  boundToken=token;sessionRevision++;return true;
}
export function isAuthSessionCurrent(){return boundToken!==null&&boundToken===getAuthToken();}
function sessionChanged(){
  return Object.assign(new Error('Аккаунт изменился в другой вкладке. Обновите страницу.'),{code:'auth_session_changed'});
}
function captureSession(){
  if(!isAuthSessionCurrent())throw sessionChanged();
  return {token:boundToken,revision:sessionRevision};
}
function assertSession(snapshot){
  if(snapshot.revision!==sessionRevision||snapshot.token!==boundToken||!isAuthSessionCurrent())throw sessionChanged();
}
export function clearAuthTokens(expectedToken=getAuthToken()){
  invalidateAuthSession();
  if(getAuthToken()!==expectedToken)return false; // do not clear another tab's newer login
  for(const key of ['teacher_jwt','auth_jwt'])try{localStorage.removeItem(key);}catch{}
  return getAuthToken()==='';
}
function authHeaders(token,extra={}){
  const headers={'Content-Type':'application/json',...extra};
  for(const key of Object.keys(headers))if(key.toLowerCase()==='authorization')delete headers[key];
  if(token)headers.Authorization=`Bearer ${token}`;
  return headers;
}
export function getAuthHeaders(extra = {}) {
  const snapshot=captureSession();
  return authHeaders(snapshot.token,extra);
}

export async function apiFetch(url, options = {}) {
  const {headers:customHeaders={},timeoutMs=url.startsWith('/api/ai/')?65000:35000,signal,auth=true,...rest}=options;
  // Capture before the fetch; an old UI never gets the new stored token.
  // auth:false is for explicit login or /auth/me verification only.
  const snapshot=auth?captureSession():null;
  const controller = new AbortController();
  let timedOut=false;
  const abort=()=>controller.abort();
  if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
  const timerId=setTimeout(()=>{timedOut=true;abort();},timeoutMs);

  try {
    const res = await fetch(url, {
      ...rest,
      signal: controller.signal,
      headers:snapshot?authHeaders(snapshot.token,customHeaders):{'Content-Type':'application/json',...customHeaders}
    });

    if(snapshot)assertSession(snapshot);
    let data=null,invalidJson=false;
    try{data=await res.json();}catch(err){if(controller.signal.aborted)throw err;invalidJson=true;}
    if(snapshot)assertSession(snapshot);
    if(controller.signal.aborted)throw new DOMException('Aborted','AbortError');

    if (!res.ok) {
      const message = data?.error || data?.message || `Request failed (${res.status})`;
      const error = new Error(message);
      error.status = res.status;
      error.data = data;
      throw error;
    }

    if(invalidJson&&res.status!==204)throw Error('Сервер вернул неполный или некорректный ответ. Попробуйте ещё раз.');
    return data;
  } catch (err) {
    // A stale 401/403 or successful mutation must not reset or modify the
    // newer account's UI. A request already transmitted used its OLD token.
    if(snapshot)assertSession(snapshot);
    if(timedOut)throw Error(`Превышено время ожидания ответа от сервера (${timeoutMs/1000} сек). Попробуйте ещё раз.`);
    if(controller.signal.aborted)throw Error('Запрос отменён.');
    throw err;
  } finally {
    clearTimeout(timerId);signal?.removeEventListener('abort',abort);
  }
}
