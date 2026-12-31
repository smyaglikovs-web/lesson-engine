import { inferenceMode, privateRequest } from './privateInference.js';

const GROQ_DEFAULT_COMPLETION_CAP = 850;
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
export function freeAiStatus(env) {
  const mode=inferenceMode(env), local=localAiStatus(env);
  if(mode==='disabled') return {mode,local:{text:false,vision:false,tts:false},hostedRequiresConsent:true,providers:[]};
  const providers=[];
  if (local.text||local.vision||local.tts) providers.push({provider:'private',...local});
  if (mode!=='private') {
    const text=!!(router(env,'text')||router(env,'text',true)), vision=!!(router(env,'vision')||router(env,'vision',true));
    if(text||vision) providers.push({provider:'openrouter',text,vision,tts:false});
    if(groqEnabled(env)&&groqCompletionCap(env)>0) providers.push({provider:'groq',text:true,vision:env.GROQ_FREE_MODEL==='qwen/qwen3.8-27b',tts:false,maxCompletionTokens:groqCompletionCap(env),progressiveLesson:progressiveGroqEnabled(env),scaffold:progressiveGroqEnabled(env)});
    if(cloudflareFreeEnabled(env)) providers.push({provider:'cloudflare',text:true,vision:false,tts:true});
  }
  return {mode,local,hostedRequiresConsent:true,providers};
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
    const response=await fetch(url,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',...headers},
      body:JSON.stringify(payload),signal:controller.signal});
    if(!response.ok)throw wrapError(response);
    return await readJson(response);
  } finally {clearTimeout(timer);}
}
function openAiText(result) {
  const choice=result?.choices?.[0];
  if(['length','error','content_filter'].includes(choice?.finish_reason)||choice?.message?.refusal)throw Error('Incomplete output');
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

// Free-only routing. A provider key or Workers binding is NOT permission to
// incur charges or send teacher material. Every hosted path needs per-request
// consent and its own operator-controlled effective free-capability gate.
export async function inferFree(env,{systemPrompt,userContent,maxTokens=2600,expectJson=true,acceptRaw,allowHosted=false,groqCompact=false}) {
  const mode=inferenceMode(env), multimodal=Array.isArray(userContent), local=localAiStatus(env);
  const failed=(error,code,isFallback=false,retryAfterSeconds)=>({data:null,error,code,isFallback,...(retryAfterSeconds?{retryAfterSeconds}:{})});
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
        utf8Bytes(systemPrompt)+utf8Bytes(userContent)+GROQ_DEFAULT_COMPLETION_CAP<=6000;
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
    if(!multimodal&&cloudflareFreeEnabled(env)) {
      // Only these audited model IDs are eligible; no arbitrary paid model config.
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
  const budgetMessage='Для этого запроса недостаточен настроенный безопасный лимит Groq. Используйте другой настроенный бесплатный провайдер или создавайте материал отдельными небольшими блоками. Платные модели не вызывались.';
  if(!candidates.length) {
    if(groqBudgetSkipped)return failed(budgetMessage,'provider_unavailable');
    if(mode==='private')return failed(multimodal?'Частная модель изображений не настроена.':'Частная текстовая модель не настроена.','provider_not_configured');
    if(!allowCloud)return failed('Локальный ИИ не настроен. Для бесплатного облачного ИИ требуется явное согласие и настройка преподавателем.','hosted_consent_required');
    return failed('Нет настроенного бесплатного провайдера с жёстким ограничением стоимости. Проверьте настройки ИИ.','provider_not_configured');
  }
  const deadline=Date.now()+48000, skipped=new Set();
  let attempts=0,quota=false,retryAfterSeconds;
  for(const candidate of candidates) {
    const remaining=deadline-Date.now();
    if(remaining<1500||attempts>=5)break;
    if(skipped.has(candidate.provider))continue;
    attempts++;
    try {
      const raw=await candidate.invoke(Math.min(candidate.ms,remaining));
      const data=acceptRaw(raw);
      if(data)return {data,provider:candidate.provider,model:candidate.model,isFallback:attempts>1};
    } catch (error) {
      if ([402,429].includes(error?.status)||quotaError(error)) {
        skipped.add(candidate.provider);quota=true;
        if(error?.retryAfterSeconds)retryAfterSeconds=retryAfterSeconds?Math.min(retryAfterSeconds,error.retryAfterSeconds):error.retryAfterSeconds;
      }
    }
  }
  if(quota)return failed('Бесплатный лимит исчерпан или провайдер недоступен. Платные модели не вызывались. Черновик сохраните и повторите позже.'+(retryAfterSeconds?` Один из провайдеров рекомендует подождать ${retryAfterSeconds} сек.`:''),'free_quota',attempts>1,retryAfterSeconds);
  if(groqBudgetSkipped)return failed(budgetMessage,'provider_unavailable',attempts>1);
  return failed(mode==='private'||!allowCloud?'Локальная модель недоступна или вернула неполный результат. Внешние сервисы не вызывались.':'Бесплатные модели недоступны или вернули неполный результат. Платные модели не вызывались. Попробуйте меньший запрос.','provider_unavailable',attempts>1);
}

// User explicitly selected the slow progressive Groq path. It makes exactly
// one request and never falls through to any other service, regardless of
// configured keys. Retry/cooldown are client-visible, never a Worker sleep.
export async function inferProgressiveGroq(env,{systemPrompt,userContent,allowHosted,acceptRaw}) {
  const fail=(error,code,retryAfterSeconds)=>({error,code,...(retryAfterSeconds?{retryAfterSeconds}:{})});
  if(allowHosted!==true)return fail('Для поэтапного Groq необходимо явное согласие на облачную обработку этого материала.','hosted_consent_required');
  if(!progressiveGroqEnabled(env))return fail('Поэтапный Groq Free с включённым ZDR не настроен.','provider_not_configured');
  const budget=Math.min(GROQ_DEFAULT_COMPLETION_CAP,groqCompletionCap(env));
  if(typeof systemPrompt!=='string'||typeof userContent!=='string'||utf8Bytes(systemPrompt)+utf8Bytes(userContent)+budget+100>7900)
    return fail('Материал этапа превышает безопасный объём запроса Groq. Используйте обычный полный режим или меньший исходный материал.','invalid_input');
  const model='qwen/qwen3.8-27b';
  try {
    const result=await postJson('https://api.groq.com/openai/v1/chat/completions',
      {'Authorization':'Bearer '+env.GROQ_API_KEY.trim()}, {model,stream:false,temperature:.3,max_completion_tokens:budget,
        reasoning_effort:'none',reasoning_format:'hidden',response_format:{type:'json_object'},messages:safeMessages(systemPrompt,userContent,true)},10000);
    const raw=openAiText(result), data=acceptRaw(raw);
    return data?{data,provider:'groq',model}:fail('Groq вернул неполный или некорректный этап. Предыдущие этапы сохранены; проверьте материал и повторите этап вручную.','invalid_stage');
  } catch(error) {
    if([402,429].includes(error?.status)||quotaError(error))return fail('Бесплатный лимит Groq исчерпан. Дождитесь указанного интервала и продолжите с этого этапа. Платные модели не вызывались.','free_quota',error?.retryAfterSeconds||60);
    if(error?.message==='Incomplete output')return fail('Ответ Groq не поместился в бесплатный лимит этапа. Предыдущие этапы сохранены; попробуйте повторить этап либо обычный полный режим.','invalid_stage');
    return fail('Groq не ответил или вернул ошибку. Предыдущие этапы сохранены; повторите этап вручную. Другие сервисы и платные модели не вызывались.','provider_unavailable');
  }
}
