import { inferenceMode, privateRequest } from './privateInference.js';

const GROQ_DEFAULT_COMPLETION_CAP = 850;
const CF_SINGLE_DEFAULT='@cf/google/gemma-4-26b-a4b-it';
const CF_MODELS = ['@cf/qwen/qwen3.8-27b','@cf/google/gemma-4-26b-a4b-it','@cf/meta/llama-3.3-70b-instruct-fp8-fast'];
const flag = (env,key) => env[key] === 'true';
const configured = value => typeof value === 'string' && value.trim().length>0;
const privateModel = value => configured(value) && !/(?:^|[:/-])cloud(?:$|[:/-])/i.test(value);
const freeModel = value => configured(value) && /^[\w.-]+\/[\w.-]+:free$/.test(value.trim());
const providerSlug = value => configured(value) && /^[\w./-]+$/.test(value.trim());
const privateEndpoint = (url,token) => {
  try {
    const endpoint=new URL(url), local=['localhost','127.0.0.1','[::1]'].includes(endpoint.hostname);
    return !endpoint.username && !endpoint.password && !endpoint.search && !endpoint.hash &&
      (endpoint.protocol==='https:' || local && endpoint.protocol==='http:') && (local || configured(token));
  } catch { return false; }
};
const router = (env,kind,alt=false) => {
  const suffix=kind==='vision'?'VISION':'TEXT';
  const model=env['OPENROUTER_FREE_'+suffix+'_MODEL'+(alt?'_ALT':'')];
  const provider=env['OPENROUTER_FREE_'+suffix+'_PROVIDER'+(alt?'_ALT':'')];
  return flag(env,'AI_ENABLE_OPENROUTER_FREE') && configured(env.OPENROUTER_API_KEY) &&
    freeModel(model) && providerSlug(provider) ? {model:model.trim(),provider:provider.trim()} : null;
};
export function cloudflareFreeEnabled(env) {
  // The binding cannot tell which billing plan is in force. Only enable after
  // an administrator confirms the account itself has a hard Workers Free cap.
  return flag(env,'AI_ENABLE_CLOUDFLARE_FREE_FALLBACK') && flag(env,'AI_CLOUDFLARE_HARD_FREE_CONFIRMED') && !!env.AI;
}
function groqEnabled(env) {
  return flag(env,'AI_ENABLE_GROQ_FREE') && flag(env,'AI_GROQ_HARD_FREE_CONFIRMED') && flag(env,'AI_GROQ_ZDR_CONFIRMED') &&
    configured(env.GROQ_API_KEY) && ['qwen/qwen3.8-27b','openai/gpt-oss-20b','openai/gpt-oss-120b'].includes(env.GROQ_FREE_MODEL);
}
// The dashboard's total TPM is not an output allowance. Some Free accounts
// also have an organization-level 1,000 output-tokens/minute quota. Use a
// conservative request ceiling, not a claim about the current available quota.
function groqCompletionCap(env) {
  const raw=env.GROQ_FREE_MAX_COMPLETION_TOKENS;
  if(raw==null||raw==='')return GROQ_DEFAULT_COMPLETION_CAP;
  if(!/^\d+$/.test(String(raw)))return 0;
  const cap=Number(raw);
  if(!Number.isSafeInteger(cap)||cap<100||cap>3800)return 0;
  return cap>GROQ_DEFAULT_COMPLETION_CAP&&!flag(env,'AI_GROQ_OUTPUT_LIMIT_CONFIRMED')?GROQ_DEFAULT_COMPLETION_CAP:cap;
}
const utf8Bytes = value => new TextEncoder().encode(value).length;
export const progressiveGroqEnabled=env=>!['private','disabled'].includes(inferenceMode(env))&&groqEnabled(env)&&
  env.GROQ_FREE_MODEL==='qwen/qwen3.8-27b'&&groqCompletionCap(env)>=750&&typeof env.JWT_SECRET==='string'&&env.JWT_SECRET.trim().length>=16;

