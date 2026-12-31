import { inferenceMode, privateRequest } from './privateInference.js';
import { cloudflareFreeEnabled, localAiStatus } from './freeInference.js';
import { ensureTables } from '../db/schema.js';

async function readMp3(result) {
  let value = result?.audio ?? result;
  if (value instanceof Response) {
    if (!value.ok) throw new Error('Audio response failed');
    value = value.body;
  }
  if (value instanceof ReadableStream) value = await new Response(value).arrayBuffer();
  const bytes = typeof value === 'string'
    ? Uint8Array.from(atob(value.replace(/^data:audio\/[^,]+,/, '')), c => c.charCodeAt(0))
    : new Uint8Array(value);
  const id3 = bytes[0] === 73 && bytes[1] === 68 && bytes[2] === 51;
  const frame = bytes[0] === 255 && (bytes[1] & 224) === 224;
  if (bytes.length < 100 || !(id3 || frame)) throw new Error('Invalid MP3');
  return bytes;
}

async function synthesize(ai, model, text, speaker) {
  let timer;
  try {
    return await Promise.race([
      ai.run(model, { text, speaker, encoding: 'mp3' }).then(readMp3),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Audio timeout')), 18000);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function generateAudioWithAI(env, { text, speaker, allowHosted = false }) {
  if (typeof text !== 'string' || !text.trim() || text.length > 1800) {
    return { error: 'Длина одной части должна быть от 1 до 1800 символов.' };
  }
  const mode = inferenceMode(env);
  if (!env.DB) return { error: 'Для сохранения записи нужна база D1.' };
  if (mode === 'disabled') return { error: 'Неверный режим ИИ. Проверьте конфигурацию сервера.' };
  const local = localAiStatus(env).tts;
  const cloud = mode !== 'private' && allowHosted === true && cloudflareFreeEnabled(env);
  if(!local && !cloud)return {error:mode==='private'?'Частная озвучка не настроена. Сценарий можно сохранить без записи.':'Нет настроенной бесплатной озвучки. Внешняя озвучка требует разрешения и жёсткого бесплатного лимита; можно вставить готовую аудиозапись.',code:'provider_not_configured'};
  const voice = ['luna', 'orion', 'asteria'].includes(speaker) ? speaker : 'luna';
  let audio;
  let engine;
  if (local) {
    const presets = {
      luna: env.PRIVATE_TTS_VOICE_1 || 'af_heart',
      orion: env.PRIVATE_TTS_VOICE_2 || 'am_adam',
      asteria: env.PRIVATE_TTS_VOICE_3 || 'bf_emma'
    };
    try {
      audio = await privateRequest(env, 'speech', {
        model: env.PRIVATE_TTS_MODEL, input: text.trim(), voice: presets[voice], response_format: 'mp3'
      }, readMp3, 22000);
      engine = 'private-tts';
    } catch { /* No external fallback without explicit consent and hard-free gate. */ }
  }
  if(!audio && cloud) for (const [model, name] of [['aura-2-en', voice], ['aura-1', 'asteria']]) {
    try {
      audio = await synthesize(env.AI, '@cf/deepgram/' + model, text.trim(), name);
      engine = model;
      break;
    } catch (error) {
      console.warn('Audio generation failed:', model);
      if (/3036|daily free allocation/i.test(error?.message || '')) break;
    }
  }
  if (!audio) return { error: 'Бесплатная озвучка недоступна. Сценарий сохранён в редакторе. Платная озвучка не вызывалась.',code:'provider_unavailable' };
  await ensureTables(env);
  const id = crypto.randomUUID();
  const writes = [];
  // Each non-final chunk is a multiple of three bytes so Base64 can be joined.
  const size = 3 * 16384;
  for (let i = 0; i < audio.length; i += size) {
    const data = btoa(String.fromCharCode(...audio.subarray(i, i + size)));
    writes.push(env.DB.prepare('INSERT INTO audio_clips (id, chunk_idx, mime_type, data_b64) VALUES (?, ?, ?, ?)')
      .bind(id, writes.length, 'audio/mpeg', data));
  }
  await env.DB.batch(writes);
  return { success: true, audioUrl: '/api/audio/' + id, engine, provider:engine==='private-tts'?'private':'cloudflare' };
}
