// Configuration is read only from Worker bindings/secrets, never from request bodies.
// An invalid explicit mode fails closed, instead of silently routing to hosted models.
export function inferenceMode(env) {
  const mode = env.AI_PROVIDER_MODE;
  return mode == null || mode === '' || ['hosted','free','free-first'].includes(mode) ? 'free'
    : mode === 'private' ? 'private' : 'disabled';
}

export async function privateRequest(env, target, payload, consume, timeoutMs = 45000) {
  const chat = target === 'chat';
  const base = chat ? env.PRIVATE_TEXT_BASE_URL : env.PRIVATE_TTS_BASE_URL;
  const token = chat ? env.PRIVATE_TEXT_TOKEN : env.PRIVATE_TTS_TOKEN;
  const url = new URL(base); // Expected /v1 at an operator-owned inference gateway.
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash ||
      !(url.protocol === 'https:' || (loopback && url.protocol === 'http:')) ||
      (!loopback && !token?.trim())) throw new Error('Invalid private inference configuration');
  url.pathname = url.pathname.replace(/\/+$/, '') + (chat ? '/chat/completions' : '/audio/speech');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(45000, timeoutMs));
  try {
    // Workers before compatibility date 2026-12-22 reject redirect:'error'
    // before sending. Manual + !ok refuses every redirect without leaking
    // the authorization header or private lesson source to the target.
    const response = await fetch(url, {
      method: 'POST', redirect: 'manual', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token.trim() }) },
      body: JSON.stringify(payload)
    });
    if (!response.ok) throw new Error('Private inference unavailable');
    return await consume(response); // Deadline includes the response body.
  } finally { clearTimeout(timer); }
}