export function localAiStatus(env) {
  const endpoint=privateEndpoint(env.PRIVATE_TEXT_BASE_URL,env.PRIVATE_TEXT_TOKEN);
  return {text:!!(endpoint&&privateModel(env.PRIVATE_TEXT_MODEL)),vision:!!(endpoint&&privateModel(env.PRIVATE_VISION_MODEL)),
    tts:!!(privateEndpoint(env.PRIVATE_TTS_BASE_URL,env.PRIVATE_TTS_TOKEN)&&privateModel(env.PRIVATE_TTS_MODEL))};
}
// Word Lab only: preconfigured, explicitly attested free providers. A pinned
// OpenRouter endpoint must additionally pass a fresh zero-price preflight.
const VOCAB_PROVIDER_ORDER=Object.freeze(['groq','openrouter','cloudflare']);
function vocabRouter(env){return flag(env,'AI_OPENROUTER_HARD_FREE_CONFIRMED')&&flag(env,'AI_OPENROUTER_ZDR_CONFIRMED')?(router(env,'text')||router(env,'text',true)):null;}
export function vocabFreeProviders(env){
  if(['private','disabled'].includes(inferenceMode(env))||typeof env.JWT_SECRET!=='string'||env.JWT_SECRET.trim().length<16)return [];
  return VOCAB_PROVIDER_ORDER.filter(provider=>provider==='groq'?progressiveGroqEnabled(env):provider==='openrouter'?!!vocabRouter(env):cloudflareFreeEnabled(env)&&typeof env.AI?.run==='function');
}
export function freeAiStatus(env) {
  const mode=inferenceMode(env), local=localAiStatus(env);
  if(mode==='disabled') return {mode,local:{text:false,vision:false,tts:false},hostedRequiresConsent:true,providers:[],vocabProviders:[]};
  const providers=[];
  if (local.text||local.vision||local.tts) providers.push({provider:'private',...local,fullLesson:local.text});
  if (mode!=='private') {
    const text=!!(router(env,'text')||router(env,'text',true)), vision=!!(router(env,'vision')||router(env,'vision',true));
    if(text||vision) providers.push({provider:'openrouter',text,vision,tts:false,fullLesson:text});
    if(groqEnabled(env)&&groqCompletionCap(env)>0) providers.push({provider:'groq',text:true,vision:env.GROQ_FREE_MODEL==='qwen/qwen3.8-27b',tts:false,maxCompletionTokens:groqCompletionCap(env),progressiveLesson:progressiveGroqEnabled(env),scaffold:progressiveGroqEnabled(env),fullLesson:groqCompletionCap(env)>=3600});
    if(cloudflareFreeEnabled(env)) providers.push({provider:'cloudflare',text:true,vision:false,tts:true,scaffoldFallback:typeof env.JWT_SECRET==='string'&&env.JWT_SECRET.trim().length>=16,fullLesson:true});
  }
  return {mode,local,hostedRequiresConsent:true,providers,vocabProviders:vocabFreeProviders(env)};
}

const quotaError = error => /3036|daily free allocation|\b429\b|\b402\b|rate.?limit|quota/i.test(String(error?.message||error));
function safeMessages(systemPrompt, input, expectJson) {
  const suffix=expectJson?'\nReturn ONLY a valid JSON object.':'';
  return [{role:'system',content:systemPrompt+suffix},{role:'user',content:input}];
}
function wrapError(response) {
  const e=new Error('Provider request failed');e.status=response.status;
  // Groq documents Retry-After in seconds on its 429 responses. Never log
  // response bodies, keys, or arbitrary header content.
  const raw=response.status===429?response.headers.get('Retry-After'):null;
  if(raw&&/^\d+$/.test(raw)){const seconds=Number(raw);if(seconds>=1&&seconds<=86400)e.retryAfterSeconds=seconds;}
  return e;
}
async function readJson(response) {
  if(!response.body) throw Error('Empty response');
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let total=0,text='';
  try {
    while(true) {
      const {done,value}=await reader.read();
      if(done)break;
      total+=value.byteLength;
      if(total>512*1024){await reader.cancel().catch(()=>{});throw Error('AI response too large');}
      text+=decoder.decode(value,{stream:true});
    }
    text+=decoder.decode();
    return JSON.parse(text);
  } finally {reader.releaseLock();}
}
async function postJson(url,headers,payload,ms) {
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),ms);
  try {
    // The deployed compat date predates Workers redirect:'error' support;
    // its runtime throws before making any request. Manual + !ok fails closed
    // on all 3xx without forwarding credentials or source to a new host.
    const response=await fetch(url,{method:'POST',redirect:'manual',headers:{'Content-Type':'application/json',...headers},
      body:JSON.stringify(payload),signal:controller.signal});
    if(!response.ok)throw wrapError(response);
    return await readJson(response);
  } finally {clearTimeout(timer);}
}
function openAiText(result) {
  const choice=result?.choices?.[0];
  if(['length','error','content_filter'].includes(choice?.finish_reason)||choice?.message?.refusal){const error=Error('Incomplete output');error.outputLimit=choice?.finish_reason==='length';throw error;}
  return choice?.message?.content;
}
const validInput = value => {
  if(typeof value==='string')return value.length<=30000;
  if(!Array.isArray(value)||!value.length||value.length>5)return false;
  let bytes=0;
  return value.every(item=>{
    if(item?.type==='text')return typeof item.text==='string'&&item.text.length<=30000;
    const url=item?.image_url?.url;
    if(item?.type!=='image_url'||typeof url!=='string'||url.length>4_194_330||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(url))return false;
    bytes+=url.length;return bytes<=7_000_000;
  });
};
async function raceWithTimeout(promise,ms) {
  let timer;
  try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Timeout')),ms);})]);}
  finally{clearTimeout(timer);}
}

