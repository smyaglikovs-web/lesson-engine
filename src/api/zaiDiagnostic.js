import { getAuthenticatedUser } from './auth.js';
import { isDiagnosticOwner } from '../diagnosticOwner.js';
import { inferenceMode } from './privateInference.js';

const url = 'https://api.z.ai/api/paas/v4/chat/completions';
const model = 'glm-4.7-flash';
const table = 'zai_diagnostic_v1';
const states = ['pending', 'verified', 'auth_denied', 'rate_limited', 'unavailable', 'unexpected'];
const reply = (state, status = 200) => Response.json({state}, {status, headers: {'Cache-Control':'no-store'}});

// Called only after an operator confirms this exact model remains free and the
// account cannot be billed. Never accepts lesson material, a URL, or a model.
async function singleRequest(key) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      method:'POST', redirect:'manual', signal:controller.signal,
      headers:{'Content-Type':'application/json', Authorization:'Bearer '+key},
      body:JSON.stringify({model, messages:[{role:'user', content:'Reply READY'}],
        thinking:{type:'disabled'}, max_tokens:64, stream:false})
    });
    if (response.status !== 200) {
      if ([401,403].includes(response.status)) return 'auth_denied';
      if (response.status === 429) return 'rate_limited';
      return 'unavailable';
    }
    if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('Content-Type') || '') || !response.body) return 'unexpected';
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let size = 0, text = '';
    try {
      while (true) {
        const {done,value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 8192) return 'unexpected';
        text += decoder.decode(value,{stream:true});
      }
      text += decoder.decode();
    } finally { reader.releaseLock(); }
    let data;
    try { data = JSON.parse(text); } catch { return 'unexpected'; }
    const choice = data?.choices?.[0], msg = choice?.message;
    return data?.model === model && !data.error && Array.isArray(data.choices) && data.choices.length === 1 &&
      choice?.finish_reason === 'stop' && msg?.role === 'assistant' && !msg.tool_calls && !msg.function_call &&
      !msg.refusal && typeof msg.content === 'string' && msg.content.trim() === 'READY' ? 'verified' : 'unexpected';
  } catch { return 'unavailable'; }
  finally { clearTimeout(timer); controller.abort(); }
}

// No schema writes on an ordinary visit; only the one approved POST creates
// a dedicated singleton. A lost ACK, retry, timeout or crashed isolate must
// never authorize another external attempt.
async function storedState(db) {
  const exists = await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").bind(table).first();
  if (!exists) return 'ready';
  const row = await db.prepare('SELECT state FROM '+table+' WHERE id=1').first();
  if (!row) return 'ready';
  return states.includes(row.state) ? row.state : 'pending';
}

export async function zaiDiagnostic(request, env, readJson) {
  const user = await getAuthenticatedUser(request, env);
  if (!isDiagnosticOwner(user)) return reply('forbidden', user ? 403 : 401);
  if (new URL(request.url).search) return reply('invalid',400);
  if (!['GET','POST'].includes(request.method)) return reply('invalid',405);
  const externalAllowed = inferenceMode(env) === 'free' && env.ZAI_DIAGNOSTIC_FREE_CONFIRMED === 'true' &&
    typeof env.ZAI_API_KEY === 'string' && env.ZAI_API_KEY.trim();
  if (!externalAllowed) return reply('off');
  if (request.method === 'POST') {
    let input;
    try { input = await readJson(request,96); } catch { return reply('invalid',400); }
    if (!input || input.confirm !== 'single-synthetic-test' || Object.keys(input).length !== 1) return reply('invalid',400);
  }
  try {
    if (request.method === 'GET') return reply(await storedState(env.DB));
    const [_, claim] = await env.DB.batch([
      env.DB.prepare('CREATE TABLE IF NOT EXISTS '+table+' (id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL)'),
      env.DB.prepare("INSERT INTO "+table+" (id,state) VALUES (1,'pending') ON CONFLICT(id) DO NOTHING")
    ]);
    if (claim?.success !== true || ![0,1].includes(claim.meta?.changes)) return reply('storage_unavailable',503);
    if (!claim.meta.changes) return reply(await storedState(env.DB));
    const result = await singleRequest(env.ZAI_API_KEY.trim());
    const saved = await env.DB.prepare('UPDATE '+table+" SET state=? WHERE id=1 AND state='pending'").bind(result).run();
    if (saved?.success !== true || saved.meta?.changes !== 1) return reply('storage_unavailable',503);
    return reply(result);
  } catch { return reply('storage_unavailable',503); }
}
