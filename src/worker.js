import { booksApi } from './api/books.js';
import { generateAudioWithAI } from './api/audio.js';
import { uploadLocalWav } from './api/localAudioUpload.js';
import { freeAiStatus } from './api/freeInference.js';
import { generateProgressiveLessonStage } from './api/progressiveLesson.js';
import { generateCompactScaffold } from './api/compactScaffold.js';
import { buildPdfStarter } from './api/pdfStarter.js';
import { ensureTables } from './db/schema.js';
import {
  getLessons,
  saveLesson,
  getSingleLesson,
  deleteLesson,
  getFolders,
  createFolder,
  deleteFolder
} from './api/lessons.js';
import {
  authenticateTeacher,
  checkRateLimit,
  getJwtSecret,
  getAuthenticatedUser,
  signJWT,
  hashPasswordPBKDF2,
  verifyPasswordWithUpgrade
} from './api/auth.js';
import {
  generateFullLessonWithAI,
  transformBlockWithAI,
  fetchYouTubeTranscriptNative,
  evaluateOpenInputWithAI,
  generatePodcastScript,
  scanDocumentAndBuildLesson,
  runAiPipeline
} from './api/ai.js';
import { submitHomework, getHomeworkSubmissions, getStudentsDirectory } from './api/homework.js';
import {
  createRoomSession,
  getRoomState,
  updateTeacherBroadcast,
  recordStudentPresence,
  saveStudentAnswer,
  resetRoomState
} from './api/rooms.js';