// Safe diagnostic metadata only. Never return/log raw provider body, secret,
// request source, prompt, or arbitrary error text to the teaching client.
function providerDiagnostic(provider,error) {
  const status=Number(error?.status), code=Number(error?.providerCode??error?.code);
  let kind='provider_error';
  if(code===3036||/3036|daily free allocation/i.test(String(error?.message||'')))kind='daily_quota';
  else if(code===3040||/3040|capacity temporarily exceeded/i.test(String(error?.message||'')))kind='busy';
  else if(status===402||status===429)kind='quota';
  else if(status>=300&&status<=399)kind='redirect_rejected';
  else if(status===400||status===422)kind='request_rejected';
  else if(status===401||status===403)kind='access_rejected';
  else if(status>=500&&status<=599)kind='upstream';
  else if(error?.name==='AbortError'||error?.message==='Timeout')kind='timeout';
  else if(error?.name==='SyntaxError'||error?.message==='Empty response'||error?.message==='AI response too large'||error?.message==='Unsupported response'||error?.message==='Incomplete output')kind='invalid_response';
  else if(error?.name==='TypeError')kind='network';
  return {provider,kind,...(Number.isInteger(status)&&status>=300&&status<=599?{httpStatus:status}:{})};
}
export function safeDiagnosticMessage(d) {
  if(!d)return '';
  const name=({cloudflare:'Cloudflare',groq:'Groq',openrouter:'OpenRouter',private:'Приватная модель'})[d.provider]||'ИИ';
  const descriptions={daily_quota:'дневной бесплатный лимит исчерпан',busy:'модель сейчас занята',quota:'временный бесплатный лимит',redirect_rejected:'сервис вернул недопустимое перенаправление',request_rejected:'сервис отклонил формат запроса',access_rejected:'сервис отклонил доступ; требуется проверка настройки владельцем',upstream:'сервис вернул ошибку',timeout:'истекло время ожидания',network:'сервис недоступен по сети',output_limit:'ответ не поместился в безопасный лимит генерации',price_unverified:'нулевая цена и JSON-маршрут не подтверждены',not_configured:'бесплатный маршрут не настроен',invalid_response:'сервис вернул неподдерживаемый ответ',provider_error:'сервис недоступен'};
  return `${name}: ${descriptions[d.kind]||descriptions.provider_error}${d.httpStatus?` (HTTP ${d.httpStatus})`:''}.`;
}
// New separately-consented fallback is pinned to the audited inexpensive
// Workers Free Gemma endpoint. Legacy policy retains its configured ordering.
function singleCloudflareModel() {return CF_SINGLE_DEFAULT;}
async function singleCloudflareRaw(env,model,messages,maxTokens,ms,expectJson=true) {
  // Official Gemma synchronous schema documents JSON-object mode,
  // max_completion_tokens (max_tokens is deprecated) and reasoning control:
  // https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/sync-input.json
  // rejectIfBusy is a binding option (third arg), not a model field. Timeout
  // bounds our wait, not a claim that it cancels already-running inference.
  const response=await raceWithTimeout(env.AI.run(model,{messages,stream:false,temperature:.3,max_completion_tokens:Math.min(maxTokens,3500),store:false,
    ...(expectJson?{response_format:{type:'json_object'}}:{}),
    chat_template_kwargs:{enable_thinking:false}},{rejectIfBusy:true}),ms);
  if(response?.success===false||response?.error){const code=Number(response?.errors?.[0]?.code??response?.error?.code);const error=Error('Workers AI error');error.providerCode=code;
    if(code===3036||code===3040)error.status=429;throw error;}
  // The documented chat completion envelope and binding JSON mode's
  // {response: <string or JSON object>} are the only supported shapes.
  // Keep the existing lesson validator; never search nested arbitrary fields.
  const result=response?.result??response;
  if(Array.isArray(result?.choices)) {
    const choice=result.choices[0];
    if(choice?.finish_reason!=='stop'||choice?.message?.refusal||choice?.message?.tool_calls?.length||typeof choice?.message?.content!=='string')throw Error('Unsupported response');
    return choice.message.content;
  }
  const content=result?.response;
  if(typeof content==='string'||content&&typeof content==='object'&&!Array.isArray(content))return content;
  throw Error('Unsupported response');
}

