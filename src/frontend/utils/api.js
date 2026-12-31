export function getAuthToken() {
  if (typeof window === 'undefined') return '';
  try{return localStorage.getItem('auth_jwt')||localStorage.getItem('teacher_jwt')||'';}catch{return '';}
}

export function clearAuthTokens(){for(const key of ['teacher_jwt','auth_jwt'])try{localStorage.removeItem(key);}catch{}}

export function getAuthHeaders(extra = {}) {
  const token = getAuthToken();
  const headers = {
    'Content-Type': 'application/json',
    ...extra
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export async function apiFetch(url, options = {}) {
  const {headers:customHeaders={},timeoutMs=url.startsWith('/api/ai/')?65000:35000,signal,auth=true,...rest}=options;

  const controller = new AbortController();
  let timedOut=false;
  const abort=()=>controller.abort();
  if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
  const timerId=setTimeout(()=>{timedOut=true;abort();},timeoutMs);

  try {
    const res = await fetch(url, {
      ...rest,
      signal: controller.signal,
      headers:auth?getAuthHeaders(customHeaders):{'Content-Type':'application/json',...customHeaders}
    });

    let data=null,invalidJson=false;
    try{data=await res.json();}catch(err){if(controller.signal.aborted)throw err;invalidJson=true;}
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
    if(timedOut)throw Error(`Превышено время ожидания ответа от сервера (${timeoutMs/1000} сек). Попробуйте ещё раз.`);
    if(controller.signal.aborted)throw Error('Запрос отменён.');
    throw err;
  } finally {
    clearTimeout(timerId);signal?.removeEventListener('abort',abort);
  }
}
