import { prepareLesson } from '../../../lessonInput.js';

export const PROGRESSIVE_STAGES = [
  'Разминка, лексика и чтение',
  'Понимание и словарная практика',
  'Грамматика и упражнения',
  'Речь и итоговое задание',
];
export const PROGRESSIVE_COOLDOWN_MS = 60_000;
const LIMITS = { topic: 400, context: 600, text: 2500 };
const levels = ['A1','A2','B1','B2','C1','C2'];
const object = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
export const utf8Bytes = value => new TextEncoder().encode(value).length;

export function progressiveInput(raw) {
  const topic = String(raw.topic || '').trim();
  const context = String(raw.context || '').trim();
  const text = String(raw.text || '').trim();
  const result = {topic, level: raw.level, context, text, format: raw.format, durationMinutes: Number(raw.durationMinutes)};
  if (!topic) throw Error('Введите тему урока.');
  if (topic.length > 200 || utf8Bytes(topic) > LIMITS.topic) throw Error('Для поэтапного режима тема: до 200 символов / 400 байт.');
  if (utf8Bytes(context) > LIMITS.context) throw Error('Контекст для поэтапного режима: до 600 байт UTF-8. Сократите его или выберите обычный режим.');
  if (utf8Bytes(text) > LIMITS.text) throw Error('Дополнительный материал: до 2 500 байт UTF-8. Сократите его или выберите обычный режим.');
  if (!levels.includes(result.level) || !['live','homework'].includes(result.format)) throw Error('Проверьте уровень и формат урока.');
  if (!Number.isInteger(result.durationMinutes) || result.durationMinutes < 15 || result.durationMinutes > 120) throw Error('Длительность: целое число от 15 до 120 минут.');
  return result;
}
const signedStage = (value, stage) => object(value) && value.version === 1 && value.stage === stage &&
  object(value.content) && typeof value.proof === 'string' && value.proof.length > 0;
const validTime = n => Number.isSafeInteger(n) && n >= 0;
const safeRetryMs = seconds => Number.isFinite(Number(seconds)) && Number(seconds) >= 0
  ? Math.min(Number.MAX_SAFE_INTEGER / 4, Math.ceil(Number(seconds) * 1000)) : 0;
export function validateFinalLesson(text) {
  if (typeof text !== 'string') throw Error('Не получен итоговый черновик.');
  const raw = JSON.parse(text);
  if (!object(raw) || !Array.isArray(raw.pages) || raw.pages.length !== 4 ||
      !raw.pages.every(p => object(p) && Array.isArray(p.blocks) && p.blocks.length > 0))
    throw Error('Итоговый черновик должен содержать четыре непустые части.');
  // Validate using the native import pipeline without changing the saved JSON.
  const lesson = prepareLesson(raw);
  if (lesson.pages.length !== 4) throw Error('Не удалось проверить четыре части урока.');
  return lesson;
}

export function newProgressiveCheckpoint(raw, notBefore = 0, id = crypto.randomUUID()) {
  return {version:1, id, input:progressiveInput(raw), completed:[], notBefore, error:'', finalJsonText:null};
}
export function restoreProgressiveCheckpoint(raw) {
  const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!object(value) || value.version !== 1 || typeof value.id !== 'string' || !value.id ||
      !object(value.input) || !Array.isArray(value.completed) || value.completed.length > 4 ||
      !value.completed.every((stage, i) => signedStage(stage,i+1)) || !validTime(value.notBefore))
    throw Error('Не удалось прочитать поэтапный черновик.');
  const input = progressiveInput(value.input);
  if (Object.keys(input).some(key => input[key] !== value.input[key])) throw Error('Исходные параметры черновика изменены.');
  if (value.completed.length === 4) validateFinalLesson(value.finalJsonText);
  else if (value.finalJsonText != null) throw Error('Итоговый черновик ещё не готов.');
  return {version:1,id:value.id,input,completed:value.completed,notBefore:value.notBefore,
    error:typeof value.error==='string'?value.error.slice(0,600):'',finalJsonText:value.finalJsonText || null};
}
export function progressiveRequest(checkpoint) {
  if (checkpoint.completed.length >= 4) throw Error('Все этапы уже готовы.');
  return {...checkpoint.input,stage:checkpoint.completed.length+1,completed:checkpoint.completed,allowHosted:true};
}
export function reserveProgressiveRequest(checkpoint, now=Date.now()) {
  return {...checkpoint,notBefore:Math.max(checkpoint.notBefore,now+PROGRESSIVE_COOLDOWN_MS),error:''};
}
export function acceptProgressiveStage(checkpoint, data, now=Date.now()) {
  const stage = checkpoint.completed.length+1;
  if (stage>4 || !data?.success || data.stage!==stage || data.provider!=='groq' ||
      data.requiresTeacherReview!==true || !signedStage(data.stageData,stage) ||
      (stage<4 && data.nextStage!==stage+1))
    throw Error('Ответ этапа не прошёл проверку. Предыдущие части сохранены.');
  if (stage===4) validateFinalLesson(data.jsonText);
  return {...checkpoint, completed:[...checkpoint.completed,data.stageData],
    notBefore:stage===4?checkpoint.notBefore:Math.max(checkpoint.notBefore,now+PROGRESSIVE_COOLDOWN_MS,now+safeRetryMs(data.cooldownSeconds)),
    error:'',finalJsonText:stage===4?data.jsonText:null};
}
export function failProgressiveStage(checkpoint,error,now=Date.now()) {
  const quota=error?.status===429 || error?.data?.code==='free_quota';
  const message=String(error?.message||'Не удалось выполнить этап.').slice(0,450);
  return {...checkpoint,notBefore:Math.max(checkpoint.notBefore,now+PROGRESSIVE_COOLDOWN_MS,now+safeRetryMs(error?.data?.retryAfterSeconds)),
    error:(quota?'Лимит бесплатного Groq. ':'')+message};
}
export const remainingCooldown = (checkpoint,globalUntil=0,now=Date.now()) => Math.max(0,Math.ceil((Math.max(checkpoint?.notBefore||0,globalUntil)-now)/1000));
export function formatCooldown(seconds) {
  if (seconds >= 3600) return `${Math.floor(seconds/3600)} ч ${Math.ceil(seconds%3600/60)} мин`;
  return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
}
