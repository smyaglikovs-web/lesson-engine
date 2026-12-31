import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from './src/worker.js';
import { signJWT } from './src/api/auth.js';
import { freeAiStatus } from './src/api/freeInference.js';
import { generateProgressiveLessonStage } from './src/api/progressiveLesson.js';
import { fullA1ProviderFixture, fullB2ProviderFixture } from './test-fixtures/lego-generation-fixtures.js';
import { prepareLesson } from './src/lessonInput.js';
import { needsReview } from './src/gradingMode.js';
import { progressiveReadingPlan,progressiveWordCount,progressiveSourceParagraphs } from './src/progressiveReadingPlan.js';

// Synthetic fixture only; real provider network is mocked in all tests.
const providerEnv={JWT_SECRET:'synthetic-progressive-secret',GROQ_API_KEY:'synthetic-only',GROQ_FREE_MODEL:'qwen/qwen3.8-27b',AI_ENABLE_GROQ_FREE:'true',AI_GROQ_HARD_FREE_CONFIRMED:'true',AI_GROQ_ZDR_CONFIRMED:'true',
 AI_ENABLE_OPENROUTER_FREE:'true',OPENROUTER_API_KEY:'not-called',OPENROUTER_FREE_TEXT_MODEL:'example/text:free',OPENROUTER_FREE_TEXT_PROVIDER:'fixture',AI_ENABLE_CLOUDFLARE_FREE_FALLBACK:'true',AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'true',AI:{run:()=>{throw Error('must never fallback');}}};
