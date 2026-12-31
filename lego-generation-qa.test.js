import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from './src/worker.js';
import { signJWT } from './src/api/auth.js';
import { prepareLesson } from './src/lessonInput.js';
import { needsReview } from './src/gradingMode.js';
import { fullA1ProviderFixture, fullB2ProviderFixture, topicA1, contextA1, sourceA1,
  invalidFullProvider, validRevision, validExpansion, validShortening, validRevisionStrict, invalidChoice, invalidInline, validInline, validChoice, validOpen } from './test-fixtures/lego-generation-fixtures.js';

const strict = process.env.LEGO_EXPECT_STRICT === '1';
const db = new DatabaseSync(':memory:');
const DB = {
  prepare(sql) {
    const stmt = db.prepare(sql);
    let params = [];
    return {
      bind(...args) { params = args; return this; },
      run: () => stmt.run(...params),
      first: () => stmt.get(...params),
      all: () => ({results:stmt.all(...params)})
    };
  },
  batch(stmts) {
    db.exec('BEGIN');
    try {const r=stmts.map(stmt=>stmt.run());db.exec('COMMIT');return r;}
    catch(e){db.exec('ROLLBACK');throw e;}
  }
};
const env={DB,JWT_SECRET:'synthetic-local-qa-test-key',AI_PROVIDER_MODE:'hosted',
  AI_ENABLE_CLOUDFLARE_FREE_FALLBACK:'true',AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'true'};
