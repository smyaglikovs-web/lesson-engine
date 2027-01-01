import { ensureTables } from '../db/schema.js';

import { normalizeBlockType } from '../lessonInput.js';
export { normalizeBlockType } from '../lessonInput.js';

// Deterministic fallback ID for legacy blocks that don't have a saved ID yet,
// matching RoomView's `s${pageIdx}-b${idx}` convention.
export function sanitizeBlocks(blocksArray, pageIdx = 0, assignRandomIds = false) {
  if (!Array.isArray(blocksArray)) return [];
  return blocksArray.map((b, idx) => {
    const fallbackId = assignRandomIds
      ? `b_${crypto.randomUUID().slice(0, 8)}`
      : `s${pageIdx}-b${idx}`;

    if (!b || typeof b !== 'object') {
      return { id: fallbackId, type: 'text', text: '' };
    }
    return {
      ...b,
      id: b.id || fallbackId,
      type: normalizeBlockType(b.type)
    };
  });
}

export function normalizeLessonPages(parsed, fallbackTopic = 'General', assignRandomIds = false) {
  const rawPages = parsed?.pages;
  if (Array.isArray(rawPages) && rawPages.length > 0) {
    if (rawPages[0] && rawPages[0].type && !Array.isArray(rawPages[0].blocks)) {
      return [{
        id: 'p1',
        title: parsed.topic || fallbackTopic || 'Part 1',
        blocks: sanitizeBlocks(rawPages, 0, assignRandomIds)
      }];
    }
    return rawPages.map((p, idx) => ({
      id: p.id || `p${idx + 1}`,
      title: p.title || `Part ${idx + 1}`,
      blocks: sanitizeBlocks(p.blocks || p.items || [], idx, assignRandomIds)
    }));
  }

  if (Array.isArray(parsed?.blocks) && parsed.blocks.length > 0) {
    return [{
      id: 'p1',
      title: parsed.topic || fallbackTopic || 'Part 1',
      blocks: sanitizeBlocks(parsed.blocks, 0, assignRandomIds)
    }];
  }

  return [{ id: 'p1', title: fallbackTopic || 'Part 1', blocks: [] }];
}

export async function getLessons(env, filters = {}) {
  await ensureTables(env);
  const { level = '', folder = '', search = '', ownerId = null, includeLegacyNull = false } = filters;

  let query = 'SELECT id, title, level, topic, description, folder_name, teacher_id, created_at FROM lessons WHERE 1=1';
  const params = [];

  // Filter owner in D1 before reading rows: the result was previously
  // fetched across all teachers then filtered by a second full ID query.
  if(ownerId!==null){query+=includeLegacyNull?' AND (teacher_id = ? OR teacher_id IS NULL)':' AND teacher_id = ?';params.push(ownerId);}
  if (level) {
    query += ' AND level = ?';
    params.push(level);
  }
  if (folder) {
    query += ' AND folder_name = ?';
    params.push(folder);
  }
  if (search) {
    query += ' AND (title LIKE ? OR topic LIKE ? OR description LIKE ?)';
    const wildcard = `%${search}%`;
    params.push(wildcard, wildcard, wildcard);
  }

  query += ' ORDER BY created_at DESC';

  const stmt = env.DB.prepare(query);
  const { results } = params.length > 0 ? await stmt.bind(...params).all() : await stmt.all();

  return (results || []).map(r => ({
    ...r,
    folder_name: r.folder_name || ''
  }));
}

export async function getFolders(env) {
  await ensureTables(env);
  try {
    const { results } = await env.DB.prepare('SELECT id, name, created_at FROM folders ORDER BY name ASC').all();
    return results || [];
  } catch {
    return [];
  }
}

export async function createFolder(env, name) {
  await ensureTables(env);
  const cleanName = (name || '').trim();
  if (!cleanName) return { error: 'Folder name is required' };

  const id = `fld_${crypto.randomUUID().slice(0, 8)}`;
  try {
    await env.DB.prepare('INSERT INTO folders (id, name) VALUES (?, ?)').bind(id, cleanName).run();
    return { success: true, id, name: cleanName };
  } catch(error) {
    return {error:/unique constraint|unique violation/i.test(String(error?.message||''))?'Папка с таким названием уже существует':'Не удалось создать папку. Повторите позже.'};
  }
}