const JSON_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Audio-Share-Consent',
  'Content-Type': 'application/json; charset=utf-8'
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: JSON_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    const clientIp = request.headers.get('cf-connecting-ip') || '127.0.0.1';

    if (!path.startsWith('/api/')) {
      if (env.ASSETS) {
        const assetResponse = await env.ASSETS.fetch(request);
        if (assetResponse.status === 404) {
          return env.ASSETS.fetch(new Request(new URL('/', request.url), request));
        }
        return assetResponse;
      }
      return new Response('Not Found', { status: 404 });
    }

    try {
      await ensureTables(env);

      // ---------------------------------------------------------------------
      // PUBLIC AUDIO STREAMING ENDPOINT (Supports Safari/iOS Range requests)
      // ---------------------------------------------------------------------
      if (path.startsWith('/api/audio/') && method === 'GET') {
        const audioId = path.split('/')[3];
        if (!audioId) return new Response('Not found', { status: 404 });

        const { results } = await env.DB.prepare(
          'SELECT mime_type, data_b64 FROM audio_clips WHERE id = ? ORDER BY chunk_idx ASC'
        ).bind(audioId).all();

        if (!results || results.length === 0) {
          return new Response('Audio not found', { status: 404 });
        }

        const mimeType = results[0].mime_type || 'audio/wav';
        const combinedB64 = results.map(r => r.data_b64).join('');
        const bin = atob(combinedB64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);

        const totalLen = bytes.byteLength;
        const rangeHeader = request.headers.get('Range');
        if (rangeHeader && rangeHeader.startsWith('bytes=')) {
          const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
          const start = match?.[1] ? Number(match[1]) : Math.max(0, totalLen - Number(match?.[2]));
          const end = match?.[1] && match[2] ? Math.min(totalLen - 1, Number(match[2])) : totalLen - 1;
          if (!match || start > end || !Number.isFinite(start)) {
            return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + totalLen } });
          }
          const slice = bytes.subarray(start, end + 1);
          return new Response(slice, {
            status: 206,
            headers: {
              'Content-Type': mimeType,
              'Content-Range': `bytes ${start}-${end}/${totalLen}`,
              'Content-Length': String(slice.byteLength),
              'Accept-Ranges': 'bytes',
              'Cache-Control': 'public, max-age=31536000, immutable'
            }
          });
        }

        return new Response(bytes, {
          status: 200,
          headers: {
            'Content-Type': mimeType,
            'Content-Length': String(totalLen),
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'public, max-age=31536000, immutable'
          }
        });
      }

      const jwtSecret = getJwtSecret(env);

      // ---------------------------------------------------------------------
      // AUTHENTICATION ROUTES
      // ---------------------------------------------------------------------
      if (path === '/api/auth/register' && method === 'POST') {
        const rateCheck = checkRateLimit(`auth_${clientIp}`, 15, 60000);
        if (!rateCheck.allowed) {
          return jsonResponse({ error: `Слишком много попыток. Подождите ${rateCheck.resetInSeconds} сек.` }, 429);
        }

        const { email, password, name, role = 'student' } = await request.json();
        if (!email || !password || !name) {
          return jsonResponse({ error: 'Пожалуйста, заполните все поля' }, 400);
        }
        if (password.length < 6) {
          return jsonResponse({ error: 'Пароль должен содержать минимум 6 символов' }, 400);
        }

        const cleanEmail = email.trim().toLowerCase();
        const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(cleanEmail).first();
        if (existing) {
          return jsonResponse({ error: 'Пользователь с таким email уже зарегистрирован' }, 400);
        }

        const userId = `usr_${crypto.randomUUID()}`;
        const passHash = await hashPasswordPBKDF2(password);
        const userRole = role === 'teacher' ? 'teacher' : 'student';

        await env.DB.prepare(
          'INSERT INTO users (id, role, email, password_hash, name) VALUES (?, ?, ?, ?, ?)'
        ).bind(userId, userRole, cleanEmail, passHash, name.trim()).run();

        const userPayload = { id: userId, email: cleanEmail, name: name.trim(), role: userRole, isMaster: false };
        const token = await signJWT(userPayload, jwtSecret);

        return jsonResponse({ success: true, token, user: userPayload });
      }

      if (path === '/api/auth/login' && method === 'POST') {
        const rateCheck = checkRateLimit(`auth_${clientIp}`, 15, 60000);
        if (!rateCheck.allowed) {
          return jsonResponse({ error: `Слишком много попыток. Подождите ${rateCheck.resetInSeconds} сек.` }, 429);
        }

        const { email, password } = await request.json();
        if (!email || !password) {
          return jsonResponse({ error: 'Введите email и пароль' }, 400);
        }

        const cleanEmail = email.trim().toLowerCase();
        const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(cleanEmail).first();
        if (!user) {
          return jsonResponse({ error: 'Неверный email или пароль' }, 401);
        }

        const { valid, upgradedHash } = await verifyPasswordWithUpgrade(password, user.password_hash);
        if (!valid) {
          return jsonResponse({ error: 'Неверный email или пароль' }, 401);
        }

        if (upgradedHash) {
          await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
            .bind(upgradedHash, user.id)
            .run()
            .catch(() => {});
        }

        const isMaster = user.role === 'admin';
        const userPayload = {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          isMaster
        };
        const token = await signJWT(userPayload, jwtSecret);

        return jsonResponse({ success: true, token, user: userPayload });
      }

      if (path === '/api/teacher/login' && method === 'POST') {
        const rateCheck = checkRateLimit(`auth_${clientIp}`, 10, 60000);
        if (!rateCheck.allowed) {
          return jsonResponse({ error: `Слишком много попыток. Подождите ${rateCheck.resetInSeconds} сек.` }, 429);
        }

        const body = await request.json();
        const res = await authenticateTeacher(env, body.password);
        if (res.success) {
          return jsonResponse({ success: true, token: res.token, user: res.user });
        }
        return jsonResponse({ error: res.error || 'Неверный пароль' }, 401);
      }

      const userContext = await getAuthenticatedUser(request, env);
      const isMasterUser = Boolean(userContext?.isMaster || userContext?.role === 'admin');
      const isTeacherAuthorized = Boolean(userContext?.role === 'teacher' || isMasterUser);

      if (path === '/api/books' || path.startsWith('/api/books/')) {
        const owner = isMasterUser ? 'master_owner' : isTeacherAuthorized && userContext.id;
        return await booksApi(env.DB, request, path, owner, isMasterUser, jsonResponse);
      }

      if (path === '/api/auth/me' && method === 'GET') {
        if (!userContext) return jsonResponse({ error: 'Unauthorized' }, 401);
        return jsonResponse({ success: true, user: userContext });
      }

      // ---------------------------------------------------------------------
      // PERSONAL DICTIONARY
      // ---------------------------------------------------------------------
      if (path === '/api/dictionary' && method === 'GET') {
        const requestedId = url.searchParams.get('studentId') || '';
        const targetStudentId = userContext?.id || requestedId;
        if (!targetStudentId) return jsonResponse([]);

        const { results } = await env.DB.prepare(
          'SELECT * FROM dictionary WHERE student_id = ? ORDER BY created_at DESC LIMIT 200'
        ).bind(targetStudentId).all();

        return jsonResponse(results || []);
      }

      if (path === '/api/dictionary/add' && method === 'POST') {
        const { studentId = 'guest', word, translation = '', example = '' } = await request.json();
        if (!word || !word.trim()) return jsonResponse({ error: 'Word is required' }, 400);

        const ownerId = userContext?.id || studentId || 'guest';
        const dictId = `dict_${crypto.randomUUID()}`;

        await env.DB.prepare(`
          INSERT INTO dictionary (id, student_id, word, translation, example)
          VALUES (?, ?, ?, ?, ?)
        `).bind(dictId, ownerId, word.trim(), translation.trim(), example.trim()).run();

        return jsonResponse({ success: true, id: dictId });
      }

      if (path.startsWith('/api/dictionary/') && method === 'DELETE') {
        const dictId = path.split('/')[3];
        const studentIdParam = url.searchParams.get('studentId') || '';
        const ownerId = userContext?.id || studentIdParam;

        if (!ownerId && !isMasterUser) {
          return jsonResponse({ error: 'Unauthorized' }, 401);
        }

        if (isMasterUser) {
          await env.DB.prepare('DELETE FROM dictionary WHERE id = ?').bind(dictId).run();
        } else {
          await env.DB.prepare('DELETE FROM dictionary WHERE id = ? AND student_id = ?')
            .bind(dictId, ownerId)
            .run();
        }
        return jsonResponse({ success: true });
      }

      // ---------------------------------------------------------------------
      // STUDENT HOMEWORK HISTORY
      // ---------------------------------------------------------------------
      if (path === '/api/student/history' && method === 'GET') {
        if (!userContext?.id) return jsonResponse({ error: 'Требуется вход в аккаунт' }, 401);

        const { results } = await env.DB.prepare(`
          SELECT h.*, l.title as lesson_title, l.level as lesson_level
          FROM homework_submissions h
          LEFT JOIN lessons l ON h.lesson_id = l.id
          WHERE h.student_id = ?
          ORDER BY h.created_at DESC
          LIMIT 100
        `).bind(userContext.id).all();

        return jsonResponse(results || []);
      }

      // ---------------------------------------------------------------------
      // INSTANT WORD LOOKUP
      // ---------------------------------------------------------------------
      if (path === '/api/ai/lookup-word' && method === 'POST') {
        const rateCheck = checkRateLimit(`lookup_${clientIp}`, 40, 60000);
        if (!rateCheck.allowed) {
          return jsonResponse({ error: 'Rate limit exceeded' }, 429);
        }
        const { word = '', contextSentence = '' } = await request.json();
        const cleanWord = word.trim().slice(0, 60);
        if (!cleanWord) return jsonResponse({ error: 'Word required' }, 400);

        const sysPrompt = `You are a concise bilingual English-Russian dictionary.
Given an English word/phrase and optional context sentence, return JSON ONLY:
{
  "word": "${cleanWord}",
  "translation": "natural Russian translation (1-3 words)",
  "partOfSpeech": "noun/verb/adj/phrase",
  "definition": "short English learner definition (max 12 words)",
  "example": "short natural example sentence"
}`;
        const userMsg = contextSentence
          ? `Word: "${cleanWord}"\nContext: "${contextSentence.slice(0, 250)}"`
          : `Word: "${cleanWord}"`;

        const res = await runAiPipeline(env, sysPrompt, userMsg, 220, true, data=>typeof data?.translation==='string'&&data.translation.trim());
        // Text selections may occur in student work; never automatically send them to hosted AI.
        if (res.data) return jsonResponse({ success: true, ...res.data });
        return jsonResponse({ success:false,error:'Локальный словарь ИИ недоступен. Слово можно сохранить вручную.',code:res.code }, 503);
      }

      // ---------------------------------------------------------------------
      // TEACHER-ONLY AI GENERATION ENDPOINTS
      // ---------------------------------------------------------------------
      if (path.startsWith('/api/ai/')) {
        if (!isTeacherAuthorized) {
          return jsonResponse({ error: 'Доступ запрещен: требуется вход преподавателя' }, 403);
        }

        const rateCheck = checkRateLimit(`ai_${userContext?.id || clientIp}`, 25, 60000);
        if (!rateCheck.allowed) {
          return jsonResponse({ error: `Слишком много запросов. Подождите ${rateCheck.resetInSeconds} сек.` }, 429);
        }

        if (path === '/api/ai/status' && method === 'GET') {
          return jsonResponse(freeAiStatus(env));
        }
        if (path === '/api/ai/generate-stage' && method === 'POST') {
          // Small text-only stage/continuation request; stop reading oversized
          // bodies before parsing or calling any provider.
          let payload;
          try {
            const reader=request.body?.getReader(), decoder=new TextDecoder();
            if(!reader)throw Error('Missing request');
            let size=0,raw='';
            try {
              while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
                if(size>32000){await reader.cancel();throw Error('Too large');}raw+=decoder.decode(value,{stream:true});}
              raw+=decoder.decode();payload=JSON.parse(raw);
            } finally {reader.releaseLock();}
          } catch {return jsonResponse({error:'Некорректный или слишком большой запрос этапа.',code:'invalid_input'},422);}
          const res=await generateProgressiveLessonStage(env,payload,String(userContext?.id||''));
          return res.error?jsonResponse({error:res.error,code:res.code,...(res.retryAfterSeconds?{retryAfterSeconds:res.retryAfterSeconds}:{}),...(res.diagnostic?{diagnostic:res.diagnostic}:{})},res.code==='free_quota'?429:['provider_not_configured','hosted_consent_required','provider_unavailable'].includes(res.code)?503:422):jsonResponse(res);
        }

        if (path === '/api/ai/generate' && method === 'POST') {
          const payload = await request.json();
          const res = await (payload?.mode==='scaffold'?generateCompactScaffold(env,payload):generateFullLessonWithAI(env,payload));
          return res.error ? jsonResponse({error:res.error,code:res.code,...(res.retryAfterSeconds?{retryAfterSeconds:res.retryAfterSeconds}:{}),...(res.diagnostic?{diagnostic:res.diagnostic}:{})},res.code==='free_quota'?429:res.code==='provider_not_configured'||res.code==='hosted_consent_required'||res.code==='provider_unavailable'?503:422) : jsonResponse(res);
        }

        if (path === '/api/ai/transform-block' && method === 'POST') {
          const payload = await request.json();
          const res = await transformBlockWithAI(env, payload);
          return res.error ? jsonResponse({error:res.error,code:res.code,...(res.retryAfterSeconds?{retryAfterSeconds:res.retryAfterSeconds}:{}),...(res.diagnostic?{diagnostic:res.diagnostic}:{})},res.code==='free_quota'?429:res.code==='provider_not_configured'||res.code==='hosted_consent_required'||res.code==='provider_unavailable'?503:422) : jsonResponse(res);
        }

        if (path === '/api/ai/audio-upload' && method === 'POST') {
          // New public-by-ID uploads fail closed without an independently
          // configured signing secret. Do not alter legacy login/audio routes.
          const reply=(data,status)=>new Response(JSON.stringify(data),{status,headers:{...JSON_HEADERS,'Cache-Control':'no-store'}});
          if(typeof env.JWT_SECRET!=='string'||env.JWT_SECRET.trim().length<16||typeof userContext?.id!=='string'||!userContext.id)
            return reply({error:'Безопасная загрузка записи не настроена.',code:'audio_storage_unavailable'},503);
          // Soft per-isolate abuse limit in addition to the general AI limit.
          // This is a guardrail, not a distributed/guaranteed per-account quota.
          const minute=checkRateLimit('audio_upload_min:'+userContext.id,3,60000);
          const limited=rate=>reply({error:'Слишком много загрузок аудио. Скачайте WAV или повторите позже.',code:'audio_upload_rate',retryAfterSeconds:rate.resetInSeconds},429);
          if(!minute.allowed)return limited(minute);
          // A minute-rejected retry need not consume another hourly attempt.
          const hour=checkRateLimit('audio_upload_hour:'+userContext.id,12,3600000);
          if(!hour.allowed)return limited(hour);
          const result=await uploadLocalWav(env,request);
          return reply(result.data,result.status);
        }

        if (path === '/api/ai/speak' && method === 'POST') {
          const result = await generateAudioWithAI(env, await request.json());
          return jsonResponse(result, result.error ? 422 : 200);
        }

        if (path === '/api/ai/generate-podcast' && method === 'POST') {
          const payload = await request.json();
          const res = await generatePodcastScript(env, payload);
          return res.error ? jsonResponse({error:res.error,code:res.code,...(res.retryAfterSeconds?{retryAfterSeconds:res.retryAfterSeconds}:{}),...(res.diagnostic?{diagnostic:res.diagnostic}:{})},res.code==='free_quota'?429:res.code==='provider_not_configured'||res.code==='hosted_consent_required'||res.code==='provider_unavailable'?503:422) : jsonResponse(res);
        }

        if (path === '/api/ai/scan-doc' && method === 'POST') {
          const payload = await request.json();
          const res = await (['pdf_starter','pdf_source_only'].includes(payload?.mode)?buildPdfStarter(env,payload):scanDocumentAndBuildLesson(env,payload));
          return res.error ? jsonResponse({error:res.error,code:res.code,...(res.retryAfterSeconds?{retryAfterSeconds:res.retryAfterSeconds}:{}),...(res.diagnostic?{diagnostic:res.diagnostic}:{})},res.code==='free_quota'?429:res.code==='provider_not_configured'||res.code==='hosted_consent_required'||res.code==='provider_unavailable'?503:422) : jsonResponse(res);
        }
      }

      if (path === '/api/homework/evaluate-open-input' && method === 'POST') {
        if (!isTeacherAuthorized) {
          return jsonResponse({ error: 'Доступ запрещен: требуется вход преподавателя' }, 403);
        }
        const rateCheck = checkRateLimit(`eval_${userContext?.id || clientIp}`, 20, 60000);
        if (!rateCheck.allowed) {
          return jsonResponse({ error: `Лимит исчерпан. Подождите ${rateCheck.resetInSeconds} сек.` }, 429);
        }
        const payload = await request.json();
        const evaluation = await evaluateOpenInputWithAI(env, payload);
        return jsonResponse(evaluation);
      }

      if (path === '/api/youtube/transcript' && method === 'POST') {
        if (!isTeacherAuthorized) {
          return jsonResponse({ error: 'Доступ запрещен: требуется вход преподавателя' }, 403);
        }
        const { url: ytUrl } = await request.json();
        if (!ytUrl) return jsonResponse({ error: 'No URL provided' }, 400);

        const data = await fetchYouTubeTranscriptNative(ytUrl);
        if (data && (data.transcript || data.title)) {
          return jsonResponse({ success: true, transcript: data.transcript, title: data.title });
        }
        return jsonResponse({ success: false, message: 'Subtitles not found.' });
      }

      // ---------------------------------------------------------------------
      // FOLDERS & LESSONS
      // ---------------------------------------------------------------------
      if (path === '/api/folders' && method === 'GET') {
        const list = await getFolders(env);
        return jsonResponse(list);
      }

      if (path === '/api/folders' && method === 'POST') {
        if (!isTeacherAuthorized) return jsonResponse({ error: 'Доступ запрещен: требуется вход' }, 403);
        const { name } = await request.json();
        const res = await createFolder(env, name);
        return res.error ? jsonResponse({ error: res.error }, 400) : jsonResponse(res);
      }

      if (path.startsWith('/api/folders/') && method === 'DELETE') {
        if (!isTeacherAuthorized) return jsonResponse({ error: 'Доступ запрещен: требуется вход' }, 403);
        const folderId = path.split('/')[3];
        const res = await deleteFolder(env, folderId);
        return jsonResponse(res);
      }

      if (path === '/api/lessons' && method === 'GET') {
        if (!isTeacherAuthorized) {
          return jsonResponse({ error: 'Доступ запрещен: требуется вход преподавателя' }, 403);
        }
        const level = url.searchParams.get('level') || '';
        const folder = url.searchParams.get('folder') || '';
        const search = url.searchParams.get('search') || '';
        const scope = url.searchParams.get('scope') || '';

        let list = await getLessons(env, { level, folder, search });
        const isRegularTeacher = userContext?.role === 'teacher' && !isMasterUser;

        if (isRegularTeacher && userContext?.id) {
          const { results } = await env.DB.prepare(
            'SELECT id FROM lessons WHERE teacher_id = ?'
          ).bind(userContext.id).all();
          const allowedIds = new Set((results || []).map(r => r.id));
          list = (list || []).filter(l => allowedIds.has(l.id));
        } else if (isMasterUser && scope === 'my') {
          const { results } = await env.DB.prepare(
            "SELECT id FROM lessons WHERE teacher_id = 'master_owner' OR teacher_id IS NULL"
          ).all();
          const masterIds = new Set((results || []).map(r => r.id));
          list = (list || []).filter(l => masterIds.has(l.id));
        }

        return jsonResponse(list || []);
      }

      if (path.startsWith('/api/lessons/') && method === 'GET') {
        const id = path.split('/')[3];
        const lesson = await getSingleLesson(env, id);
        return lesson ? jsonResponse(lesson) : jsonResponse({ error: 'Lesson not found' }, 404);
      }

      if (path === '/api/lessons' && method === 'POST') {
        if (!isTeacherAuthorized) return jsonResponse({ error: 'Доступ запрещен: требуется вход' }, 403);
        const lesson = await request.json();
        const ownerId = isMasterUser ? 'master_owner' : (userContext?.id || 'master_owner');

        if (lesson.id && !isMasterUser) {
          const existing = await env.DB.prepare('SELECT teacher_id FROM lessons WHERE id = ?')
            .bind(lesson.id)
            .first();
          if (existing && existing.teacher_id && existing.teacher_id !== ownerId) {
            return jsonResponse({ error: 'Нельзя перезаписывать чужой урок' }, 403);
          }
        }

        lesson.teacher_id = ownerId;
        const res = await saveLesson(env, lesson);
        return res.error ? jsonResponse({ error: res.error }, 400) : jsonResponse(res);
      }

      if (path.startsWith('/api/lessons/') && method === 'DELETE') {
        if (!isTeacherAuthorized) return jsonResponse({ error: 'Доступ запрещен: требуется вход' }, 403);
        const id = path.split('/')[3];

        if (!isMasterUser) {
          const existing = await env.DB.prepare('SELECT teacher_id FROM lessons WHERE id = ?')
            .bind(id)
            .first();
          if (existing && existing.teacher_id && existing.teacher_id !== userContext?.id) {
            return jsonResponse({ error: 'Нельзя удалять чужой урок' }, 403);
          }
        }

        const res = await deleteLesson(env, id);
        return res.error ? jsonResponse({ error: res.error }, 400) : jsonResponse(res);
      }

      // ---------------------------------------------------------------------
      // STUDENTS & HOMEWORK
      // ---------------------------------------------------------------------
      if (path === '/api/students' && method === 'GET') {
        if (!isTeacherAuthorized) return jsonResponse({ error: 'Доступ запрещен: требуется вход' }, 403);
        if (!isMasterUser && !userContext?.id) return jsonResponse({ error: 'Требуется вход' }, 403);
        const students = await getStudentsDirectory(env, isMasterUser ? null : userContext.id);
        return jsonResponse(students);
      }

      if (path.startsWith('/api/homework/') && method === 'GET') {
        if (!isTeacherAuthorized) return jsonResponse({ error: 'Доступ запрещен: требуется вход' }, 403);
        const lessonId = path.split('/')[3];

        if (!isMasterUser) {
          const lesson = await env.DB.prepare('SELECT teacher_id FROM lessons WHERE id = ?')
            .bind(lessonId)
            .first();
          if (!userContext?.id || !lesson || lesson.teacher_id !== userContext.id) {
            return jsonResponse({ error: 'Доступ запрещен к чужому уроку' }, 403);
          }
        }

        const list = await getHomeworkSubmissions(env, lessonId);
        return jsonResponse(list);
      }

      if (path === '/api/homework/submit' && method === 'POST') {
        const payload = await request.json();
        if (userContext?.id) {
          // Account identity comes from the session, not the device or a display name.
          payload.studentId = userContext.id;
          payload.studentName = userContext.name || 'Student';
        } else {
          if (request.headers.has('Authorization')) {
            return jsonResponse({ error: 'Войдите снова, чтобы сохранить работу в своём профиле.' }, 401);
          }
          // Preserve existing guest device IDs without allowing a guest to claim an account.
          payload.studentId = typeof payload.studentId === 'string' && /^stu_[a-z0-9_]{1,90}$/.test(payload.studentId)
            ? payload.studentId : '';
        }
        const res = await submitHomework(env, payload);
        return jsonResponse(res, res.error ? 422 : 200);
      }

      // ---------------------------------------------------------------------
      // LIVE CLASSROOM SESSION ENDPOINTS
      // ---------------------------------------------------------------------
      if (path === '/api/rooms/create' && method === 'POST') {
        if (!isTeacherAuthorized) return jsonResponse({ error: 'Доступ запрещен: требуется вход преподавателя' }, 403);
        const { lessonId } = await request.json();
        if (!lessonId) return jsonResponse({ error: 'Lesson ID is required' }, 400);
        const res = await createRoomSession(env, lessonId);
        return jsonResponse(res);
      }

      if (path.match(/\/api\/rooms\/[^/]+\/state$/) && method === 'GET') {
        const roomId = path.split('/')[3];
        const state = await getRoomState(env, roomId);

        if (env.DB && state) {
          try {
            const { results } = await env.DB.prepare(
              'SELECT block_id, answer_json FROM room_shared_answers WHERE room_id = ?'
            ).bind(roomId).all();

            const shared = {};
            (results || []).forEach(r => {
              try {
                shared[r.block_id] = JSON.parse(r.answer_json);
              } catch {}
            });
            state.sharedAnswers = shared;
          } catch (e) {
            console.error('Shared state error:', e);
          }
        }

        return jsonResponse(state);
      }

      if (path.match(/\/api\/rooms\/[^/]+\/broadcast$/) && method === 'POST') {
        if (!isTeacherAuthorized) return jsonResponse({ error: 'Доступ запрещен: требуется вход преподавателя' }, 403);
        const roomId = path.split('/')[3];
        const payload = await request.json();
        const res = await updateTeacherBroadcast(env, roomId, payload);
        return jsonResponse(res);
      }

      if (path.match(/\/api\/rooms\/[^/]+\/reset$/) && method === 'POST') {
        if (!isTeacherAuthorized) return jsonResponse({ error: 'Доступ запрещен: требуется вход преподавателя' }, 403);
        const roomId = path.split('/')[3];
        const res = await resetRoomState(env, roomId);
        return jsonResponse(res);
      }

      if (path.match(/\/api\/rooms\/[^/]+\/heartbeat$/) && method === 'POST') {
        const roomId = path.split('/')[3];
        const { studentId, studentName } = await request.json();
        const res = await recordStudentPresence(env, roomId, studentId, studentName);
        return jsonResponse(res);
      }

      if (path.match(/\/api\/rooms\/[^/]+\/answer$/) && method === 'POST') {
        const roomId = path.split('/')[3];
        const { studentId, blockId, answer } = await request.json();

        const res = await saveStudentAnswer(env, roomId, studentId || 'teacher', blockId, answer);
        return jsonResponse(res, res.error ? 400 : 200);
      }

      return jsonResponse({ error: 'Endpoint not found: ' + path }, 404);
    } catch (err) {
      console.error('Worker Router Error:', err);
      return jsonResponse({ error: err.message || 'Internal Server Error' }, 500);
    }
  }
};
