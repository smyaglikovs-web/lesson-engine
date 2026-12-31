// Test-only, actual bundled Workerd + local D1. No live AI/network services,
// no production credentials/data. The only possible Groq call is intercepted.
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,join,extname} from 'node:path';
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';
import {signJWT} from '../../src/api/auth.js';
const secret='synthetic-wordlab-qa-signing-secret';
const model='qwen/qwen3.8-27b';
const requestLog=[];
const row=(word,translation,example)=>({word,translation,example});
const valid=[row('negotiate','вести переговоры','We can negotiate the contract.'),row('deadline','крайний срок','The deadline is next week.'),row('follow up','связаться повторно','I will follow up after the meeting.')];
const rows40=[
 ...valid,
 row('schedule','расписание','Please check the schedule before booking a room.'),row('agenda','повестка дня','The agenda includes three items.'),row('briefing','инструктаж','We attended a short briefing before the project began.'),row('clarify','уточнить','Could you clarify the last point?'),row('prioritize','расставлять приоритеты','We need to prioritize the urgent tasks.'),
 row('feedback','обратная связь','Constructive feedback helps us improve.'),row('collaborate','сотрудничать','We collaborate with a remote team.'),row('workload','рабочая нагрузка','Our workload is manageable today.'),row('milestone','этап проекта','We reached an important milestone this week.'),row('deliverable','результат работы','The first deliverable is a short report.'),row('efficient','эффективный','We need an efficient way to review ideas.'),row('delegate','делегировать','I can delegate some routine tasks.'),row('coordinate','координировать','Please coordinate the meetings with our team.'),
 row('consensus','согласие','The group reached a consensus after discussing the options.'),row('constraint','ограничение','Time is an important constraint for this task.'),row('initiative','инициатива','I appreciate your initiative on this project.'),row('accountable','подотчётный','We are accountable for our own decisions.'),row('facilitate','способствовать','A shared calendar can facilitate communication.'),row('overlap','пересекаться','Our responsibilities sometimes overlap.'),row('resolve','решать','We should resolve the issue together.'),row('streamline','упрощать процессы','We plan to streamline the review process.'),
 row('adapt','адаптироваться','We can adapt to a new workflow.'),row('assess','оценивать','Let us assess the risks before deciding.'),row('allocate','распределять','Please allocate enough time for testing.'),row('commitment','обязательство','The agreement represents a clear commitment.'),row('relevant','относящийся к делу','Only include relevant details in the report.'),row('propose','предлагать','I would like to propose a simpler approach.'),row('reliable','надёжный','We need a reliable way to share updates.'),row('negotiate terms','согласовать условия','We will negotiate terms before signing.'),
 row('check in','связаться для проверки','I will check in with the team tomorrow.'),row('take ownership','брать ответственность','Everyone should take ownership of their work.'),row('raise concerns','высказывать опасения','Feel free to raise concerns at the meeting.'),row('mutual respect','взаимное уважение','Good teamwork depends on mutual respect.'),row('keep track','следить','I use a notebook to keep track of changes.'),row('make progress','продвигаться','We can make progress with a clear plan.'),row('set expectations','согласовать ожидания','Let us set expectations before we begin.'),row('reach agreement','достичь договорённости','We hope to reach agreement by Friday.')
];
const topicCalls=[];
let quotaInjected=false, errorInjected=false;
let providerCalls=0,unexpected=0;
const useFallback=process.env.WORDLAB_FALLBACK_QA==='1',useRouter=process.env.WORDLAB_FALLBACK_OR==='1';
const fallbackCalls=[],fallbackRequestLog=[];let metadataCalls=0;
const cfModel='@cf/google/gemma-4-26b-a4b-it',orModel='vendor/model:free',orProvider='synthetic-provider';
const fallbackResult=(provider,body)=>{
 const prompt=body.messages?.[0]?.content||'', data=JSON.parse(body.messages?.[1]?.content||'null');
 if(prompt.includes('distinct English vocabulary items for an adult learner')){
  const {topic,level,count,avoidWords}=data;
  if(Object.keys(data).sort().join(',')!=='avoidWords,count,level,topic'||!Number.isInteger(count)||count<1||count>5||!Array.isArray(avoidWords)||avoidWords.length+count>40||JSON.stringify(avoidWords)!==JSON.stringify(rows40.slice(0,avoidWords.length).map(w=>w.word))){unexpected++;return {status:403,body:{error:'Unexpected topic payload'}};}
  if(!['work fallback','work partial fallback','work all quota','work groq only','work router','work invalid','work route budget'].includes(topic)){unexpected++;return {status:403,body:{error:'Unexpected topic'}};}
  fallbackCalls.push({provider,topic,level,count,avoidWords});
  if(provider==='groq'&&((['work fallback','work partial fallback','work all quota'].includes(topic)&&avoidWords.length>0)||['work groq only','work router','work route budget'].includes(topic)))return {status:429,body:{error:'Synthetic Groq quota (not actual)'}};
  if(provider==='cloudflare'&&topic==='work all quota')return {status:200,body:{success:false,errors:[{code:3036,message:'Synthetic CF daily quota (not actual)'}]}};
  let words=rows40.slice(avoidWords.length,avoidWords.length+count).map(w=>({...w}));
  if(topic==='work partial fallback'&&avoidWords.length===0){words[2].example='I followed up after the meeting.';words[4]={...words[0],word:' NEGOTIATE ',example:'We negotiate a price.'};}
  if(topic==='work invalid')words=words.map(w=>({...w,translation:'unknown'}));
  return {status:200,body:{choices:[{finish_reason:'stop',message:{content:JSON.stringify({words})}}]}};
 }
 if(prompt.includes('Suggest bilingual vocabulary')){
  if(!Array.isArray(data.items)||data.items.length>6||data.items.some(it=>Object.keys(it).some(k=>!['index','word','translation','needTranslation','needExample'].includes(k)))){unexpected++;return {status:403,body:{error:'Unexpected suggestion payload'}};}
  fallbackCalls.push({provider,kind:'suggest',items:data.items});
  if(provider==='groq')return {status:429,body:{error:'Synthetic Groq quota'}};
  const entries={negotiate:['вести переговоры','We negotiate a new contract.'],deadline:['крайний срок','The deadline is next Friday.'],'follow up':['связаться повторно','We will follow up after the meeting.']};
  const suggestions=data.items.map(it=>({index:it.index,translation:it.needTranslation?entries[it.word]?.[0]??null:null,example:it.needExample?entries[it.word]?.[1]??null:null}));
  return {status:200,body:{choices:[{finish_reason:'stop',message:{content:JSON.stringify({suggestions})}}]}};
 }
 unexpected++;return {status:403,body:{error:'Unexpected provider task'}};
};
// Actual bundled app runs in workerd. Only the test wrapper injects a
// Cloudflare AI interface backed by a strictly intercepted service binding;
// it never forwards a call to a real Workers AI account.
const wrapper=`import app from './src/worker.js'; export default {fetch(request,env,ctx){return app.fetch(request,{...env,AI:{async run(model,body,options){const response=await env.QA_AI.fetch('https://qa-inference.invalid/run',{method:'POST',body:JSON.stringify({model,body,options})});return response.json();}}},ctx);}};`;
const bundle=await build({...(useFallback?{stdin:{contents:wrapper,resolveDir:process.cwd()}}:{entryPoints:['src/worker.js']}),bundle:true,write:false,platform:'browser',format:'esm'});
const mf=new Miniflare({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2024-09-23',d1Databases:['DB'],bindings:{JWT_SECRET:secret,GROQ_API_KEY:'synthetic-never-live',GROQ_FREE_MODEL:model,AI_ENABLE_GROQ_FREE:'true',AI_GROQ_HARD_FREE_CONFIRMED:'true',AI_GROQ_ZDR_CONFIRMED:'true',...(useFallback?{AI_ENABLE_CLOUDFLARE_FREE_FALLBACK:'true',AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'true',AI_ENABLE_OPENROUTER_FREE:useRouter?'true':'false',AI_OPENROUTER_HARD_FREE_CONFIRMED:'true',AI_OPENROUTER_ZDR_CONFIRMED:'true',OPENROUTER_API_KEY:'synthetic-router-never-live',OPENROUTER_FREE_TEXT_MODEL:orModel,OPENROUTER_FREE_TEXT_PROVIDER:orProvider}:{})},
 ...(useFallback?{serviceBindings:{QA_AI:async request=>{
  const data=await request.json();providerCalls++;
  if(data.model!==cfModel||data.body.max_completion_tokens!==850||data.body.store!==false||data.body.response_format?.type!=='json_object'||data.body.chat_template_kwargs?.enable_thinking!==false||data.options?.rejectIfBusy!==true){unexpected++;return Response.json({success:false,error:{code:9999}});}
  const result=fallbackResult('cloudflare',data.body);return Response.json(result.body);
 }}}:{}),
 outboundService:async request=>{
  if(useFallback&&useRouter&&request.url==='https://openrouter.ai/api/v1/models/vendor/model%3Afree/endpoints'&&request.method==='GET'){
   metadataCalls++;const price=process.env.WORDLAB_FALLBACK_OR_PAID==='1'?'1':'0';return Response.json({data:{id:orModel,endpoints:[{model_id:orModel,tag:orProvider,pricing:{prompt:price,completion:price},supported_parameters:['response_format','max_tokens'],max_completion_tokens:850}]}});
  }
  if(useFallback&&useRouter&&request.url==='https://openrouter.ai/api/v1/chat/completions'&&request.method==='POST'){
   const body=await request.json();providerCalls++;
   if(request.headers.get('authorization')!=='Bearer synthetic-router-never-live'||body.model!==orModel||body.max_tokens!==850||body.provider?.only?.join(',')!==orProvider||body.provider?.allow_fallbacks!==false||body.provider?.zdr!==true||body.provider?.data_collection!=='deny'||Object.values(body.provider?.max_price||{}).length!==4||Object.values(body.provider.max_price).some(x=>x!==0)){unexpected++;return new Response('Unexpected router config blocked',{status:403});}
   const result=fallbackResult('openrouter',body);return Response.json(result.body,{status:result.status});
  }
  if(request.url!=='https://api.groq.com/openai/v1/chat/completions'||request.headers.get('authorization')!=='Bearer synthetic-never-live'){unexpected++;return new Response('Unexpected outbound blocked',{status:403});}
  providerCalls++;
  const body=await request.json();
  if(useFallback){if(body.model!==model||body.max_completion_tokens!==850){unexpected++;return new Response('Unexpected Groq configuration blocked',{status:403});}const result=fallbackResult('groq',body);return Response.json(result.body,{status:result.status,...(result.status===429?{headers:{'Retry-After':'60'}}:{})});}
  if(body.model===model&&body.max_completion_tokens===850&&body.messages?.[0]?.content.includes('distinct English vocabulary items for an adult learner')){
   const data=JSON.parse(body.messages[1].content);const {topic,level,count,avoidWords}=data;
   if(Object.keys(data).sort().join(',')!=='avoidWords,count,level,topic'||!Array.isArray(avoidWords)||!Number.isInteger(count)||count<1||count>(topic==='legacy batch'?8:5)||avoidWords.length+count>40||JSON.stringify(avoidWords)!==JSON.stringify(rows40.slice(0,avoidWords.length).map(w=>w.word))){unexpected++;return new Response('Unexpected topic data blocked',{status:403});}
   if(!(['Working with a new team','legacy batch'].includes(topic)&&level==='C1')&&!(['Workplace dialogue retry','work','work length','work invalid'].includes(topic)&&level==='B2')){unexpected++;return new Response('Unexpected topic blocked',{status:403});}
   topicCalls.push({topic,level,count,avoidWords});
   if(topic==='Workplace dialogue retry'&&avoidWords.length===5&&!quotaInjected){quotaInjected=true;return new Response('Unpublished mock quota body',{status:429,headers:{'Retry-After':'1'}});}
   if(topic==='Workplace dialogue retry'&&avoidWords.length===10&&!errorInjected){errorInjected=true;return new Response('Unpublished mock service body',{status:503});}
   let words=rows40.slice(avoidWords.length,avoidWords.length+count).map(w=>({...w}));
   if(topic==='work'&&avoidWords.length===0){words[2].example='I followed up after the meeting.';words[4]={...words[0],word:' NEGOTIATE ',example:'We negotiate a price.'};}
   if(topic==='work invalid')words=words.map(w=>({...w,translation:'unknown'}));
   return Response.json({choices:[{finish_reason:topic==='work length'?'length':'stop',message:{content:JSON.stringify({words})}}]});
  }
  if(body.model!==model||body.max_completion_tokens!==850||!body.messages?.[0]?.content.includes('Suggest bilingual vocabulary')){unexpected++;return new Response('Unexpected task blocked',{status:403});}
  const data=JSON.parse(body.messages[1].content);if(!Array.isArray(data.items)||data.items.length>6||data.items.some(it=>Object.keys(it).some(k=>!['index','word','translation','needTranslation','needExample'].includes(k)))){unexpected++;return new Response('Unexpected data blocked',{status:403});}
  const entries={negotiate:['вести переговоры','We negotiate a new contract.'],deadline:['крайний срок','The deadline is next Friday.'],'follow up':['связаться повторно','We will follow up after the meeting.']};
  const suggestions=data.items.map(it=>({index:it.index,translation:it.needTranslation?entries[it.word]?.[0]??null:null,example:it.needExample?entries[it.word]?.[1]??null:null}));
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({suggestions})}}]});
 }});
