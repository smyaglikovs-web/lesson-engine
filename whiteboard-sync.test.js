import test from 'node:test';
import assert from 'node:assert/strict';
import { createBoardPublisher } from './src/frontend/components/FloatingWhiteboard.sync.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async predicate => { for(let i=0;i<500;i++){ if(predicate()) return; await wait(2); }assert.fail('board update timed out'); };
test('live board serializes slow writes and coalesces fast changes into one latest sheet', async()=>{
  const sends=[],acks=[],phases=[];let sheet='',release,active=0,maxActive=0;
  const q=createBoardPublisher({debounceMs:5,maxWaitMs:20,minIntervalMs:2,getSnapshot:()=>sheet,
    send:async s=>{active++;maxActive=Math.max(maxActive,active);sends.push(s);await new Promise(r=>{release=r});active--;return true;},onAcknowledged:x=>acks.push(x),onPhase:x=>phases.push(x)});
  try{q.change(true);await until(()=>sends.length===1);for(const v of ['a','ab','abc']){sheet=v;q.change();}
    assert.deepEqual(sends,['']); release();await until(()=>sends.length===2);assert.deepEqual(sends,['','abc']);release();await until(()=>acks.length===1);
    assert.deepEqual(acks,['abc']);assert.equal(maxActive,1);assert.equal(phases.at(-1),'sent');}finally{q.dispose();}
});
test('failed board update remains pending until explicit retry succeeds and uses newest edit',async()=>{
  let state='draft',online=false;const sends=[],phases=[],acks=[];
  const q=createBoardPublisher({debounceMs:5,maxWaitMs:20,minIntervalMs:0,getSnapshot:()=>state,send:async s=>{sends.push(s);return online;},onAcknowledged:x=>acks.push(x),onPhase:s=>phases.push(s)});
  try{q.change(true);await until(()=>phases.at(-1)==='error');assert.equal(acks.length,0);state='updated offline';q.change();online=true;q.retry();
    await until(()=>phases.at(-1)==='sent');assert.deepEqual(sends,['draft','updated offline']);assert.deepEqual(acks,['updated offline']);}finally{q.dispose();}
});
test('disposing a closing view cancels queued board work and ignores a late acknowledgement',async()=>{
  let release,done=false;const q=createBoardPublisher({getSnapshot:()=>({}),send:()=>new Promise(r=>{release=r}),onPhase:()=>{},onAcknowledged:()=>{done=true}});
  q.change(true);await until(()=>!!release);q.change();q.dispose();release(true);await wait(10);assert.equal(done,false);
});
test('a replaced board session does not retry and overwrite the newer workspace',async()=>{
  let sends=0;const phases=[];const q=createBoardPublisher({debounceMs:5,maxWaitMs:9,minIntervalMs:0,getSnapshot:()=>({}),send:async()=>{sends++;return {superseded:true}},onPhase:p=>phases.push(p),onAcknowledged:()=>assert.fail('stale board accepted')});
  try { q.change(true);await until(()=>phases.at(-1)==='superseded');q.change(true);q.retry();await wait(15);assert.equal(sends,1); } finally{q.dispose();}
});
