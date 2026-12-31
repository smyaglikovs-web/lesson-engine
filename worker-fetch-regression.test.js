import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Miniflare} from 'miniflare'; // Wrangler's pinned local Workers runtime.

// A Node fetch mock alone cannot detect runtime incompatibility with redirect:
// 'error'. Exercise unmodified application modules inside actual workerd with
// the deployment's compatibility date. All outbound requests are intercepted
// in-process with synthetic responses; no provider credentials or network.
const moduleSource=name=>readFileSync(new URL('./src/api/'+name,import.meta.url),'utf8');
const compatibilityDate=readFileSync(new URL('./wrangler.toml',import.meta.url),'utf8').match(/^compatibility_date\s*=\s*"([^"\n]+)"/m)[1];
const entry=`
import { inferProgressiveGroq, inferFree } from './freeInference.js';
import { privateRequest } from './privateInference.js';
const parse=JSON.parse;
export default { async fetch(request){
  const path=new URL(request.url).pathname;
  if(path==='/groq')return Response.json(await inferProgressiveGroq({JWT_SECRET:'synthetic-jwt-for-mock',GROQ_API_KEY:'synthetic-groq',GROQ_FREE_MODEL:'qwen/qwen3.8-27b',AI_ENABLE_GROQ_FREE:'true',AI_GROQ_HARD_FREE_CONFIRMED:'true',AI_GROQ_ZDR_CONFIRMED:'true'},
    {systemPrompt:'Respond in JSON',userContent:'Synthetic material',allowHosted:true,useDefaultReasoning:true,acceptRaw:parse}));
  if(path==='/openrouter')return Response.json(await inferFree({OPENROUTER_API_KEY:'synthetic-router',AI_ENABLE_OPENROUTER_FREE:'true',OPENROUTER_FREE_TEXT_MODEL:'example/text:free',OPENROUTER_FREE_TEXT_PROVIDER:'fixture'},
    {systemPrompt:'Respond in JSON',userContent:'Synthetic material',allowHosted:true,acceptRaw:parse}));
  const env={PRIVATE_TEXT_BASE_URL:'https://synthetic-private.invalid/v1',PRIVATE_TEXT_TOKEN:'synthetic-private',PRIVATE_TTS_BASE_URL:'https://synthetic-private.invalid/v1',PRIVATE_TTS_TOKEN:'synthetic-private'};
  try {return Response.json({data:await privateRequest(env,path==='/speech'?'speech':'chat',{message:'Synthetic material'},r=>r.json(),1000)});}
  catch {return Response.json({error:'Private request rejected'});}
} };`;

test('deployed workerd sends provider requests and rejects redirects without forwarding auth or data',async()=>{
  const calls=[];
  let responseStatus=200;
  const mf=new Miniflare({modules:[{type:'ESModule',path:'fixture.js',contents:entry},...['freeInference.js','privateInference.js'].map(name=>({type:'ESModule',path:name,contents:moduleSource(name)}))],compatibilityDate,
    outboundService:async request=>{
      const body=await request.json();
      calls.push({url:request.url,method:request.method,auth:request.headers.get('authorization'),body});
      if(responseStatus!==200)return new Response('Must not consume secret provider body',{status:responseStatus,headers:{Location:'https://must-not-follow.invalid/secret'}});
      if(request.url.startsWith('https://synthetic-private.invalid/'))return Response.json({value:42});
      return Response.json({choices:[{finish_reason:'stop',message:{content:'{"value":42}'}}]});
    }});
  async function dispatch(path){return (await mf.dispatchFetch('http://localhost'+path)).json();}
  const endpoints=[['/groq','https://api.groq.com/openai/v1/chat/completions','synthetic-groq'],['/openrouter','https://openrouter.ai/api/v1/chat/completions','synthetic-router'],['/private','https://synthetic-private.invalid/v1/chat/completions','synthetic-private'],['/speech','https://synthetic-private.invalid/v1/audio/speech','synthetic-private']];
  try {
    for(const [path,url,secret] of endpoints){
      const before=calls.length, result=await dispatch(path);
      assert.deepEqual(result.data,{value:42},JSON.stringify(result));
      assert.equal(calls.length,before+1);
      assert.equal(calls.at(-1).url,url);
      assert.equal(calls.at(-1).method,'POST');
      assert.equal(calls.at(-1).auth,'Bearer '+secret);
    }
    for(const status of [301,302,303,307,308]){
      responseStatus=status;
      for(const [path,url] of endpoints){
        const before=calls.length, result=await dispatch(path);
        assert.ok(result.error);
        assert.ok(!result.data);
        if(path==='/groq')assert.deepEqual(result.diagnostic,{provider:'groq',kind:'redirect_rejected',httpStatus:status});
        assert.equal(calls.length,before+1,'redirect must not send a second request');
        assert.equal(calls.at(-1).url,url);
        assert.doesNotMatch(JSON.stringify(result),/must-not-follow|secret provider body|synthetic-groq|synthetic-router|synthetic-private/);
      }
    }
    assert.equal(calls.length,24);
    assert.ok(calls.every(request=>!request.url.includes('must-not-follow.invalid')));
  }finally{await mf.dispose();}
});
