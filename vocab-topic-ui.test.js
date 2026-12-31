import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topicRequestCount, validateTopicBatch, generateTopicBatches, planTopicAppend } from './src/frontend/utils/vocabTopic.js';
const word = n => ({ word: `word ${n}`, translation: `перевод ${n}`, example: `Use word ${n} today.` });
const reply = (words,requestedCount=words.length) => { const withoutContextCount=words.filter(w=>!w.example?.trim()).length; return {success:true,mode:'vocab_generated',provider:'groq',requiresTeacherReview:true,words,requestedCount,acceptedCount:words.length,rejectedCount:requestedCount-words.length,withoutContextCount,partial:words.length<requestedCount||withoutContextCount>0}; };
test('Topic request budget is bounded for 10/20/30/40', () => {
  assert.deepEqual([10,20,30,40].map(n=>topicRequestCount(n)),[2,4,6,8]);
  assert.equal(topicRequestCount(40,8),7); assert.equal(topicRequestCount(20,20),0);
});
test('Topic batches send just the topic, level, target batch, previous proposed terms and explicit approval',async()=>{
  const requests=[],progress=[];let n=0;
  const words=await generateTopicBatches({topic:'Work',level:'A2',target:20,requestBatch:async body=>{requests.push(body);return reply(Array.from({length:body.count},()=>word(++n)));},onBatch:items=>progress.push(items.length)});
  assert.deepEqual(requests.map(r=>r.count),[5,5,5,5]); assert.deepEqual(progress,[5,10,15,20]); assert.equal(words.length,20);
  assert.deepEqual(requests[0],{topic:'Work',level:'A2',count:5,avoidWords:[],allowHosted:true});
  assert.deepEqual(requests[2].avoidWords,words.slice(0,10).map(w=>w.word));
});
test('429 stops without retry; verified partial remains and explicit resume starts remaining counts only',async()=>{
  const requests=[];let partial=[];
  await assert.rejects(generateTopicBatches({topic:'Work',level:'B1',target:20,requestBatch:async b=>{requests.push(b);if(requests.length>1)throw Object.assign(Error('quota'),{status:429});return reply(Array.from({length:b.count},(_,i)=>word(i+1)));},onBatch:items=>partial=items}),/quota/);
  assert.equal(requests.length,2);assert.equal(partial.length,5);
  let n=partial.length; const resumed=await generateTopicBatches({topic:'Work',level:'B1',target:20,previous:partial,requestBatch:async b=>{requests.push(b);return reply(Array.from({length:b.count},()=>word(++n)));}});
  assert.deepEqual(requests.slice(2).map(r=>r.count),[5,5,5]);assert.equal(resumed.length,20);
});
test('Cancelled in-flight request is not accepted and no future requests start',async()=>{
  const ctrl=new AbortController();let calls=0,batches=0;
  await assert.rejects(generateTopicBatches({topic:'Work',level:'B2',target:20,signal:ctrl.signal,requestBatch:async b=>{calls++;ctrl.abort();return reply(Array.from({length:b.count},(_,i)=>word(i)));},onBatch:()=>batches++}),/остановлена/);
  assert.equal(calls,1);assert.equal(batches,0);
});
test('Validated partial and missing context are accepted, yet never increase prior consent',async()=>{
  const requests=[];let n=0;const batches=[];
  const partial=await generateTopicBatches({topic:'Work',level:'B2',target:20,requestBatch:async b=>{requests.push(b);const terms=[word(++n),{...word(++n),example:''}];return reply(terms,b.count);},onBatch:(words,b)=>batches.push(b)});
  assert.equal(requests.length,4);assert.equal(partial.length,8);assert.equal(partial.filter(w=>!w.example).length,4);assert.ok(batches.every(b=>b.partial&&b.rejectedCount===3&&b.withoutContextCount===1));
  assert.deepEqual(requests.map(r=>r.avoidWords.length),[0,2,4,6]);
  const resumed=await generateTopicBatches({topic:'Work',level:'B2',target:20,previous:partial,requestBatch:async b=>{requests.push(b);return reply(Array.from({length:b.count},()=>word(++n)));}});
  assert.equal(resumed.length,20);assert.deepEqual(requests.slice(4).map(r=>r.count),[5,5,2]);assert.equal(new Set(resumed.map(w=>w.word)).size,20);
});
test('Zero valid response stops immediately and prior validated words are retained',async()=>{
  let calls=0,partial=[];
  await assert.rejects(generateTopicBatches({topic:'Work',level:'B2',target:20,requestBatch:async b=>{calls++;return calls===1?reply([word(1),word(2)],b.count):reply([],b.count);},onBatch:w=>partial=w}),/Сервис/);
  assert.equal(calls,2);assert.equal(partial.length,2);
});
test('Invalid provider responses, count metadata, missing core fields and normalized duplicates are rejected whole',()=>{
  assert.throws(()=>validateTopicBatch({...reply([word(1)]),provider:'other'},1),/Сервис/);
  assert.throws(()=>validateTopicBatch(reply([word(1)]),2),/Сервис/);
  assert.throws(()=>validateTopicBatch(reply([{...word(1),translation:''}]),1),/пустые/);
  assert.throws(()=>validateTopicBatch(reply([word(1),{...word(2),word:' WORD 1 '}]),2),/повтор/);
  assert.throws(()=>validateTopicBatch(reply([word(1)]),1,[{...word(1),word:'WORD  1'}]),/повтор/);
  assert.throws(()=>validateTopicBatch({...reply([{...word(1),example:''}]),withoutContextCount:0,partial:false},1),/Сервис/);
  assert.equal(validateTopicBatch(reply([{...word(1),example:''}]),1).withoutContextCount,1);
  assert.equal(validateTopicBatch({...reply([word(1)]),partial:true},1).partial,true); // backend may discard excess candidates with count still met
});
test('Consent cannot be enlarged beyond its original calculated request ceiling',async()=>{
  let calls=0; const result=await generateTopicBatches({topic:'Work',level:'B2',target:10,maxRequests:1,requestBatch:async b=>{calls++;return reply([word(1)],b.count);}});assert.equal(calls,1);assert.equal(result.length,1);
  await assert.rejects(generateTopicBatches({topic:'Work',level:'B2',target:10,maxRequests:3,requestBatch:async()=>{calls++;}}),/разрешённых/); assert.equal(calls,1);
});
test('Append preserves original, explicitly counts overlap and capacity instead of truncating',()=>{
  const existing=[word(1),word(2)];const generated=[{...word(1),word:' WORD 1 '},word(3),word(4)];
  const plan=planTopicAppend(existing,generated,3); assert.deepEqual(plan.words,[word(3),word(4)]);assert.equal(plan.duplicateCount,1);assert.equal(plan.fits,false);assert.equal(existing.length,2);
  assert.equal(planTopicAppend(existing,generated,4).fits,true);
});