// Free-only routing. A provider key or Workers binding is NOT permission to
// incur charges or send teacher material. Every hosted path needs per-request
// consent and its own operator-controlled effective free-capability gate.
export async function inferFree(env,{systemPrompt,userContent,maxTokens=2600,expectJson=true,acceptRaw,allowHosted=false,groqCompact=false,cloudflarePolicy='legacy'}) {
  const mode=inferenceMode(env), multimodal=Array.isArray(userContent), local=localAiStatus(env);
  const failed=(error,code,isFallback=false,retryAfterSeconds,diagnostic)=>({data:null,error,code,isFallback,...(retryAfterSeconds?{retryAfterSeconds}:{}),...(diagnostic?{diagnostic}:{})});
  if(mode==='disabled')return failed('Неверный режим ИИ. Проверьте конфигурацию сервера.','provider_not_configured');
  if(typeof systemPrompt!=='string'||systemPrompt.length>24000||!validInput(userContent))return failed('Слишком большой или неподдерживаемый материал для ИИ.','invalid_input');
  const allowCloud=mode!=='private'&&allowHosted===true;
  const messages=safeMessages(systemPrompt,userContent,expectJson);
  const maxOutput=Math.max(100,Math.min(3800,Number(maxTokens)||2600));
  const body=model=>({model,stream:false,temperature:.3,max_tokens:maxOutput,messages,...(expectJson?{response_format:{type:'json_object'}}:{})});
  const candidates=[];
  let groqBudgetSkipped=false;
  if (multimodal?local.vision:local.text) {
    const model=(multimodal?env.PRIVATE_VISION_MODEL:env.PRIVATE_TEXT_MODEL).trim();
    candidates.push({provider:'private',model,ms:24000,invoke:async ms=>openAiText(await privateRequest(env,'chat',body(model),readJson,ms))});
  }
  if(allowCloud) {
    for(const entry of [router(env,multimodal?'vision':'text'),router(env,multimodal?'vision':'text',true)].filter(Boolean)) {
      if(candidates.some(x=>x.provider==='openrouter'&&x.model===entry.model))continue;
      candidates.push({provider:'openrouter',model:entry.model,ms:13000,invoke:async ms=>openAiText(await postJson('https://openrouter.ai/api/v1/chat/completions',
        {'Authorization':'Bearer '+env.OPENROUTER_API_KEY.trim()},{...body(entry.model),
          provider:{only:[entry.provider],allow_fallbacks:false,require_parameters:true,data_collection:'deny',zdr:true,
            max_price:{prompt:0,completion:0,request:0,image:0}}},ms))});
    }
    if(groqEnabled(env)&&(!multimodal||env.GROQ_FREE_MODEL==='qwen/qwen3.8-27b')) {
      const model=env.GROQ_FREE_MODEL, cap=groqCompletionCap(env);
      // Only a bounded, single LEGO operation may use this compact lane. Do
      // not cut documents, podcasts, complete lessons or large block edits.
      // Also preflight a conservative UTF-8 upper estimate for compact input;
      // it is not a tokenizer or a live minute-remaining quota check.
      const compact=groqCompact===true&&!multimodal&&model==='qwen/qwen3.8-27b'&&cap>=750&&maxOutput>cap&&
        utf8Bytes(systemPrompt)+utf8Bytes(userContent)+GROQ_DEFAULT_COMPLETION_CAP+100<=7900;
      const budget=compact?Math.min(cap,GROQ_DEFAULT_COMPLETION_CAP):maxOutput;
      if(!cap||budget>cap)groqBudgetSkipped=true;
      else candidates.push({provider:'groq',model,ms:10000,invoke:async ms=>{
        const {max_tokens,...rest}=body(model);
        const compactMessages=compact?safeMessages(systemPrompt+
          '\nComplete every requested item and preserve all required source facts, without introducing new factual claims about that source; never omit items or shorten the requested task to fit. If a complete response is impossible within the token limit, return {"cannot_fit":true}.',userContent,expectJson):messages;
        return openAiText(await postJson('https://api.groq.com/openai/v1/chat/completions',
          {'Authorization':'Bearer '+env.GROQ_API_KEY.trim()},{...rest,messages:compactMessages,max_completion_tokens:budget,
            reasoning_effort:compact?'none':'low',...(model.startsWith('qwen/')?{reasoning_format:'hidden'}:{include_reasoning:false})},ms));
      }});
    }
    if(!multimodal&&cloudflarePolicy!=='disabled'&&cloudflareFreeEnabled(env)) {
      // The new explicit fallback choice makes at most one call. Existing
      // routes which do not opt into this policy retain their original route.
      if(cloudflarePolicy==='single') {
        const model=singleCloudflareModel();
        candidates.push({provider:'cloudflare',model,ms:16000,invoke:ms=>singleCloudflareRaw(env,model,messages,maxOutput,ms,expectJson)});
      } else {
        const preferred=CF_MODELS.includes(env.AI_CLOUDFLARE_TEXT_MODEL)?env.AI_CLOUDFLARE_TEXT_MODEL:CF_MODELS[0];
        for(const model of [preferred,...CF_MODELS.filter(x=>x!==preferred)]) candidates.push({provider:'cloudflare',model,ms:12000,invoke:async ms=>{
          const r=await raceWithTimeout(env.AI.run(model,{messages,temperature:.3,max_tokens:Math.min(maxOutput,3500),
            ...(model.includes('/qwen/')?{reasoning_effort:'low'}:{})}),ms);
          if(r?.success===false||r?.error){const code=r?.errors?.[0]?.code??r?.error?.code;throw Error(code===3036?'3036 daily free allocation':'Workers AI error');}
          const result=r?.result??r;
          return result?.choices?openAiText(result):result?.response??result;
        }});
      }
    }
  }
  const budgetMessage='Для этого запроса недостаточен настроенный безопасный лимит Groq. Используйте другой настроенный бесплатный провайдер или создавайте материал отдельными небольшими блоками. Платные модели не вызывались.';
  if(!candidates.length) {
    if(groqBudgetSkipped)return failed(budgetMessage,'provider_unavailable');
    if(mode==='private')return failed(multimodal?'Частная модель изображений не настроена.':'Частная текстовая модель не настроена.','provider_not_configured');
    if(!allowCloud)return failed('Локальный ИИ не настроен. Для бесплатного облачного ИИ требуется явное согласие и настройка преподавателем. Если переключателя согласия нет, сохраните черновик и обновите страницу.','hosted_consent_required');
    return failed('Нет настроенного бесплатного провайдера с жёстким ограничением стоимости. Проверьте настройки ИИ.','provider_not_configured');
  }
  const deadline=Date.now()+48000, skipped=new Set(), attemptedProviders=new Set();
  let attempts=0,quota=false,retryAfterSeconds,lastCloudflareDiagnostic,lastDiagnostic,quotaDiagnostic;
  for(const candidate of candidates) {
    const remaining=deadline-Date.now();
    if(remaining<1500||attempts>=5)break;
    if(skipped.has(candidate.provider))continue;
    attempts++;attemptedProviders.add(candidate.provider);
    try {
      const raw=await candidate.invoke(Math.min(candidate.ms,remaining));
      const data=acceptRaw(raw);
      if(data)return {data,provider:candidate.provider,model:candidate.model,isFallback:attempts>1};
      lastDiagnostic={provider:candidate.provider,kind:'invalid_response'};
      if(candidate.provider==='cloudflare')lastCloudflareDiagnostic=lastDiagnostic;
    } catch (error) {
      lastDiagnostic=providerDiagnostic(candidate.provider,error);
      if(candidate.provider==='cloudflare')lastCloudflareDiagnostic=lastDiagnostic;
      if ([402,429].includes(error?.status)||quotaError(error)) {
        skipped.add(candidate.provider);quota=true;quotaDiagnostic=lastDiagnostic;
        if(error?.retryAfterSeconds)retryAfterSeconds=retryAfterSeconds?Math.min(retryAfterSeconds,error.retryAfterSeconds):error.retryAfterSeconds;
      }
    }
  }
  if(quota)return failed('Бесплатный лимит исчерпан или провайдер недоступен. Платные модели не вызывались. Черновик сохраните и повторите позже.'+(retryAfterSeconds?` Один из провайдеров рекомендует подождать ${retryAfterSeconds} сек.`:''),'free_quota',attempts>1,retryAfterSeconds,quotaDiagnostic);
  if(groqBudgetSkipped&&attemptedProviders.has('cloudflare'))return failed('Лимит Groq слишком мал для полного урока. Бесплатный резерв Cloudflare был вызван, но не вернул полный корректный урок. '+safeDiagnosticMessage(lastCloudflareDiagnostic)+' Платные модели не вызывались. Попробуйте стартовый план или ручной LEGO.','provider_unavailable',attempts>1,undefined,lastCloudflareDiagnostic);
  if(groqBudgetSkipped)return failed(budgetMessage,'provider_unavailable',attempts>1);
  return failed((mode==='private'||!allowCloud?'Локальная модель недоступна или вернула неполный результат. Внешние сервисы не вызывались.':'Бесплатные модели недоступны или вернули неполный результат. Платные модели не вызывались. Попробуйте меньший запрос.')+(lastDiagnostic?' '+safeDiagnosticMessage(lastDiagnostic):''),'provider_unavailable',attempts>1,undefined,lastDiagnostic);
}

