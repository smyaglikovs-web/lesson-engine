import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topicRequestCount, validateTopicBatch, generateTopicBatches, planTopicAppend } from './src/frontend/utils/vocabTopic.js';
const word = n => ({ word: `word ${n}`, translation: `перевод ${n}`, example: `Use word ${n} today.` });
const reply = words => ({success:true,mode:'vocab_generated',provider:'groq',requiresTeacherReview:true,words});
test('Topic request budget is bounded for 10/20/30/40', () => {
  assert.deepEqual([10,20,30,40].map(n=>topicRequestCount(n)),[2,3,4,5]);
  assert.equal(topicRequestCount(40,8),4); assert.equal(topicRequestCount(20,20),0);
});
test('Topic batches send just the topic, level, target batch, previous proposed terms and explicit approval',async()=>{
  const requests=[],progress=[];let n=0;
  const words=await generateTopicBatches({topic:'Work',level:'A2',target:20,requestBatch:async body=>{requests.push(body);return reply(Array.from({length:body.count},()=>word(++n)));},onBatch:items=>progress.push(items.length)});
  assert.deepEqual(requests.map(r=>r.count),[8,8,4]); assert.deepEqual(progress,[8,16,20]); assert.equal(words.length,20);
  assert.deepEqual(requests[0],{topic:'Work',level:'A2',count:8,avoidWords:[],allowHosted:true});
  assert.deepEqual(requests[2].avoidWords,words.slice(0,16).map(w=>w.word));
});
test('429 stops without retry; verified partial remains and explicit resume starts remaining counts only',async()=>{
  const requests=[];let partial=[];
  await assert.rejects(generateTopicBatches({topic:'Work',level:'B1',target:20,requestBatch:async b=>{requests.push(b);if(requests.length>1)throw Object.assign(Error('quota'),{status:429});return reply(Array.from({length:b.count},(_,i)=>word(i+1)));},onBatch:items=>partial=items}),/quota/);
  assert.equal(requests.length,2);assert.equal(partial.length,8);
  let n=partial.length; const resumed=await generateTopicBatches({topic:'Work',level:'B1',target:20,previous:partial,requestBatch:async b=>{requests.push(b);return reply(Array.from({length:b.count},()=>word(++n)));}});
  assert.deepEqual(requests.slice(2).map(r=>r.count),[8,4]);assert.equal(resumed.length,20);
});
test('Cancelled in-flight request is not accepted and no future requests start',async()=>{
  const ctrl=new AbortController();let calls=0,batches=0;
  await assert.rejects(generateTopicBatches({topic:'Work',level:'B2',target:20,signal:ctrl.signal,requestBatch:async b=>{calls++;ctrl.abort();return reply(Array.from({length:b.count},(_,i)=>word(i)));},onBatch:()=>batches++}),/остановлена/);
  assert.equal(calls,1);assert.equal(batches,0);
});
test('Invalid provider responses, count, blank fields and normalized duplicates are rejected whole',()=>{
  assert.throws(()=>validateTopicBatch({...reply([word(1)]),provider:'other'},1),/Сервис/);
  assert.throws(()=>validateTopicBatch(reply([word(1)]),2),/Сервис/);
  assert.throws(()=>validateTopicBatch(reply([{...word(1),example:''}]),1),/пустые/);
  assert.throws(()=>validateTopicBatch(reply([word(1),{...word(2),word:' WORD 1 '}]),2),/повтор/);
  assert.throws(()=>validateTopicBatch(reply([word(1)]),1,[{...word(1),word:'WORD  1'}]),/повтор/);
});
test('Append preserves original, explicitly counts overlap and capacity instead of truncating',()=>{
  const existing=[word(1),word(2)];const generated=[{...word(1),word:' WORD 1 '},word(3),word(4)];
  const plan=planTopicAppend(existing,generated,3); assert.deepEqual(plan.words,[word(3),word(4)]);assert.equal(plan.duplicateCount,1);assert.equal(plan.fits,false);assert.equal(existing.length,2);
  assert.equal(planTopicAppend(existing,generated,4).fits,true);
});
