import test from 'node:test';
import assert from 'node:assert/strict';
import {apiFetch,bindAuthSession,getAuthToken,invalidateAuthSession,clearAuthTokens,isAuthSessionCurrent} from './src/frontend/utils/api.js';

test('a stale tab never sends or accepts requests with a different browser account',async t=>{
  const globalDescriptors=Object.fromEntries(['window','localStorage'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  const values=new Map();
  Object.defineProperty(globalThis,'window',{value:{},configurable:true});
  Object.defineProperty(globalThis,'localStorage',{value:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)},configurable:true});
  t.after(()=>{invalidateAuthSession();for(const [k,d] of Object.entries(globalDescriptors)){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}});
  let resolveResponse;
  const calls=[];
  const fetch=t.mock.method(globalThis,'fetch',async (_url,opts)=>{
    calls.push(opts.headers.Authorization);
    return new Promise(resolve=>{resolveResponse=resolve;});
  });
  const denied=e=>e.code==='auth_session_changed';
  values.set('auth_jwt','token-A');
  await assert.rejects(apiFetch('/api/dictionary'),denied); // unverified
  assert.ok(bindAuthSession('token-A'));
  assert.ok(isAuthSessionCurrent());
  values.set('auth_jwt','token-B'); // event not delivered yet
  await assert.rejects(apiFetch('/api/dictionary/add',{method:'POST',body:'{}'}),denied);
  assert.equal(fetch.mock.callCount(),0);
  assert.equal(clearAuthTokens('token-A'),false);
  assert.equal(getAuthToken(),'token-B'); // no destructive stale clear
  assert.ok(bindAuthSession('token-B'));
  const pending=apiFetch('/api/student/history');
  assert.deepEqual(calls,['Bearer token-B']);
  values.set('auth_jwt','token-A');invalidateAuthSession();assert.ok(bindAuthSession('token-A'));
  resolveResponse(Response.json([{private:'B'}]));
  await assert.rejects(pending,denied);
  // Even a switch away and back to the same token changes the boundary epoch.
  const second=apiFetch('/api/student/history');
  invalidateAuthSession();assert.ok(bindAuthSession('token-A'));
  resolveResponse(Response.json([{private:'stale'}]));
  await assert.rejects(second,denied);
  const third=apiFetch('/api/student/history');
  resolveResponse(Response.json([{private:'A'}]));
  assert.deepEqual(await third,[{private:'A'}]);
  values.delete('auth_jwt');values.set('teacher_jwt','legacy-teacher-token');
  assert.equal(getAuthToken(),'legacy-teacher-token');
  invalidateAuthSession();assert.ok(bindAuthSession('legacy-teacher-token'));
  const fourth=apiFetch('/api/lessons');
  assert.equal(calls.at(-1),'Bearer legacy-teacher-token');
  resolveResponse(Response.json([]));assert.deepEqual(await fourth,[]);

});