// User explicitly selected the slow progressive Groq path. It makes exactly
// one request and never falls through to any other service, regardless of
// configured keys. Retry/cooldown are client-visible, never a Worker sleep.
export async function inferProgressiveGroq(env,{systemPrompt,userContent,allowHosted,acceptRaw,useDefaultReasoning=false,reportIncompleteReason=false}) {
  const fail=(error,code,retryAfterSeconds,diagnostic)=>({error,code,...(retryAfterSeconds?{retryAfterSeconds}:{}),...(diagnostic?{diagnostic}:{})});
  if(allowHosted!==true)return fail('Для поэтапного Groq необходимо явное согласие на облачную обработку этого материала.','hosted_consent_required');
  if(!progressiveGroqEnabled(env))return fail('Поэтапный Groq Free с включённым ZDR не настроен.','provider_not_configured');
  const budget=Math.min(GROQ_DEFAULT_COMPLETION_CAP,groqCompletionCap(env));
  if(typeof systemPrompt!=='string'||typeof userContent!=='string'||utf8Bytes(systemPrompt)+utf8Bytes(userContent)+budget+100>7900)
    return fail('Материал этапа превышает безопасный объём запроса Groq. Используйте обычный полный режим или меньший исходный материал.','invalid_input');
  const model='qwen/qwen3.8-27b';
  try {
    const result=await postJson('https://api.groq.com/openai/v1/chat/completions',
      {'Authorization':'Bearer '+env.GROQ_API_KEY.trim()}, {model,stream:false,temperature:.3,max_completion_tokens:budget,
        ...(useDefaultReasoning?{}:{reasoning_effort:'none',reasoning_format:'hidden'}),response_format:{type:'json_object'},messages:safeMessages(systemPrompt,userContent,true)},10000);
    const raw=openAiText(result), data=acceptRaw(raw);
    return data?{data,provider:'groq',model}:fail('Groq вернул неполный или некорректный этап. Предыдущие этапы сохранены; проверьте материал и повторите этап вручную.','invalid_stage');
  } catch(error) {
    if([402,429].includes(error?.status)||quotaError(error))return fail('Бесплатный лимит Groq исчерпан. Дождитесь указанного интервала и продолжите с этого этапа. Платные модели не вызывались.','free_quota',error?.retryAfterSeconds||60);
    if(error?.message==='Incomplete output')return fail('Ответ Groq не поместился в бесплатный лимит этапа. Предыдущие этапы сохранены; попробуйте повторить этап либо обычный полный режим.','invalid_stage',undefined,reportIncompleteReason?{provider:'groq',kind:error.outputLimit?'output_limit':'invalid_response'}:undefined);
    return fail('Groq не ответил или вернул ошибку. Другие сервисы и платные модели не вызывались.','provider_unavailable',undefined,providerDiagnostic('groq',error));
  }
}