const owner='synthetic-stage-teacher';
const a=fullA1ProviderFixture(),b2=fullB2ProviderFixture();
const req=(f=a,level='A1',format='live')=>({topic:'Change a meeting',context:'Synthetic adult workplace roleplay',text:[f.paragraph_1,f.paragraph_2,f.paragraph_3].join('\n\n'),level,format,durationMinutes:45,allowHosted:true});
function fixture(f=a) {
  const quotes=f===a?['meeting at ten on Friday','Tom is busy at ten','They meet in Room 2']:['two colleagues had to visit a client','eleven on Friday','made their constraints explicit'];
  const n=i=>[f.teacherPlan[i].aim.slice(0,130),f.teacherPlan[i].speech.slice(0,250)];
  const vocab=f===a?[['meeting','встреча','We have a meeting.'],['busy','занятый','I am busy at ten.'],['calendar','календарь','Check your calendar.'],['free','свободный','Are you free at eleven?'],['papers','документы','Bring the papers.'],['message','сообщение','Send a message.']]:[['review','обзор','The team plans a review.'],['client visit','посещение клиента','We have a client visit.'],['deadlines','сроки','Check your deadlines.'],['compromise','компромисс','Reach a compromise.'],['constraints','ограничения','Explain the constraints.'],['priorities','приоритеты','Consider your priorities.']];
  return [
    {p:[f.paragraph_1,f.paragraph_2,f.paragraph_3],w:f.warmupQuestions,v:vocab,goal:f.canDo,lang:f.grammarFocus.title,facts:[],n:n(0)},
    {q:f.comprehensionQuestions.map((q,i)=>[q.question,q.options,q.correct,quotes[i]]),m:vocab.slice(0,5).map((w,i)=>[w[0],(f===a?['an arranged conversation','not available','a record of dates and plans','available','documents']:['a discussion to assess progress','a meeting with a customer','final dates for tasks','a mutually acceptable solution','limits on choices'])[i]]),n:n(1)},
    {g:[f.grammarFocus.formula,f.grammarFocus.explanation,f.grammarFocus.examples],i:f.inlineSelectLines,b:f.gapFillLines.map(x=>x.replace("cannot|can't",'cannot')),n:n(2)},
    {s:f.speakingWheelQuestions,t:f.productionPrompt,n:n(3)}
  ];
}
const teachOnly=({w,v,goal,lang,n})=>({w,v,goal,lang,n});
const response=(value,finish_reason='stop')=>Response.json({choices:[{finish_reason,message:{content:JSON.stringify(value)}}]});
function dbEnv(){const db=new DatabaseSync(':memory:');return {...providerEnv,DB:{prepare(sql){const stmt=db.prepare(sql);let params=[];return{bind(...args){params=args;return this;},run:()=>stmt.run(...params),first:()=>stmt.get(...params),all:()=>({results:stmt.all(...params)})};},batch(stmts){db.exec('BEGIN');try{const r=stmts.map(stmt=>stmt.run());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}}};}
async function request(e,body,role='teacher',actor=owner,path='/api/ai/generate-stage') {
  const token=role?await signJWT({role,id:actor,name:'Synthetic person'},e.JWT_SECRET):null;
  const r=await worker.fetch(new Request('https://synthetic.invalid'+path,{method:body===undefined?'GET':'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),e);
  return {status:r.status,data:await r.json()};
}

function correctAnswers(lesson) {
  const out={};
  for(const block of lesson.pages.flatMap(p=>p.blocks)) {
    if(block.type==='multiple_choice')out[block.id]={selected:block.correct,submitted:true};
    if(block.type==='matching')out[block.id]={matched:block.pairs,mistakes:0};
    if(['inline_select','gap_fill'].includes(block.type)) {
      const answers={};block.text.split('\n').filter(l=>l.trim()).forEach((line,i)=>line.split(/\[(.*?)\]/g).forEach((part,j)=>{if(j%2)answers[`${i}_${j}`]=block.type==='gap_fill'?part:part.split('|').find(v=>v.endsWith('*')).slice(0,-1);}));
      out[block.id]=block.type==='gap_fill'?{userAnswers:answers,submitted:true}:{selections:answers,submitted:true};
    }
  }
  return out;
}
test('actual teacher route builds complete A1/B2 four-stage drafts with native keys and no save, one exact Qwen call per stage',async t=>{
  const env=dbEnv(),calls=[];let current;
  const f=t.mock.method(globalThis,'fetch',async(url,r)=>{assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');const body=JSON.parse(r.body);calls.push(body);
    assert.equal(body.model,providerEnv.GROQ_FREE_MODEL);assert.equal(body.max_completion_tokens,850);assert.equal(body.reasoning_effort,'none');
    assert.deepEqual(body.response_format,{type:'json_object'});assert.doesNotMatch(JSON.stringify(body.messages),/synthetic-stage-teacher|proof|synthetic-progressive-secret/);return response(current);});
  for(const [fxt,level,format] of [[a,'A1','live'],[b2,'B2','homework']]) {
    const input=req(fxt,level,format),stages=fixture(fxt),completed=[];let finalLesson;
    const before=(await request(env,undefined,'teacher',owner,'/api/lessons')).data;
    for(let i=0;i<4;i++){
      current=i===0?teachOnly(stages[i]):stages[i];const r=await request(env,{...input,stage:i+1,completed});assert.equal(r.status,200,r.data.error);
      assert.equal(r.data.stage,i+1);assert.equal(r.data.provider,'groq');assert.equal(r.data.requiresTeacherReview,true);
      completed.push(r.data.stageData);assert.equal(r.data.stageData.proof.length,64);
      const user=JSON.parse(calls.at(-1).messages[1].content);
      if(i===0){assert.equal(user.sourceText,input.text);assert.equal(user.context,input.context);assert.equal(r.data.readingPlan.sourcePreserved,true);assert.match(calls.at(-1).messages[0].content,/IMMUTABLE READING/);assert.deepEqual(r.data.stageData.content.p,progressiveSourceParagraphs(input.text));}
      else {assert.deepEqual(user.reading,stages[0].p);assert.equal(user.grammarFocus,stages[0].lang);assert.equal(user.sourceText,undefined);}
      if(i>=2)assert.equal(user.readingKeys.length,3);
      if(i===3)assert.deepEqual(user.grammar.examples,stages[2].g[2]);
      if(i<3){assert.equal(r.data.nextStage,i+2);assert.equal(r.data.cooldownSeconds,60);assert.equal(r.data.jsonText,undefined);}
      else {
        const raw=JSON.parse(r.data.jsonText),lesson={...prepareLesson(raw),id:raw.id},blocks=lesson.pages.flatMap(p=>p.blocks);finalLesson=lesson;
        assert.equal(lesson.pages.length,4);assert.equal(lesson.level,level);assert.equal(blocks.filter(p=>p.type==='teacher_notes').length,4);
        assert.equal(blocks.find(p=>p.type==='flashcards').cards.length,6);assert.equal(blocks.filter(p=>p.type==='multiple_choice').length,3);
        assert.equal(blocks.find(p=>p.type==='matching').pairs.length,5);assert.equal(blocks.find(p=>p.type==='spinning_wheel').items.length,5);
        assert.ok(blocks.filter(p=>['multiple_choice','inline_select','gap_fill'].includes(p.type)).every(p=>!needsReview(p)));
        assert.match(r.data.reviewWarning,/ключи/);
        const reading=blocks.find(p=>p.type==='text'&&p.text.includes(stages[0].p[0]));assert.equal(reading.text,input.text);
        assert.equal(blocks.length,new Set(blocks.map(p=>p.id)).size);
      }
    }
    assert.deepEqual((await request(env,undefined,'teacher',owner,'/api/lessons')).data,before,'no draft written by generation');
    const saved=await request(env,finalLesson,'teacher',owner,'/api/lessons');assert.equal(saved.status,200);
    const submitted=await request(env,{lessonId:saved.data.id,answers:correctAnswers(finalLesson)},'student','synthetic-stage-student','/api/homework/submit');
    assert.equal(submitted.status,200);assert.ok(submitted.data.total_questions>0);assert.equal(submitted.data.score,submitted.data.total_questions);
  }
  assert.equal(f.mock.callCount(),8);
});

test('teacher-only exact free/ZDR configuration and consent; oversized/malformed requests fail without any provider',async t=>{
  const f=t.mock.method(globalThis,'fetch',()=>{throw Error('forbidden');});const env=dbEnv(),input={...req(),stage:1,completed:[]};
  for(const role of ['student',null])assert.equal((await request(env,input,role)).status,403);
  assert.equal((await request(env,{...input,allowHosted:false})).status,503);
  assert.equal((await request(env,{...input,text:'a'.repeat(2501)})).status,422);
  assert.equal((await request(env,{...input,context:'я'.repeat(301)})).status,422);
  assert.equal((await request(env,{...input,text:'x'.repeat(33000)})).status,422);
  assert.equal((await request(env,{...input,stage:3})).status,422);
  for(const e of [{...providerEnv,AI_PROVIDER_MODE:'private'},{...providerEnv,AI_GROQ_ZDR_CONFIRMED:'false'},{...providerEnv,GROQ_FREE_MODEL:'openai/gpt-oss-20b'},{...providerEnv,GROQ_FREE_MAX_COMPLETION_TOKENS:'700'},{...providerEnv,JWT_SECRET:''}]) {
    const r=await generateProgressiveLessonStage(e,input,owner);assert.equal(r.code,'provider_not_configured');assert.ok(!freeAiStatus(e).providers.some(p=>p.progressiveLesson));
  }
  assert.ok(freeAiStatus(providerEnv).providers.some(p=>p.progressiveLesson&&p.provider==='groq'));
  assert.equal(f.mock.callCount(),0);
});

test('signed checkpoint requires same teacher, exact input, intact earlier stage and order',async t=>{
  const f=t.mock.method(globalThis,'fetch',async()=>response(teachOnly(fixture()[0])));const input=req();
  const first=await generateProgressiveLessonStage(providerEnv,{...input,stage:1,completed:[]},owner);assert.ok(first.success,first.error);
  const next={...input,stage:2,completed:[first.stageData]};
  for(const [body,actor] of [[{...next,topic:'Different topic'},owner],[{...next,format:'homework'},owner],[next,'different-teacher'],[{...next,completed:[{...first.stageData,content:{...first.stageData.content,goal:'Changed objective'}}]},owner],[{...next,completed:[{...first.stageData,proof:'0'.repeat(64)}]},owner]]) {
    const r=await generateProgressiveLessonStage(providerEnv,body,actor);assert.equal(r.code,'invalid_checkpoint');
  }
  assert.equal(f.mock.callCount(),1);
});

test('429 pauses without same-provider retry; validated prior stage resumes unchanged with explicit call',async t=>{
  const stages=fixture();let current=response(teachOnly(stages[0]));
  const f=t.mock.method(globalThis,'fetch',async()=>current);const env=dbEnv(),input=req();
  const first=await request(env,{...input,stage:1,completed:[]});assert.equal(first.status,200);
  const payload={...input,stage:2,completed:[first.data.stageData]};
  current=new Response('do not expose',{status:429,headers:{'Retry-After':'79'}});
  const paused=await request(env,payload);assert.equal(paused.status,429);assert.equal(paused.data.retryAfterSeconds,79);assert.equal(paused.data.code,'free_quota');assert.doesNotMatch(paused.data.error,/do not expose/);assert.equal(f.mock.callCount(),2);
  current=response(stages[1]);const resumed=await request(env,payload);assert.equal(resumed.status,200,resumed.data.error);assert.equal(resumed.data.nextStage,3);assert.equal(f.mock.callCount(),3);
});

test('invalid length, missing counts, fabricated reading evidence and unkeyed tasks never yield stage success or final draft',async t=>{
  const stages=fixture();let current;
  const f=t.mock.method(globalThis,'fetch',async()=>current);const input=req(),completed=[];
  for(const bad of [{...teachOnly(stages[0]),p:['Invented model reading.']},{...teachOnly(stages[0]),v:stages[0].v.slice(0,4)},{...teachOnly(stages[0]),v:stages[0].v.map((v,i)=>i===0?['not in supplied source',v[1],v[2]]:v)},{cannot_fit:true}]){
    current=response(bad);const r=await generateProgressiveLessonStage(providerEnv,{...input,stage:1,completed},owner);assert.equal(r.code,'invalid_stage');assert.equal(r.stageData,undefined);
  }
  current=response(teachOnly(stages[0]),'length');assert.equal((await generateProgressiveLessonStage(providerEnv,{...input,stage:1,completed},owner)).code,'invalid_stage');
  current=response(teachOnly(stages[0]));const a1=await generateProgressiveLessonStage(providerEnv,{...input,stage:1,completed},owner);assert.ok(a1.success,a1.error);completed.push(a1.stageData);
  for(const bad of [{...stages[1],q:stages[1].q.map((q,i)=>i===0?[...q.slice(0,3),'made up evidence']:q)},{...stages[1],m:stages[1].m.map((q,i)=>i===0?['not retained vocab',q[1]]:q)}]) {
    current=response(bad);const r=await generateProgressiveLessonStage(providerEnv,{...input,stage:2,completed},owner);assert.equal(r.code,'invalid_stage');assert.equal(r.stageData,undefined);
  }
  current=response(stages[1]);const a2=await generateProgressiveLessonStage(providerEnv,{...input,stage:2,completed},owner);assert.ok(a2.success,a2.error);completed.push(a2.stageData);
  current=response({...stages[2],i:['I [go|stay] daily.',...stages[2].i.slice(1)]});const invalid3=await generateProgressiveLessonStage(providerEnv,{...input,stage:3,completed},owner);assert.equal(invalid3.code,'invalid_stage');assert.equal(invalid3.stageData,undefined);
  current=response(stages[2]);const a3=await generateProgressiveLessonStage(providerEnv,{...input,stage:3,completed},owner);assert.ok(a3.success,a3.error);completed.push(a3.stageData);
  current=response({...stages[3],s:stages[3].s.slice(0,4)});const invalid4=await generateProgressiveLessonStage(providerEnv,{...input,stage:4,completed},owner);assert.equal(invalid4.code,'invalid_stage');assert.equal(invalid4.jsonText,undefined);assert.equal(completed.length,3);
  assert.equal(f.mock.callCount(),12);
});


test('32- and 90-word authentic sources are preserved byte-for-byte; no model reading accepted; four native exercise stages intact',async t=>{
  const short='Eva has a meeting at ten on Friday in Room 2. Tom cannot come at ten. Eleven is free for both. They agree on eleven, Room 2. Tom will bring the papers.';
  const rich='  Eva works in a small office. She has a meeting at ten on Friday in Room 2. Tom cannot come at ten. Eleven is free for both. Eva checks her calendar.\r\n\r\nTom sends a message. They agree on eleven in Room 2. Tom will bring the papers. The meeting stays on Friday. The new time is one hour later. The place does not change.\n\nEva writes the new time in her calendar. Eva keeps the old note and writes the new time beside it. Both colleagues have the new time.  ';
  assert.equal(progressiveWordCount(short),32);assert.equal(progressiveWordCount(rich),90);
  const stages=fixture();
  stages[0]={w:['Do you have meetings?','When are you free?','Can you meet on Friday?'],v:[['meeting','встреча','We have a meeting.'],['room','комната','This is Room 2.'],['free','свободный','I am free.'],['agree','соглашаться','We agree.'],['bring','приносить','I bring the papers.'],['papers','документы','Here are the papers.']],goal:'I can agree a new meeting time.',lang:'Can and cannot for availability',n:['Read for the original and new meeting times.','Ask the learner to point to each detail.']};
  stages[1]={q:[['When was the original meeting?',['Friday at ten','Friday at eleven','Monday at ten'],0,'meeting at ten on Friday'],['What new time do they agree?',['Ten','Eleven','Twelve'],1,'agree on eleven'],['What will Tom bring?',['A laptop','A ticket','The papers'],2,'Tom will bring the papers.']],m:[['meeting','a time to talk'],['room','a place inside a building'],['free','available'],['agree','say yes to a plan'],['bring','carry something to a place']],n:['Check understanding.','Ask the learner to find evidence.']};
  let current=stages[0];const fetch=t.mock.method(globalThis,'fetch',async(url,r)=>{
    const body=JSON.parse(r.body);if(Object.hasOwn(current,'w')){assert.match(body.messages[0].content,/IMMUTABLE READING/);assert.match(body.messages[0].content,/Do not include p, facts, reading/);assert.match(body.messages[0].content,/PRE-READING/);}
    return response(current);
  });
  // Both real failed responses contained fabricated reading. Even a reading of
  // the correct word count is not permitted in the source-mode model schema.
  for(const sample of [short,rich]) {
    const input={...req(),text:sample},completed=[],plan=progressiveReadingPlan('A1',sample);
    assert.equal(plan.sourcePreserved,true);assert.equal(plan.minWords,progressiveWordCount(sample));assert.equal(plan.maxWords,progressiveWordCount(sample));
    for(const bad of [{...stages[0],p:[sample]},{...stages[0],p:['Eva is happy. The office is quiet.']},{...stages[0],facts:['Invented facts']},{...stages[0],v:stages[0].v.slice(0,5)},{...stages[0],v:stages[0].v.map((v,i)=>i===0?['meet',v[1],v[2]]:v)}]){
      current=bad;assert.equal((await generateProgressiveLessonStage(providerEnv,{...input,stage:1,completed},owner)).code,'invalid_stage');
    }
    let result;
    for(let i=0;i<4;i++){current=stages[i];result=await generateProgressiveLessonStage(providerEnv,{...input,stage:i+1,completed},owner);assert.ok(result.success,result.error);completed.push(result.stageData);if(i===0){assert.deepEqual(result.readingPlan,plan);assert.deepEqual(result.stageData.content.p,progressiveSourceParagraphs(sample));}}
    const lesson=prepareLesson(JSON.parse(result.jsonText)),blocks=lesson.pages.flatMap(p=>p.blocks);
    assert.equal(lesson.pages.length,4);assert.ok(blocks.some(p=>p.type==='text'&&p.text===sample),'exact original reading, including whitespace/paragraphs');
    assert.equal(blocks.find(p=>p.type==='flashcards').cards.length,6);assert.equal(blocks.filter(p=>p.type==='multiple_choice').length,3);assert.equal(blocks.find(p=>p.type==='matching').pairs.length,5);
    assert.equal(blocks.find(p=>p.type==='inline_select').text.split('\n').length,3);assert.equal(blocks.find(p=>p.type==='gap_fill').text.split('\n').length,3);assert.equal(blocks.find(p=>p.type==='spinning_wheel').items.length,5);
  }
  assert.equal(fetch.mock.callCount(),18);
});

test('topic-only reading preserves original strict CEFR range; tiny source requires teacher choice instead of hallucinated padding',async t=>{
  assert.deepEqual(progressiveReadingPlan('A1','').minWords,70);assert.equal(progressiveReadingPlan('A1',req().text).minWords,progressiveWordCount(req().text));
  const stage=fixture()[0];let current={...stage,p:['A short fictional reading.','Not sufficient.','Not sufficient.'],facts:[]};
  const fetch=t.mock.method(globalThis,'fetch',async(url,r)=>{
    const body=JSON.parse(r.body);assert.match(body.messages[0].content,/exactly three reading paragraphs/);assert.match(body.messages[0].content,/target 90/);assert.match(body.messages[0].content,/clearly fictional/);return response(current);
  });
  const empty={...req(),text:'',stage:1,completed:[]};assert.equal((await generateProgressiveLessonStage(providerEnv,empty,owner)).code,'invalid_stage');
  current={...stage,facts:[]};assert.ok((await generateProgressiveLessonStage(providerEnv,empty,owner)).success);
  const tiny=await generateProgressiveLessonStage(providerEnv,{...empty,text:'Change a meeting.'},owner);assert.equal(tiny.code,'invalid_input');assert.match(tiny.error,/LEGO-блоке/);assert.equal(fetch.mock.callCount(),2);
});