const db=await mf.getD1Database('DB');
const teacher=await signJWT({id:'qa-teacher',role:'teacher',name:'Synthetic teacher'},secret);
const student=await signJWT({id:'qa-student',role:'student',name:'Synthetic student'},secret);
const old={id:'legacy-native-vocab',title:'Previous native vocabulary',level:'A2',topic:'Vocabulary Trainer',pages:[{id:'p1',title:'Previous cards',blocks:[{id:'old-f',type:'flashcards',cards:[{front:'train',back:'поезд',example:'Take the train.'}]},{id:'old-mc',type:'multiple_choice',question:'How is train translated?',options:['поезд','автобус'],correct:0}]}]};
async function post(path,token,body){const r=await mf.dispatchFetch('http://localhost'+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});if(!r.ok)throw Error('Fixture initialization failed '+path+' '+await r.text());return r.json();}
await post('/api/lessons',teacher,old);await post('/api/dictionary/add',student,{word:'dictionary fixture',translation:'словарный пример',example:'A dictionary fixture is synthetic.'});await post('/api/dictionary/add',student,{word:'dictionary bare',translation:'',example:''});
const root=resolve(fileURLToPath(new URL('../../dist/',import.meta.url)));
const mime={'.html':'text/html;charset=utf-8','.js':'application/javascript','.mjs':'application/javascript','.wasm':'application/wasm','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png'};
const server=createServer(async(req,res)=>{
 try{
  const base='http://127.0.0.1:'+server.address().port,url=new URL(req.url,base);
  if(url.pathname==='/__qa/status'){
   const lessons=await db.prepare('SELECT count(*) n FROM lessons').first(),dictionary=await db.prepare('SELECT count(*) n FROM dictionary').first(),submissions=await db.prepare('SELECT count(*) n FROM homework_submissions').first();
   res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({saved:lessons.n,dictionary:dictionary.n,submissions:submissions.n,providerCalls,topicCalls,fallbackCalls,fallbackRequestLog,metadataCalls,unexpected,requests:requestLog}));return;
  }
  if(url.pathname.startsWith('/api/')){
   if(req.method!=='GET')requestLog.push([req.method,url.pathname]);
   const parts=[];for await(const chunk of req)parts.push(chunk);
   const body=parts.length?Buffer.concat(parts):undefined;
   if(useFallback&&['/api/ai/vocab-generate','/api/ai/vocab-suggest'].includes(url.pathname)&&body){try{const data=JSON.parse(body);fallbackRequestLog.push({path:url.pathname,...(data.topic?{topic:data.topic}:{}),...(data.count?{count:data.count}:{}),allowedProviders:data.allowedProviders,skipProviders:data.skipProviders,attemptBudget:data.attemptBudget,allowHosted:data.allowHosted});}catch{}}
   const response=await mf.dispatchFetch(url,{method:req.method,headers:req.headers,...(req.method!=='GET'&&req.method!=='HEAD'?{body}: {})});
   res.writeHead(response.status,Object.fromEntries(response.headers.entries()));res.end(Buffer.from(await response.arrayBuffer()));return;
  }
  let file=resolve(join(root,decodeURIComponent(url.pathname)));
  if(!file.startsWith(root+'/')&&file!==root){res.writeHead(403);res.end();return;}
  try{if(!(await stat(file)).isFile())file=join(root,'index.html');}catch{file=join(root,'index.html');}
  res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'});res.end(await readFile(file));
 }catch(error){res.writeHead(500);res.end('Synthetic test server error');console.error(error);}
});
server.listen(0,'127.0.0.1',()=>console.log(JSON.stringify({port:server.address().port,teacher,student,old:old.id})));
process.on('SIGTERM',async()=>{server.close();await mf.dispose();process.exit(0);});