// Compact topic-only starter: exact primary Groq, then at most ONE separately
// authorized verified Workers Free request. A provided source never crosses to
// the alternate service. No paid routes, no same-provider retry, no private
// mode fallback. Shared strict validator applies identically to both outputs.
export async function inferCompactFree(env,{systemPrompt,userContent,allowHosted,allowCloudflareFallback,sourceProvided,acceptRaw}) {
  const primary=await inferProgressiveGroq(env,{systemPrompt,userContent,allowHosted,acceptRaw,
    useDefaultReasoning:true});
  if(primary.data)return {...primary,isFallback:false};
  const allowed=allowHosted===true&&allowCloudflareFallback===true&&!sourceProvided&&
    !['private','disabled'].includes(inferenceMode(env))&&cloudflareFreeEnabled(env)&&typeof env.JWT_SECRET==='string'&&env.JWT_SECRET.trim().length>=16&&
    !['invalid_input','hosted_consent_required'].includes(primary.code);
  if(!allowed)return primary;
  const model=singleCloudflareModel(), messages=safeMessages(systemPrompt,userContent,true);
  try {
    const raw=await singleCloudflareRaw(env,model,messages,GROQ_DEFAULT_COMPLETION_CAP,12000),data=acceptRaw(raw);
    if(data)return {data,provider:'cloudflare',model,isFallback:true};
    return {error:'Бесплатный резерв Cloudflare не вернул корректный компактный черновик. Платные модели не вызывались.',code:'invalid_stage',fallbackAttempted:true,diagnostic:{provider:'cloudflare',kind:'invalid_response'}};
  } catch(error) {
    const diagnostic=providerDiagnostic('cloudflare',error),quota=['daily_quota','busy','quota'].includes(diagnostic.kind);
    return {error:'Бесплатный резерв Cloudflare не создал черновик. Платные модели не вызывались.',code:quota?'free_quota':'provider_unavailable',fallbackAttempted:true,diagnostic,...(quota?{retryAfterSeconds:60}:{})};
  }
}