export async function deleteFolder(env, folderId) {
  await ensureTables(env);
  try {
    const folder = await env.DB.prepare('SELECT name FROM folders WHERE id = ?').bind(folderId).first();
    const stmts = [env.DB.prepare('DELETE FROM folders WHERE id = ?').bind(folderId)];
    if (folder?.name) {
      stmts.unshift(
        env.DB.prepare("UPDATE lessons SET folder_name = '', data=CASE WHEN json_valid(data) THEN json_set(data,'$.folder_name','') ELSE data END WHERE folder_name = ?").bind(folder.name)
      );
    }
    await env.DB.batch(stmts);
    return { success: true };
  } catch (e) {
    return {error:'Не удалось удалить папку. Изменения не подтверждены.'};
  }
}

const LESSON_DATA_TARGET=1800000;
const D1_ROW_MAX_BYTES=2000000;
const byteLength=value=>new TextEncoder().encode(value).length;
export async function saveLesson(env, lesson,{restrictOwner=false}={}) {
  await ensureTables(env);
  if(!lesson||typeof lesson!=='object'||Array.isArray(lesson))return {error:'Некорректный формат урока. Черновик не удалён.'};
  if(['id','title','level','topic','description','folder_name','teacher_id'].some(k=>lesson[k]!=null&&typeof lesson[k]!=='string'))return {error:'Проверьте текстовые поля урока. Черновик не удалён.'};
  const id = lesson.id || `lesson-${crypto.randomUUID().slice(0, 12)}`;
  const teacherId = lesson.teacher_id || 'master_owner';

  // Ensure every saved block gets a persistent UUID before writing to D1
  const normalizedLesson = {
    ...lesson,
    id,
    teacher_id: teacherId,
    title: lesson.title || 'Untitled Lesson',
    level: lesson.level || 'B1',
    topic: lesson.topic || 'General',
    folder_name: lesson.folder_name || '',
    description: lesson.description || '',
    pages: normalizeLessonPages(lesson, lesson.topic || 'General', true)
  };

  // A legacy top-level blocks-only import is already completely represented
  // in normalized pages. Don't store the same long reading/images twice.
  // If both were supplied, keep both for old/custom data compatibility.
  if(Array.isArray(lesson.blocks)&&(!Array.isArray(lesson.pages)||!lesson.pages.length))delete normalizedLesson.blocks;
  const jsonString = JSON.stringify(normalizedLesson);
  const size=byteLength(jsonString),metadataBytes=[id,teacherId,normalizedLesson.folder_name,normalizedLesson.title,normalizedLesson.level,normalizedLesson.topic,normalizedLesson.description].reduce((n,v)=>n+byteLength(v),0);
  // D1's row ceiling is 2,000,000 bytes, not JS character count. Align
  // with editor preflight, while allowing pre-existing large legacy records
  // to be saved without growing. Do not normalize/validate old blocks anew.
  const existing=size>LESSON_DATA_TARGET&&lesson.id?await env.DB.prepare('SELECT length(CAST(data AS BLOB)) AS bytes FROM lessons WHERE id=?').bind(id).first():null;
  const legacyNonGrowing=!!existing&&size<=Number(existing.bytes);
  // Size+metadata above the real ceiling cannot fit at all. The extra margin
  // protects NEW writes only; do not reject an unchanged saved near-limit
  // record just because it falls inside our conservative safety headroom.
  if(size+metadataBytes>D1_ROW_MAX_BYTES||!legacyNonGrowing&&size+metadataBytes+1024>D1_ROW_MAX_BYTES)return {error:'Урок слишком большой для базы данных. Уменьшите изображения или разделите материал. Черновик не удалён.'};
  if(size>LESSON_DATA_TARGET&&!legacyNonGrowing)return {error:'Урок превышает безопасный размер 1,8 МБ. Уменьшите изображения или разделите материал. Черновик не удалён.'};

  const result=await env.DB.prepare(`
    INSERT INTO lessons (id, author_id, teacher_id, folder_name, title, level, topic, description, data)
    VALUES (?, 'teacher', ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      teacher_id = excluded.teacher_id,
      folder_name = excluded.folder_name,
      title = excluded.title,
      level = excluded.level,
      topic = excluded.topic,
      description = excluded.description,
      data = excluded.data
      WHERE ? = 0 OR lessons.teacher_id = excluded.teacher_id OR lessons.teacher_id IS NULL OR lessons.teacher_id = ''
  `).bind(
    id,
    teacherId,
    normalizedLesson.folder_name,
    normalizedLesson.title,
    normalizedLesson.level,
    normalizedLesson.topic,
    normalizedLesson.description,
    jsonString,Number(restrictOwner)
  ).run();
  if(restrictOwner&&(result.meta?.changes??result.changes)===0)return {error:'Нельзя перезаписывать чужой урок',code:'owner_mismatch'};
  return { success: true, id };
}

