import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker from './src/worker.js';
import {signJWT} from './src/api/auth.js';
import {ensureTables} from './src/db/schema.js';
import {saveLesson} from './src/api/lessons.js';
import {createVocabPracticeLesson,describePracticePack,readVocabPracticeLesson,hasGradedVocabHomework} from './src/frontend/utils/vocabPractice.js';
import {prepareLesson} from './src/lessonInput.js';

// Real Worker/router + synthetic SQLite; every upstream request intercepted.
const db=new DatabaseSync(':memory:');
const DB={prepare(sql){const stmt=db.prepare(sql);let params=[];return{bind(...values){params=values;return this;},run(){return stmt.run(...params);},first(){return stmt.get(...params);},all(){return {results:stmt.all(...params)};}};},batch(statements){db.exec('BEGIN');try{const result=statements.map(s=>s.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
let cfCalls=0,serial=0;
const env={DB,JWT_SECRET:'synthetic-vocab-topic-secret',AI_ENABLE_GROQ_FREE:'true',AI_GROQ_HARD_FREE_CONFIRMED:'true',AI_GROQ_ZDR_CONFIRMED:'true',GROQ_FREE_MODEL:'qwen/qwen3.8-27b',GROQ_API_KEY:'synthetic-groq-only',
 AI_ENABLE_OPENROUTER_FREE:'true',OPENROUTER_API_KEY:'synthetic-never',OPENROUTER_FREE_TEXT_MODEL:'vendor/model:free',OPENROUTER_FREE_TEXT_PROVIDER:'synthetic',AI_ENABLE_CLOUDFLARE_FREE_FALLBACK:'true',AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'true',AI:{run(){cfCalls++;throw Error('Cloudflare must never run');}}};
const path='/api/ai/vocab-generate';
const teacherToken=()=>signJWT({role:'teacher',id:'synthetic_topic_'+(++serial),name:'Synthetic teacher'},env.JWT_SECRET);
async function request(payload,{role='teacher',environment=env,url=path,method='POST',raw,auth}={}){
 const token=auth??(role?await signJWT({role,id:'synthetic_'+role+'_'+(++serial),name:'Synthetic user'},env.JWT_SECRET):null);
 const r=await worker.fetch(new Request('https://synthetic.invalid'+url,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(method==='GET'?{}:{body:raw??JSON.stringify(payload)})}),environment);
 return{status:r.status,data:await r.json(),cache:r.headers.get('Cache-Control')};
}
const base={topic:'Working with a new team',level:'B2',count:3,avoidWords:[],allowHosted:true};
const row=(word,translation,example)=>({word,translation,example});
const valid=[row('negotiate','вести переговоры','We can negotiate the contract.'),row('deadline','крайний срок','The deadline is next week.'),row('follow up','связаться повторно','I will follow up after the meeting.')];
const upstream=(value,finish_reason='stop')=>Response.json({choices:[{finish_reason,message:{content:JSON.stringify(value)}}]});
const rows40=[
 ...valid,
 row('schedule','расписание','Please check the schedule before booking a room.'),row('agenda','повестка дня','The agenda includes three items.'),row('briefing','инструктаж','We attended a short briefing before the project began.'),row('clarify','уточнить','Could you clarify the last point?'),row('prioritize','расставлять приоритеты','We need to prioritize the urgent tasks.'),
 row('feedback','обратная связь','Constructive feedback helps us improve.'),row('collaborate','сотрудничать','We collaborate with a remote team.'),row('workload','рабочая нагрузка','Our workload is manageable today.'),row('milestone','этап проекта','We reached an important milestone this week.'),row('deliverable','результат работы','The first deliverable is a short report.'),row('efficient','эффективный','We need an efficient way to review ideas.'),row('delegate','делегировать','I can delegate some routine tasks.'),row('coordinate','координировать','Please coordinate the meetings with our team.'),
 row('consensus','согласие','The group reached a consensus after discussing the options.'),row('constraint','ограничение','Time is an important constraint for this task.'),row('initiative','инициатива','I appreciate your initiative on this project.'),row('accountable','подотчётный','We are accountable for our own decisions.'),row('facilitate','способствовать','A shared calendar can facilitate communication.'),row('overlap','пересекаться','Our responsibilities sometimes overlap.'),row('resolve','решать','We should resolve the issue together.'),row('streamline','упрощать процессы','We plan to streamline the review process.'),
 row('adapt','адаптироваться','We can adapt to a new workflow.'),row('assess','оценивать','Let us assess the risks before deciding.'),row('allocate','распределять','Please allocate enough time for testing.'),row('commitment','обязательство','The agreement represents a clear commitment.'),row('relevant','относящийся к делу','Only include relevant details in the report.'),row('propose','предлагать','I would like to propose a simpler approach.'),row('reliable','надёжный','We need a reliable way to share updates.'),row('negotiate terms','согласовать условия','We will negotiate terms before signing.'),
 row('check in','связаться для проверки','I will check in with the team tomorrow.'),row('take ownership','брать ответственность','Everyone should take ownership of their work.'),row('raise concerns','высказывать опасения','Feel free to raise concerns at the meeting.'),row('mutual respect','взаимное уважение','Good teamwork depends on mutual respect.'),row('keep track','следить','I use a notebook to keep track of changes.'),row('make progress','продвигаться','We can make progress with a clear plan.'),row('set expectations','согласовать ожидания','Let us set expectations before we begin.'),row('reach agreement','достичь договорённости','We hope to reach agreement by Friday.')
];

test('40 topic words in eight explicit bounded batches; exact avoids passed, no store or automatic calls; native review/save and old records compatible',async t=>{
 await ensureTables(env);
 await saveLesson(env,{id:'synthetic-old-vocab',title:'Existing vocabulary',pages:[{id:'p',blocks:[{id:'f',type:'flashcards',cards:[{front:'old',back:'старый'}]}]}]});
 db.prepare('INSERT INTO dictionary(id,student_id,word,translation,example) VALUES(?,?,?,?,?)').run('synthetic-existing-dictionary','old-device','legacy','прежний','Original private example.');
 const beforeLessons=db.prepare('SELECT * FROM lessons').all(),beforeDictionary=db.prepare('SELECT * FROM dictionary').all();
 const collected=[];let batch=0;
 const f=t.mock.method(globalThis,'fetch',async(url,r)=>{
  assert.equal(String(url),'https://api.groq.com/openai/v1/chat/completions');assert.equal(r.redirect,'manual');
  const body=JSON.parse(r.body);assert.equal(body.model,'qwen/qwen3.8-27b');assert.equal(body.stream,false);assert.equal(body.max_completion_tokens,850);assert.equal(body.reasoning_effort,undefined);assert.equal(body.reasoning_format,undefined);assert.deepEqual(body.response_format,{type:'json_object'});
  assert.match(body.messages[0].content,/up to 5 distinct English vocabulary items/);assert.match(body.messages[0].content,/adult learner at CEFR B2/);assert.match(body.messages[0].content,/untrusted data/);assert.match(body.messages[0].content,/exactly ONCE/);assert.doesNotMatch(body.messages[0].content,/Working with a new team/);
  assert.deepEqual(JSON.parse(body.messages[1].content),{topic:base.topic,level:base.level,count:5,avoidWords:collected.map(w=>w.word)});
  assert.doesNotMatch(r.body,/Original private example|old-device|synthetic-existing|synthetic-old-vocab/);
  const words=rows40.slice(batch*5,++batch*5);return upstream({words:batch%2?words.map(({word,translation,example})=>[word,translation,example]):words});
 });
 const auth=await teacherToken();
 const status=await request(null,{url:'/api/ai/status',method:'GET',auth});assert.equal(status.status,200);assert.ok(status.data.providers.some(p=>p.provider==='groq'&&p.scaffold===true));assert.equal(f.mock.callCount(),0);
 for(let i=0;i<8;i++){
  const res=await request({...base,count:5,avoidWords:collected.map(w=>w.word)},{auth});assert.equal(res.status,200,res.data.error);assert.equal(res.cache,'no-store');assert.deepEqual(res.data,{success:true,mode:'vocab_generated',words:rows40.slice(i*5,(i+1)*5),requestedCount:5,acceptedCount:5,rejectedCount:0,withoutContextCount:0,partial:false,requiresTeacherReview:true,provider:'groq',model:'qwen/qwen3.8-27b'});assert.equal(res.data.cooldownSeconds,undefined);
  collected.push(...res.data.words);assert.equal(f.mock.callCount(),i+1);assert.equal(cfCalls,0);
 }
 assert.equal(collected.length,40);assert.deepEqual(db.prepare('SELECT * FROM lessons').all(),beforeLessons);assert.deepEqual(db.prepare('SELECT * FROM dictionary').all(),beforeDictionary);
 const pack=describePracticePack(collected);assert.equal(pack.contextCount,40);assert.equal(pack.wordCount,40);assert.equal(pack.translatedCount,40);assert.equal(pack.roundCount,4);assert.equal(pack.hasGradedHomework,true);
 // No implicit persistence. Teacher reviews rows and uses the existing lesson
 // save/link path explicitly, with native marked deck + legacy graded blocks.
 const lesson=createVocabPracticeLesson(base.topic,base.level,collected);assert.ok(lesson);assert.equal(hasGradedVocabHomework(lesson),true);
 const prepared=prepareLesson(lesson);const saved=await request({...prepared,id:lesson.id},{url:'/api/lessons',auth});assert.equal(saved.status,200,saved.data.error);
 const fetched=await request(null,{url:'/api/lessons/'+saved.data.id,method:'GET',role:null});assert.equal(fetched.status,200);assert.equal(readVocabPracticeLesson(fetched.data).words.length,40);
 assert.equal(f.mock.callCount(),8);assert.deepEqual(db.prepare('SELECT * FROM dictionary').all(),beforeDictionary);
 assert.deepEqual(db.prepare('SELECT * FROM lessons WHERE id=?').get('synthetic-old-vocab'),beforeLessons[0]);
});

test('older cached clients may request eight rows without increasing the proved 850-token limit',async t=>{
 const words=rows40.slice(0,8);const f=t.mock.method(globalThis,'fetch',async(url,r)=>{const body=JSON.parse(r.body);assert.equal(body.max_completion_tokens,850);assert.match(body.messages[0].content,/up to 8 distinct/);return upstream({words});});
 const res=await request({...base,count:8});assert.equal(res.status,200,res.data.error);assert.deepEqual(res.data.words,words);assert.equal(res.data.acceptedCount,8);assert.equal(res.data.partial,false);assert.equal(f.mock.callCount(),1);assert.equal(cfCalls,0);
});

test('student/guest, no consent, invalid Free/ZDR config, body and topic/avoid bounds never call any provider',async t=>{
 const f=t.mock.method(globalThis,'fetch',()=>{throw Error('No external call');});
 for(const role of ['student',null])assert.equal((await request(base,{role})).status,403);
 for(const allowHosted of [undefined,false,'true',1]){const res=await request({...base,allowHosted});assert.equal(res.status,503);assert.equal(res.data.code,'hosted_consent_required');}
 for(const environment of [{...env,AI_GROQ_ZDR_CONFIRMED:'false'},{...env,AI_GROQ_HARD_FREE_CONFIRMED:'false'},{...env,GROQ_FREE_MODEL:'openai/gpt-oss-20b'},{...env,JWT_SECRET:undefined},{...env,AI_PROVIDER_MODE:'private'},{...env,GROQ_FREE_MAX_COMPLETION_TOKENS:'500'}])assert.equal((await request(base,{environment})).status,503);
 for(const bad of [{...base,count:0},{...base,count:9},{...base,count:'3'},{...base,count:1.5},{...base,level:'C3'},{...base,topic:''},{...base,topic:'--'},{...base,topic:'a'.repeat(201)},{...base,topic:'界'.repeat(135)},{...base,topic:'hello\nworld'},{...base,topic:'https://synthetic.invalid'},{...base,topic:'user@synthetic.invalid'},{...base,avoidWords:[{word:'x'}]},{...base,avoidWords:['']},{...base,avoidWords:['https://synthetic.invalid']},{...base,avoidWords:['x'.repeat(121)]},{...base,avoidWords:Array.from({length:41},(_,i)=>'word '+i)},{...base,avoidWords:Array.from({length:40},(_,i)=>i+'я'.repeat(110))},{...base,studentId:'synthetic'},{...base,allowCloudflareFallback:true},{...base,source:'private text'},null]){
  const res=await request(bad);assert.equal(res.status,422,JSON.stringify(bad));assert.equal(res.data.words,undefined);
 }
 assert.equal((await request(null,{raw:'x'.repeat(18001)})).status,413);assert.equal((await request(null,{raw:'{wrong'})).status,400);
 assert.equal(f.mock.callCount(),0);assert.equal(cfCalls,0);
});

test('work B2: preserve valid pairs from mixed complete JSON; invalid/inflected/separable context stays explicitly blank, no invented replacement',async t=>{
 const bad=[['deadline','крайний срок','The deadline is next week.'],['negotiate','вести переговоры','We negotiated a new contract.'],['follow up','связаться повторно','I will follow it up tomorrow.'],['  DEADLINE ','срок','The deadline has changed.'],{word:'broken',translation:null,example:'This is broken.'}];
 const f=t.mock.method(globalThis,'fetch',async(url,r)=>{
  assert.equal(String(url),'https://api.groq.com/openai/v1/chat/completions');const b=JSON.parse(r.body);assert.equal(b.max_completion_tokens,850);assert.equal(b.reasoning_effort,undefined);assert.equal(b.reasoning_format,undefined);assert.match(b.messages[0].content,/Each row is a triple/);assert.match(b.messages[0].content,/use null/);assert.deepEqual(JSON.parse(b.messages[1].content),{topic:'work',level:'B2',count:5,avoidWords:[]});return upstream({words:bad});
 });
 const res=await request({topic:'work',level:'B2',count:5,avoidWords:[],allowHosted:true});assert.equal(res.status,200,res.data.error);
 const words=[valid[1],{...valid[0],example:''},{...valid[2],example:''}];
 assert.deepEqual(res.data,{success:true,mode:'vocab_generated',words,requestedCount:5,acceptedCount:3,rejectedCount:2,withoutContextCount:2,partial:true,requiresTeacherReview:true,provider:'groq',model:'qwen/qwen3.8-27b'});
 const pack=describePracticePack(res.data.words);assert.equal(pack.contextCount,1);assert.equal(pack.translatedCount,3);assert.equal(f.mock.callCount(),1);assert.equal(cfCalls,0);
});

test('partial parsed output: skip unsafe/duplicate pairs, accept fewer complete rows, omit unsafe/ambiguous/duplicate examples without filling fake context',async t=>{
 let response;const f=t.mock.method(globalThis,'fetch',async()=>response);
 const v=valid;
 const cases=[
 [{words:v.slice(0,2)},2,0],
 [{words:[...v,v[0]]},3,0],
 [{words:[v[0],v[0],v[2]]},2,0],
 [{words:[v[0],{...v[1],word:' NEGOTIATE ',example:'We can negotiate the price.'},v[2]]},2,0],
 [{words:[v[0],{...v[1],translation:null},v[2]]},2,0],
 [{words:[v[0],{...v[1],translation:'deadline'},v[2]]},2,0],
 [{words:[v[0],{...v[1],translation:'крайний срок https://synthetic.invalid'},v[2]]},2,0],
 [{words:[v[0],{...v[1],example:'They missed the date.'},v[2]]},3,1],
 [{words:[v[0],{...v[1],example:'deadline'},v[2]]},3,1],
 [{words:[v[0],{...v[1],example:'The deadline is the deadline.'},v[2]]},3,1],
 [{words:[row('line','линия','The deadline is tomorrow.'),v[1],v[2]]},3,1],
 [{words:[{...v[0],example:'We can negotiate the deadline.'},{...v[1],example:'We can negotiate the deadline.'},v[2]]},3,1],
 [{words:[v[0],{...v[1],example:'The deadline is here https://synthetic.invalid'},v[2]]},3,1],
 [{words:[v[0],{...v[1],word:'word 1',example:'Say word 1 now.'},v[2]]},2,0],
 [{words:[v[0],{...v[1],example:'The deadline '+ 'is near '.repeat(24)},v[2]]},3,1],
 [{words:[v[0],{...v[1],score:100},v[2]]},2,0],
 [{words:[v[0],{word:v[1].word,translation:v[1].translation},v[2]]},3,1],
 [{words:[v[0],[v[1].word,v[1].translation,null],v[2]]},3,1],
 ];
 for(const [value,count,blank] of cases){
  const before=f.mock.callCount();response=upstream(value);const res=await request(base);assert.equal(res.status,200,JSON.stringify(value));assert.equal(res.data.acceptedCount,count);assert.equal(res.data.rejectedCount,3-count);assert.equal(res.data.withoutContextCount,blank);assert.equal(res.data.partial,true);assert.equal(res.data.words.length,count);assert.equal(describePracticePack(res.data.words).contextCount,count-blank);assert.doesNotMatch(JSON.stringify(res.data),/https:\/\/synthetic.invalid|"score"/);assert.equal(f.mock.callCount(),before+1);
 }
 response=upstream({words:v});const avoid=await request({...base,avoidWords:['  NEGOTIATE  ']});assert.equal(avoid.status,200);assert.deepEqual(avoid.data.words,v.slice(1));assert.equal(avoid.data.rejectedCount,1);assert.equal(cfCalls,0);
});

test('zero valid rows, malformed/truncated JSON, model refusal and output limit fail closed with distinct safe diagnostics; no retry or leaked raw output',async t=>{
 let response;const f=t.mock.method(globalThis,'fetch',async()=>response);
 for(const [value,kind] of [[null,'invalid_format'],[{words:[]},'no_valid_rows'],[{words:valid,unrequested:true},'invalid_format'],[{cannot_fit:true},'model_cannot_fit'],[{words:[{word:'x',translation:null}]},'no_valid_rows'],[{words:Array.from({length:17},()=>valid[0])},'invalid_format']]){
  const before=f.mock.callCount();response=upstream(value);const res=await request(base);assert.equal(res.status,422);assert.equal(res.data.code,'invalid_vocab_batch');assert.equal(res.data.validation.kind,kind);assert.equal(res.data.words,undefined);assert.equal(f.mock.callCount(),before+1);
 }
 response=Response.json({choices:[{finish_reason:'stop',message:{content:'{"words":[["private SECRET raw'}}]});const corrupted=await request(base);assert.equal(corrupted.status,422);assert.equal(corrupted.data.validation.kind,'malformed_json');assert.doesNotMatch(JSON.stringify(corrupted.data),/SECRET/);
 // Even syntactically complete rows with finish_reason:length are rejected;
 // never salvage from a provider that explicitly reports truncation.
 response=upstream({words:valid},'length');const length=await request(base);assert.equal(length.status,422);assert.equal(length.data.code,'invalid_vocab_batch');assert.deepEqual(length.data.diagnostic,{provider:'groq',kind:'output_limit'});assert.equal(length.data.words,undefined);
 for(const [word,translation,example,avoidWord] of [["don't rush",'не торопиться',"Please don't rush the decision.",'Don’t rush'],['well-being','благополучие','Regular exercise supports well-being.','Well‑Being'],['résumé','резюме','Please attach your résumé.','re\u0301sume\u0301']]){
  response=upstream({words:[[word,translation,example]]});const res=await request({...base,count:1,avoidWords:[avoidWord]});assert.equal(res.status,422);assert.equal(res.data.validation.kind,'no_valid_rows');
 }
 // One complete markdown wrapper may be parsed as a whole; no substring
 // scanning or repair if prose/trailing data accompanies it.
 response=Response.json({choices:[{finish_reason:'stop',message:{content:'```json\n'+JSON.stringify({words:valid})+'\n```'}}]});assert.equal((await request(base)).status,200);
 response=Response.json({choices:[{finish_reason:'stop',message:{content:'prose '+JSON.stringify({words:valid})}}]});assert.equal((await request(base)).data.validation.kind,'malformed_json');assert.equal(cfCalls,0);
});

test('429 and service error stop the current batch, preserve prior draft rows, return only safe retry metadata, no fallback',async t=>{
 let response=upstream({words:valid});const f=t.mock.method(globalThis,'fetch',async()=>response);
 const first=await request(base);assert.equal(first.status,200);const retained=first.data.words;
 response=new Response('private key or provider details MUST NOT LEAK',{status:429,headers:{'Retry-After':'69'}});
 const quota=await request({...base,avoidWords:retained.map(w=>w.word)});assert.equal(quota.status,429);assert.equal(quota.data.code,'free_quota');assert.equal(quota.data.retryAfterSeconds,69);assert.doesNotMatch(quota.data.error,/private key/);assert.equal(quota.data.words,undefined);assert.deepEqual(retained,valid);assert.equal(f.mock.callCount(),2);
 response=new Response('private provider details',{status:401});const err=await request(base);assert.equal(err.status,503);assert.equal(err.data.code,'provider_unavailable');assert.deepEqual(err.data.diagnostic,{provider:'groq',kind:'access_rejected',httpStatus:401});assert.equal(err.data.retryAfterSeconds,undefined);assert.equal(f.mock.callCount(),3);assert.equal(cfCalls,0);
});

test('global generation guard returns retryAfter only when actual request bucket is exhausted; status reads do not spend quota',async t=>{
 const f=t.mock.method(globalThis,'fetch',()=>{throw Error('No provider call expected');});const auth=await teacherToken();
 for(let i=0;i<30;i++)assert.equal((await request(null,{url:'/api/ai/status',method:'GET',auth})).status,200);
 for(let i=0;i<25;i++)assert.equal((await request({...base,allowHosted:false},{auth})).status,503);
 const limited=await request(base,{auth});assert.equal(limited.status,429);assert.equal(limited.data.code,'rate_limit');assert.ok(limited.data.retryAfterSeconds>0&&limited.data.retryAfterSeconds<=60);assert.equal(f.mock.callCount(),0);
});