// Free-only, explicitly consented generic vocabulary routing. Never use for
// student submissions, arbitrary source text, documents, vision or TTS.
// A missing provider list intentionally retains the previous Groq-only API.
export async function inferVocabFree(env,{systemPrompt,userContent,allowHosted,allowedProviders,skipProviders,attemptBudget,acceptRaw}) {
  const empty={providerAttempts:0,attemptedProviders:[],exhaustedProviders:[],diagnostics:[]};
  const early=(error,code)=>({error,code,...empty});
  if(allowedProviders===undefined){
    if(skipProviders!==undefined||attemptBudget!==undefined)return early('Выберите разрешённые бесплатные сервисы.','invalid_input');
    return inferProgressiveGroq(env,{systemPrompt,userContent,allowHosted,acceptRaw,useDefaultReasoning:true,reportIncompleteReason:true});
  }
  const validList=list=>Array.isArray(list)&&list.length<=VOCAB_PROVIDER_ORDER.length&&new Set(list).size===list.length&&list.every(p=>VOCAB_PROVIDER_ORDER.includes(p));
  const skipped=skipProviders??[];
  if(!validList(allowedProviders)||!allowedProviders.length||!validList(skipped)||skipped.some(p=>!allowedProviders.includes(p))||!Number.isInteger(attemptBudget)||attemptBudget<1||attemptBudget>VOCAB_PROVIDER_ORDER.length)
    return early('Некорректный выбор бесплатных сервисов или лимит запросов.','invalid_input');
  if(allowHosted!==true)return early('Подтвердите обработку учебных слов выбранными бесплатными сервисами.','hosted_consent_required');
  if(typeof systemPrompt!=='string'||typeof userContent!=='string'||utf8Bytes(systemPrompt)+utf8Bytes(userContent)+GROQ_DEFAULT_COMPLETION_CAP+100>7900)
    return early('Материал превышает безопасный объём короткого запроса. Разделите его; внешние сервисы не вызывались.','invalid_input');
  const configuredProviders=vocabFreeProviders(env),attemptedProviders=[],exhaustedProviders=[],diagnostics=[];
  const metadata=()=>({providerAttempts:attemptedProviders.length,attemptedProviders:[...attemptedProviders],exhaustedProviders:[...exhaustedProviders],diagnostics:[...diagnostics]});
  const failed=(error,code,retryAfterSeconds)=>({error,code,...metadata(),...(retryAfterSeconds?{retryAfterSeconds}:{}),...(diagnostics.length?{diagnostic:diagnostics.at(-1)}:{})});
  const candidates=VOCAB_PROVIDER_ORDER.filter(p=>allowedProviders.includes(p)&&!skipped.includes(p));
  const messages=safeMessages(systemPrompt,userContent,true);
  let quota=false,invalid=false,retryAfterSeconds;
  for(const provider of candidates){
    if(!configuredProviders.includes(provider)){
      exhaustedProviders.push(provider);diagnostics.push({provider,kind:'not_configured'});continue;
    }
    if(attemptedProviders.length>=attemptBudget)break;
    // Candidate attempts include failed metadata preflight, conservatively
    // charging one against the client-approved attempt ceiling even though
    // no inference or teacher material is sent during that preflight.
    attemptedProviders.push(provider);
    let result;
    if(provider==='groq')result=await inferProgressiveGroq(env,{systemPrompt,userContent,allowHosted:true,acceptRaw,useDefaultReasoning:true,reportIncompleteReason:true});
    else {
      const model=provider==='openrouter'?vocabRouter(env)?.model:singleCloudflareModel();
      try {
        let raw;
        if(provider==='openrouter'){
          const selected=vocabRouter(env);
          if(!selected||!await verifyFreeOpenRouterEndpoint(env,selected)){
            result={code:'provider_unavailable',diagnostic:{provider,kind:'price_unverified'}};
          }else{
            // Fixed concrete :free model with a freshly verified pinned
            // endpoint; no models array, plugins, search or provider fallback.
            // Routing price caps re-check pricing atomically at inference time.
            raw=openAiText(await postJson('https://openrouter.ai/api/v1/chat/completions',{'Authorization':'Bearer '+env.OPENROUTER_API_KEY.trim()},
              {model,stream:false,temperature:.3,max_tokens:GROQ_DEFAULT_COMPLETION_CAP,messages,response_format:{type:'json_object'},
                provider:{only:[selected.provider],allow_fallbacks:false,require_parameters:true,data_collection:'deny',zdr:true,max_price:{prompt:0,completion:0,request:0,image:0}}},13000));
          }
        }else raw=await singleCloudflareRaw(env,model,messages,GROQ_DEFAULT_COMPLETION_CAP,12000,true);
        if(!result){const data=acceptRaw(raw);result=data?{data,provider,model}:{code:'invalid_stage',diagnostic:{provider,kind:'invalid_response'}};}
      }catch(error){
        const diagnostic=error?.outputLimit?{provider,kind:'output_limit'}:providerDiagnostic(provider,error);
        const isQuota=['daily_quota','busy','quota'].includes(diagnostic.kind)||quotaError(error);
        // Daily Workers Free allowance resets at UTC midnight; never sleep or
        // retry automatically. Other genuine quota errors use safe Retry-After.
        const dailyWait=diagnostic.kind==='daily_quota'?Math.max(1,Math.ceil((Date.UTC(new Date().getUTCFullYear(),new Date().getUTCMonth(),new Date().getUTCDate()+1)-Date.now())/1000)):undefined;
        result={code:isQuota?'free_quota':error?.message==='Incomplete output'?'invalid_stage':'provider_unavailable',diagnostic,...(isQuota?{retryAfterSeconds:error?.retryAfterSeconds||dailyWait||60}:{})};
      }
    }
    if(result?.data)return {...result,...metadata(),isFallback:provider!=='groq'};
    exhaustedProviders.push(provider);
    const diagnostic=result?.diagnostic||{provider,kind:result?.code==='free_quota'?'quota':result?.code==='invalid_stage'?'invalid_response':'provider_error'};
    diagnostics.push(diagnostic);
    if(result?.code==='free_quota'){
      quota=true;const wait=result.retryAfterSeconds;if(Number.isInteger(wait)&&wait>0)retryAfterSeconds=retryAfterSeconds?Math.min(retryAfterSeconds,wait):wait;
    }
    if(result?.code==='invalid_stage')invalid=true;
  }
  const note=diagnostics.length?' '+diagnostics.map(safeDiagnosticMessage).join(' '):'';
  if(quota)return failed('В разрешённых бесплатных сервисах исчерпан лимит либо не получен результат. Уже подготовленные слова сохранены. Продолжите вручную после указанного интервала; платные модели не вызывались.'+note,'free_quota',retryAfterSeconds||60);
  if(invalid)return failed('Разрешённые бесплатные сервисы не вернули пригодных новых предложений. Предыдущие слова сохранены; платные модели не вызывались.'+note,'invalid_stage');
  return failed((attemptedProviders.length?'Разрешённые бесплатные сервисы недоступны.':'Нет оставшихся настроенных и разрешённых бесплатных сервисов в этом запросе.')+' Предыдущие слова сохранены; платные модели не вызывались.'+note,attemptedProviders.length?'provider_unavailable':'provider_not_configured');
}