let actorId=0;
function provider(values) {
  let i=0;
  const calls=[];
  const AI={run:async(model,input)=>{
    calls.push({model,input});
    const result=values[Math.min(i++,values.length-1)];
    return {response:JSON.stringify(result)};
  }};
  return {env:{...env,AI},calls};
}
async function request(e, path, body, role='teacher', id) {
  const token=role ? await signJWT({role,id:id||'qa-user-'+(++actorId),name:'Synthetic QA'}, e.JWT_SECRET) : null;
  const r=await worker.fetch(new Request('https://synthetic.invalid'+path,{
    method:body===undefined?'GET':'POST',
    headers:{...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json'},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  }),e);
  return {status:r.status,data:await r.json()};
}
const fullPayload=(level, format='live')=>({topic:topicA1,level,text:sourceA1,context:contextA1,format,allowHosted:true,duration:45});
const blocks=l=>l.pages.flatMap(p=>p.blocks);
function correctAnswers(lesson) {
  return Object.fromEntries(blocks(lesson).flatMap(b=>{
    if(needsReview(b))return [];
    if(b.type==='multiple_choice')return [[b.id,{selected:b.correct,submitted:true}]];
    if(b.type==='matching')return [[b.id,{matched:b.pairs,mistakes:0}]];
    if(b.type==='gap_fill'){
      const keys={};b.text.split('\n').filter(l=>l.trim()).forEach((line,i)=>line.split(/\[(.*?)\]/g).forEach((text,j)=>{if(j%2)keys[i+'_'+j]=text.split('|')[0].replace(/\*$/,'')}));
      return [[b.id,{userAnswers:keys,submitted:true}]];
    }
    if(b.type==='inline_select'){
      const keys={};b.text.split('\n').filter(l=>l.trim()).forEach((line,i)=>line.split(/\[(.*?)\]/g).forEach((text,j)=>{if(j%2)keys[i+'_'+j]=text.split('|').find(o=>o.trim().endsWith('*')).trim().slice(0,-1).trim()}));
      return [[b.id,{selections:keys,submitted:true}]];
    }
    return [];
  }));
}
function assertComplete(lesson) {
  assert.equal(lesson.pages.length,4,'a complete four-stage lesson');
  const all=blocks(lesson), types=new Set(all.map(b=>b.type));
  for (const type of ['heading','text','flashcards','multiple_choice','matching','grammar_card','gap_fill','inline_select','open_input','teacher_notes'])assert.ok(types.has(type),type);
  assert.equal(all.length,new Set(all.map(b=>b.id)).size,'unique IDs for answer state');
  assert.ok(all.every(b=>b.id));
  assert.ok(all.filter(b=>b.type==='multiple_choice').every(b=>!needsReview(b) && new Set(b.options.map(o=>o.trim().toLowerCase())).size===b.options.length));
  assert.ok(all.filter(b=>b.type==='inline_select').every(b=>!needsReview(b)));
  assert.ok(all.filter(b=>b.type==='gap_fill').every(b=>!needsReview(b)));
  assert.ok(!JSON.stringify(lesson).includes('Key Concept'),'no fabricated generic fallback vocabulary');
}

test('authorized full topic generation returns an editable unsaved draft; save, reload, and native grade all correct/missing answers (A1/B2 fixture)', async ()=>{
  for(const [level,fixture] of [['A1',fullA1ProviderFixture()],['B2',fullB2ProviderFixture()]]){
    const p=provider([fixture]), owner='qa-owner-'+level;
    const before=(await request(p.env,'/api/lessons',undefined,'teacher',owner)).data;
    const {status,data}=await request(p.env,'/api/ai/generate',level==='A1'?fullPayload(level):{...fullPayload(level),text:'',topic:'Negotiate a meeting',context:'Synthetic adult B2 professional discussion'},'teacher',owner);
    assert.equal(status,200,data.error);
    assert.equal(data.success,true);
    const raw=JSON.parse(data.jsonText), lesson={...prepareLesson(raw),id:raw.id};
    assert.equal(lesson.level,level);
    assertComplete(lesson);
    assert.equal(p.calls.length,1);
    const providerText=JSON.stringify(p.calls[0].input.messages);
    assert.ok(providerText.includes(level));
    if(level==='A1')assert.ok(providerText.includes(topicA1));
    assert.deepEqual((await request(p.env,'/api/lessons',undefined,'teacher',owner)).data,before,'draft not silently saved');
    const saved=await request(p.env,'/api/lessons',lesson,'teacher',owner);
    assert.equal(saved.status,200);
    const reloaded=(await request(p.env,'/api/lessons/'+saved.data.id,undefined,'teacher',owner)).data;
    assert.deepEqual(blocks(reloaded).map(b=>b.id),blocks(lesson).map(b=>b.id));
    const full=await request(p.env,'/api/homework/submit',{lessonId:saved.data.id,answers:correctAnswers(reloaded)},'student');
    assert.equal(full.status,200);
    assert.ok(full.data.total_questions>0);
    assert.equal(full.data.score,full.data.total_questions);
    const empty=await request(p.env,'/api/homework/submit',{lessonId:saved.data.id,answers:{}},'student');
    assert.equal(empty.data.score,0);
    assert.equal(empty.data.total_questions,full.data.total_questions);
  }
});
test('teacher-only new exercise API entry; learner/guest cannot invoke mock AI',async()=>{
  const p=provider([validChoice]);
  for(const role of ['student',null]){
    const response=await request(p.env,'/api/ai/transform-block',{actions:['listening'],sourceBlock:{type:'text',text:sourceA1}},role);
    assert.equal(response.status,403);
  }
  assert.equal(p.calls.length,0);
});
test('legacy refine and add validate schema, preserve source data before teacher applies locally',async()=>{
  const source={id:'old-42',type:'text',text:sourceA1};
  const snapshot=structuredClone(source);
  const a=provider([validRevision]);
  const out=await request(a.env,'/api/ai/transform-block',{actions:['revise'],sourceBlock:source,sourceText:sourceA1,instruction:'Shorten without changing the day, time or room.',level:'A1',allowHosted:true});
  assert.equal(out.status,200);assert.equal(out.data.newBlocks.length,1);assert.equal(out.data.newBlocks[0].type,'text');
  assert.deepEqual(source,snapshot);
  const b=provider([validInline]);
  const add=await request(b.env,'/api/ai/transform-block',{actions:['inline_select'],sourceBlock:source,sourceText:sourceA1,level:'A1',allowHosted:true});
  assert.equal(add.status,200);assert.ok(!needsReview(add.data.newBlocks[0]));
  assert.deepEqual(source,snapshot);
});

// These expectations expose concrete V5 weaknesses. Enable them when testing
// the backend quality patch (LEGO_EXPECT_STRICT=1). Keep examples independent
// of exact wording or model output outside the mock fixture.
test('strict: incomplete full lesson rejected/retried, never converted into fake finished lesson',{skip:!strict},async()=>{
  const p=provider([invalidFullProvider(),fullA1ProviderFixture()]);
  const out=await request(p.env,'/api/ai/generate',fullPayload('A1'));
  assert.equal(out.status,200,out.data.error);assert.ok(p.calls.length>1);
  assertComplete(prepareLesson(JSON.parse(out.data.jsonText)));
  const bad=provider([invalidFullProvider()]);
  const rejected=await request(bad.env,'/api/ai/generate',fullPayload('A1'));
  assert.ok(rejected.status>=400 || !rejected.data.success,'invalid provider cannot report success');
  assert.ok(rejected.data.error);
});
test('strict: actual audience, source, requested format and target CEFR reach AI; draft is reviewed',{skip:!strict},async()=>{
  const p=provider([fullA1ProviderFixture()]);
  const out=await request(p.env,'/api/ai/generate',fullPayload('A1','homework'));
  assert.equal(out.status,200,out.data.error);
  const prompt=JSON.stringify(p.calls[0].input.messages);
  assert.ok(prompt.includes(contextA1),'context ignored');
  assert.ok(prompt.includes(sourceA1),'source ignored');
  assert.match(prompt,/homework/i,'format ignored when source exists');
  assert.match(prompt,/A1/);
  const lesson=prepareLesson(JSON.parse(out.data.jsonText));
  assert.ok(lesson.pages.every(page=>page.blocks.some(b=>b.type==='teacher_notes') || /homework|домаш/i.test(page.title)), 'clear stage-level guidance; autonomous stages may use homework title');
});
test('strict: each explicit operation returns exactly one native compatible block; bad keys retry',{skip:!strict},async()=>{
  const source={id:'old-text',type:'text',text:sourceA1};
  for (const operation of ['generate','append']){
    const p=provider([invalidChoice,validChoice]);
    const out=await request(p.env,'/api/ai/transform-block',{operation,targetType:'multiple_choice',sourceBlock:source,sourceText:sourceA1,instruction:'Write a comprehension question.',level:'A1',allowHosted:true});
    assert.equal(out.status,200,out.data.error);assert.equal(out.data.newBlocks.length,1);
    const b=out.data.newBlocks[0];
    assert.equal(b.type,'multiple_choice');
    assert.ok(!needsReview(b));assert.equal(new Set(b.options).size,b.options.length);
    assert.ok(p.calls.length>1);
  }
  for(const operation of ['revise','expand','shorten']){
    const fixture=operation==='expand'?validExpansion:operation==='shorten'?validShortening:validRevisionStrict;
    const rejected=operation==='expand'?validShortening:operation==='shorten'?validExpansion:validChoice;
    const p=provider([rejected,fixture]);
    const out=await request(p.env,'/api/ai/transform-block',{operation,targetType:'text',sourceBlock:source,sourceText:sourceA1,instruction:'Keep meeting details.',level:'A1',allowHosted:true});
    assert.equal(out.status,200,operation+': '+(out.data.error||''));
    assert.equal(out.data.newBlocks.length,1);
    const block=out.data.newBlocks[0];
    assert.equal(block.type,'text');assert.equal(block.id,source.id);
    assert.ok(p.calls.length>1,operation+' should reject the incompatible first response');
    const words=text=>text.trim().split(/\s+/).length;
    if(operation==='expand')assert.ok(words(block.text)>words(source.text));
    if(operation==='shorten')assert.ok(words(block.text)<words(source.text));
    assert.match(block.text,/Friday/);assert.match(block.text,/Room 2/);assert.match(block.text,/eleven/);assert.match(block.text,/papers/);
  }
  const p=provider([invalidInline,validInline]);
  const out=await request(p.env,'/api/ai/transform-block',{operation:'append',targetType:'inline_select',sourceBlock:source,sourceText:sourceA1,level:'A1',allowHosted:true});
  assert.equal(out.status,200,out.data.error);assert.ok(p.calls.length>1);assert.ok(!needsReview(out.data.newBlocks[0]));
});
test('strict: explicit free-hosted fallback requires teacher opt-in and server hard-free confirmation',{skip:!strict},async()=>{
  for(const [allowHosted,patch] of [[false,{}],[true,{AI_ENABLE_CLOUDFLARE_FREE_FALLBACK:'false'}],[true,{AI_CLOUDFLARE_HARD_FREE_CONFIRMED:'false'}]]){
    const p=provider([validChoice]);p.env={...p.env,...patch};
    const out=await request(p.env,'/api/ai/transform-block',{operation:'generate',targetType:'multiple_choice',sourceText:sourceA1,level:'A1',allowHosted});
    assert.ok(out.status>=400 || !out.data.success);
    assert.equal(p.calls.length,0,'no authorized free provider; must not invoke');
  }
});
