import test from 'node:test';
import assert from 'node:assert/strict';
import { progressiveInput, newProgressiveCheckpoint, restoreProgressiveCheckpoint, progressiveRequest,
  reserveProgressiveRequest, acceptProgressiveStage, failProgressiveStage, remainingCooldown, validateFinalLesson } from './src/frontend/components/builder/progressiveLesson.js';
const input={topic:'  Local library visit ',level:'A2',context:'Adult learner',text:'Short practice.',format:'live',durationMinutes:45};
const final={title:'Library lesson',topic:'Library visit',level:'A2',pages:Array.from({length:4},(_,i)=>({id:'p'+i,title:'Part '+(i+1),blocks:[{id:'b'+i,type:'text',text:'Read and speak.'}]}))};
const response=(n,extras={})=>({success:true,stage:n,provider:'groq',model:'test-model',requiresTeacherReview:true,
  stageData:{version:1,stage:n,content:{original:'stage '+n},proof:'test-proof-'+n},
  ...(n<4?{nextStage:n+1,cooldownSeconds:60}:{jsonText:JSON.stringify(final)}),...extras});

test('progressive inputs are frozen exactly, byte-limited and never silently truncated',()=>{
  const ready=progressiveInput(input);
  assert.equal(ready.topic,'Local library visit');
  assert.throws(()=>progressiveInput({...input,context:'я'.repeat(301)}),/600/);
  assert.throws(()=>progressiveInput({...input,text:'я'.repeat(1251)}),/500/);
  assert.throws(()=>progressiveInput({...input,topic:'a'.repeat(201)}),/200/);
  assert.throws(()=>progressiveInput({...input,durationMinutes:14}),/15/);
  const job=newProgressiveCheckpoint(input,0,'test-id');
  assert.deepEqual(progressiveRequest(job),{...ready,stage:1,completed:[],allowHosted:true});
  // No consent, credentials, or running state is persisted in the checkpoint.
  assert(!('allowHosted' in job));assert(!('running' in job));
  assert.deepEqual(restoreProgressiveCheckpoint(JSON.stringify(job)),job);
});

test('strict stage ordering, immutable checkpoint and signed earlier stages preserved verbatim',()=>{
  const job=newProgressiveCheckpoint(input);
  const a=acceptProgressiveStage(reserveProgressiveRequest(job,1000),response(1),2000);
  assert.equal(a.notBefore,62000);
  assert.equal(job.completed.length,0);
  assert.equal(a.completed.length,1);
  assert.deepEqual(progressiveRequest(restoreProgressiveCheckpoint(a)).completed,[response(1).stageData]);
  assert.throws(()=>acceptProgressiveStage(a,response(3)),/проверку/);
  assert.throws(()=>acceptProgressiveStage(a,response(2,{provider:'other'})),/проверку/);
  assert.throws(()=>acceptProgressiveStage(a,response(2,{requiresTeacherReview:false})),/проверку/);
  assert.throws(()=>restoreProgressiveCheckpoint({...a,completed:[response(2).stageData]}),/черновик/);
  assert.equal(remainingCooldown(a,0,32000),30);
});

test('rate-limit and uncertain errors extend cooldown without losing completed parts',()=>{
  let job=acceptProgressiveStage(newProgressiveCheckpoint(input),response(1),1000);
  job=reserveProgressiveRequest(job,61000);
  const failure=failProgressiveStage(job,{status:429,data:{code:'free_quota',retryAfterSeconds:125},message:'Retry later'},62000);
  assert.equal(failure.notBefore,187000);
  assert.deepEqual(failure.completed,job.completed);
  assert.match(failure.error,/Лимит бесплатного Groq/);
  assert.equal(remainingCooldown(failure,200000,62000),138);
  const lost=failProgressiveStage(job,new Error('Timeout'),63000);
  assert.equal(lost.notBefore,123000);
  assert.equal(reserveProgressiveRequest(job,63000).notBefore,123000);
});

test('completion requires a native four-page result and remains separate from the editor',()=>{
  let job=newProgressiveCheckpoint(input);
  for(let n=1;n<4;n++)job=acceptProgressiveStage(job,response(n),n*60000);
  assert.throws(()=>acceptProgressiveStage(job,response(4,{jsonText:'{"pages":[]}' })),/четыре/);
  assert.throws(()=>validateFinalLesson(JSON.stringify({...final,pages:final.pages.slice(0,3)})),/четыре/);
  const done=acceptProgressiveStage(job,response(4),240000);
  assert.equal(done.completed.length,4);assert.deepEqual(JSON.parse(done.finalJsonText),final);
  assert.equal(validateFinalLesson(done.finalJsonText).pages.length,4);
  assert.deepEqual(restoreProgressiveCheckpoint(done),done);
  assert.throws(()=>progressiveRequest(done),/готовы/);
});