// Dynamic endpoint check using only the pinned operator model ID and secret,
// never user text. Model-catalog pricing alone may hide provider-specific fees.
// https://openrouter.ai/docs/api/api-reference/endpoints/list-all-endpoints-for-a-model
// https://openrouter.ai/docs/guides/routing/provider-selection
async function verifyFreeOpenRouterEndpoint(env,entry){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
  try {
    const path=entry.model.split('/').map(encodeURIComponent).join('/');
    const response=await fetch('https://openrouter.ai/api/v1/models/'+path+'/endpoints',{method:'GET',redirect:'manual',signal:controller.signal,
      headers:{'Authorization':'Bearer '+env.OPENROUTER_API_KEY.trim(),'Accept':'application/json','Cache-Control':'no-cache'}});
    if(!response.ok)throw wrapError(response);
    const {data}=await readJson(response);
    // Avoid numeric underflow turning an extremely small nonzero price into 0.
    const zero=v=>typeof v==='string'&&/^(?:0+(?:\.0*)?|\.0+)(?:[eE][+-]?\d+)?$/.test(v.trim())||typeof v==='number'&&v===0;
    return data?.id===entry.model&&Array.isArray(data.endpoints)&&data.endpoints.some(endpoint=>
      endpoint?.model_id===entry.model&&typeof endpoint.tag==='string'&&(entry.provider.includes('/')?endpoint.tag===entry.provider:endpoint.tag.toLowerCase()===entry.provider.toLowerCase())&&
      endpoint.pricing&&typeof endpoint.pricing==='object'&&!Array.isArray(endpoint.pricing)&&zero(endpoint.pricing.prompt)&&zero(endpoint.pricing.completion)&&Object.values(endpoint.pricing).every(zero)&&
      Array.isArray(endpoint.supported_parameters)&&endpoint.supported_parameters.includes('response_format')&&endpoint.supported_parameters.includes('max_tokens')&&
      (!Number.isFinite(endpoint.max_completion_tokens)||endpoint.max_completion_tokens>=GROQ_DEFAULT_COMPLETION_CAP));
  }finally{clearTimeout(timer);}
}
