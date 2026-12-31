// Explicit teacher upload of a browser-generated/public lesson recording.
// Do not use this route for confidential recordings: it intentionally reuses
// the existing unguessable-by-ID public audio playback capability.
export const LOCAL_WAV_SAMPLE_RATE = 24000;
export const LOCAL_WAV_MAX_SECONDS = 24;
export const LOCAL_WAV_MAX_BYTES = 44 + LOCAL_WAV_SAMPLE_RATE * 2 * LOCAL_WAV_MAX_SECONDS;
export const LOCAL_WAV_SHARE_CONSENT = 'public-by-id-v1';
const WAV_HEADER_BYTES = 44;
const AUDIO_CHUNK_BYTES = 3 * 16384; // identical to existing MP3 storage
const error = (status, code, message) => ({ status, data: { error: message, code } });
const tooLarge = () => error(413, 'audio_too_large', 'Запись слишком длинная. Загрузите не более 24 секунд WAV (до 1,2 МБ).');
const badWav = () => error(422, 'invalid_wav', 'Нужен корректный WAV PCM 16 бит, 24 кГц, моно, без дополнительных секций.');

function ascii(bytes, offset, expected) {
  return Array.from(expected).every((char, index) => bytes[offset + index] === char.charCodeAt(0));
}

/** Only the exact canonical 44-byte PCM16 mono header generated in the browser.
 * Reject extensions, trailing bytes, invalid sizes and metadata without parsing
 * arbitrary media formats or calling any inference/transcoding service. */
export function validateLocalWav(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength <= WAV_HEADER_BYTES || bytes.byteLength > LOCAL_WAV_MAX_BYTES) return null;
  if (!ascii(bytes, 0, 'RIFF') || !ascii(bytes, 8, 'WAVE') ||
      !ascii(bytes, 12, 'fmt ') || !ascii(bytes, 36, 'data')) return null;
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samplesBytes = header.getUint32(40, true);
  if (header.getUint32(4, true) !== bytes.byteLength - 8 ||
      header.getUint32(16, true) !== 16 || header.getUint16(20, true) !== 1 ||
      header.getUint16(22, true) !== 1 || header.getUint32(24, true) !== LOCAL_WAV_SAMPLE_RATE ||
      header.getUint32(28, true) !== LOCAL_WAV_SAMPLE_RATE * 2 ||
      header.getUint16(32, true) !== 2 || header.getUint16(34, true) !== 16 ||
      samplesBytes !== bytes.byteLength - WAV_HEADER_BYTES || samplesBytes % 2 !== 0) return null;
  const durationSeconds = samplesBytes / (2 * LOCAL_WAV_SAMPLE_RATE);
  if (durationSeconds <= 0 || durationSeconds > LOCAL_WAV_MAX_SECONDS) return null;
  return { durationSeconds, bytes: bytes.byteLength };
}

async function readCappedWav(request) {
  const stated = request.headers.get('content-length');
  let length = null;
  if (stated !== null) {
    if (!/^\d+$/.test(stated) || !Number.isSafeInteger(Number(stated))) return { failure: badWav() };
    length = Number(stated);
    if (length > LOCAL_WAV_MAX_BYTES) return { failure: tooLarge() };
    if (length <= WAV_HEADER_BYTES) return { failure: badWav() };
  }
  const reader = request.body?.getReader();
  if (!reader) return { failure: badWav() };
  const bytes = new Uint8Array(length ?? LOCAL_WAV_MAX_BYTES);
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const next = total + value.byteLength;
      if (next > LOCAL_WAV_MAX_BYTES || next > bytes.byteLength) {
        await reader.cancel().catch(() => {});
        return { failure: next > LOCAL_WAV_MAX_BYTES ? tooLarge() : badWav() };
      }
      bytes.set(value, total);
      total = next;
    }
  } catch {
    return { failure: badWav() };
  } finally { reader.releaseLock(); }
  if (length !== null && total !== length) return { failure: badWav() };
  return { bytes: bytes.subarray(0, total) };
}

const alphabet = new TextEncoder().encode('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/');
const asciiDecoder = new TextDecoder();
function encodeChunk(chunk) {
  // Native encoder if available. The typed-array fallback avoids spreading
  // 49K arguments through btoa for every chunk (expensive under Workers Free).
  if (typeof chunk.toBase64 === 'function') return chunk.toBase64();
  const out = new Uint8Array(Math.ceil(chunk.length / 3) * 4);
  let i = 0, j = 0;
  for (; i + 2 < chunk.length; i += 3) {
    const value = (chunk[i] << 16) | (chunk[i + 1] << 8) | chunk[i + 2];
    out[j++] = alphabet[value >> 18];
    out[j++] = alphabet[(value >> 12) & 63];
    out[j++] = alphabet[(value >> 6) & 63];
    out[j++] = alphabet[value & 63];
  }
  if (i < chunk.length) {
    const value = (chunk[i] << 16) | ((chunk[i + 1] || 0) << 8);
    out[j++] = alphabet[value >> 18];
    out[j++] = alphabet[(value >> 12) & 63];
    out[j++] = i + 1 < chunk.length ? alphabet[(value >> 6) & 63] : 61;
    out[j] = 61;
  }
  return asciiDecoder.decode(out);
}

/** Called only after Worker authentication and a soft rate-limit check.
 * Stores a bounded canonical WAV in the existing audio_clips table atomically.
 * The returned URL has the same PUBLIC-BY-ID semantics as existing audio.
 * It carries no learner/account ID, filename, metadata or claim of privacy. */
export async function uploadLocalWav(env, request) {
  if (request.headers.get('x-audio-share-consent') !== LOCAL_WAV_SHARE_CONSENT)
    return error(403, 'share_consent_required', 'Подтвердите общий доступ: любой, у кого есть ссылка на запись или урок, сможет прослушать её.');
  if (request.headers.get('content-type')?.trim().toLowerCase() !== 'audio/wav')
    return error(415, 'unsupported_audio_type', 'Отправьте запись в формате audio/wav.');
  if (!env.DB) return error(503, 'audio_storage_unavailable', 'Хранилище записей недоступно. Скачайте WAV на устройство.');
  const result = await readCappedWav(request);
  if (result.failure) return result.failure;
  const verified = validateLocalWav(result.bytes);
  if (!verified) return badWav();

  const id = crypto.randomUUID();
  try {
    const writes = [];
    for (let offset = 0; offset < result.bytes.byteLength; offset += AUDIO_CHUNK_BYTES) {
      const chunk = result.bytes.subarray(offset, offset + AUDIO_CHUNK_BYTES);
      writes.push(env.DB.prepare('INSERT INTO audio_clips (id,chunk_idx,mime_type,data_b64) VALUES (?,?,?,?)')
        .bind(id, writes.length, 'audio/wav', encodeChunk(chunk)));
    }
    await env.DB.batch(writes);
  } catch {
    return error(503, 'audio_storage_unavailable', 'Не удалось сохранить запись. Скачайте WAV и повторите позже.');
  }
  return { status: 201, data: { success: true, audioUrl: '/api/audio/' + id, engine: 'kokoro-local',
    durationSeconds: verified.durationSeconds, bytes: verified.bytes, visibility: 'public-by-id' } };
}
