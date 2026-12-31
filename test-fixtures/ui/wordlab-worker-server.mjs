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
const bundle=await build({entryPoints:['src/worker.js'],bundle:true,write:false,platform:'browser',format:'esm'});
const mf=new Miniflare({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2024-09-23',d1Databases:['DB'],bindings:{JWT_SECRET:secret,GROQ_API_KEY:'synthetic-never-live',GROQ_FREE_MODEL:model,AI_ENABLE_GROQ_FREE:'true',AI_GROQ_HARD_FREE_CONFIRMED:'true',AI_GROQ_ZDR_CONFIRMED:'true'},
 outboundService:async request=>{
  if(request.url!=='https://api.groq.com/openai/v1/chat/completions'||request.headers.get('authorization')!=='Bearer synthetic-never-live'){unexpected++;return new Response('Unexpected outbound blocked',{status:403});}
  providerCalls++;
  const body=await request.json();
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
   res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({saved:lessons.n,dictionary:dictionary.n,submissions:submissions.n,providerCalls,topicCalls,unexpected,requests:requestLog}));return;
  }
  if(url.pathname.startsWith('/api/')){
   if(req.method!=='GET')requestLog.push([req.method,url.pathname]);
   const parts=[];for await(const chunk of req)parts.push(chunk);
   const body=parts.length?Buffer.concat(parts):undefined;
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