export async function getSingleLesson(env, lessonId) {
  await ensureTables(env);
  const row = await env.DB.prepare(
    'SELECT data, title, level, topic, description, folder_name, teacher_id FROM lessons WHERE id = ?'
  ).bind(lessonId).first();

  if (!row) return null;

  let parsed = null;
  if (row.data) {
    try {
      parsed = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
    } catch {}
  }

  if (!parsed || typeof parsed !== 'object') {
    parsed = {
      id: lessonId,
      title: row.title || 'Untitled Lesson',
      level: row.level || 'B1',
      topic: row.topic || 'General',
      folder_name: row.folder_name || '',
      description: row.description || '',
      pages: [{ id: 'p1', title: 'Part 1', blocks: [] }]
    };
  }

  const pages = normalizeLessonPages(parsed, row.topic || 'Part 1', false);

  return {
    id: lessonId,
    teacher_id: row.teacher_id || parsed.teacher_id || 'master_owner',
    title: parsed.title || row.title || 'Untitled Lesson',
    level: parsed.level || row.level || 'B1',
    topic: parsed.topic || row.topic || 'General',
    // The indexed folder column is authoritative after moving/deleting a
    // folder. An empty value is intentional; don't revive stale JSON metadata.
    folder_name: row.folder_name ?? parsed.folder_name ?? '',
    description: parsed.description || row.description || '',
    pages
  };
}

export async function deleteLesson(env, lessonId) {
  await ensureTables(env);
  const conflict={error:'Урок назначен ученику. Удаление недоступно: сохранены задания и история работ.',code:'assignment_retention'};
  const assigned=()=>env.DB.prepare('SELECT id FROM student_assignments WHERE lesson_id=? LIMIT 1').bind(lessonId).first();
  if(await assigned())return conflict;
  try{
    // D1 batch is transactional. The database trigger aborts the whole
    // deletion if an assignment was created after the precheck.
    await env.DB.batch([
      env.DB.prepare('DELETE FROM homework_submissions WHERE lesson_id = ?').bind(lessonId),
      env.DB.prepare('DELETE FROM room_participants WHERE room_id IN (SELECT room_id FROM room_states WHERE lesson_id = ?) OR room_id = ?').bind(lessonId, lessonId),
      env.DB.prepare('DELETE FROM room_shared_answers WHERE room_id IN (SELECT room_id FROM room_states WHERE lesson_id = ?) OR room_id = ?').bind(lessonId, lessonId),
      env.DB.prepare('DELETE FROM room_states WHERE room_id = ? OR lesson_id = ?').bind(lessonId, lessonId),
      env.DB.prepare('DELETE FROM lessons WHERE id = ?').bind(lessonId)
    ]);
  }catch(error){
    if(await assigned())return conflict;
    throw error;
  }
  return { success: true };
}
