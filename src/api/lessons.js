import { ensureTables } from '../db/schema.js';

export function normalizeBlockType(rawType = '') {
  const t = String(rawType || 'text').toLowerCase().trim();

  if (t === 'header' || t === 'title' || t === 'h1' || t === 'h2' || t === 'h3') return 'heading';
  if (t === 'paragraph' || t === 'reading' || t === 'article' || t === 'content' || t === 'story' || t === 'reading_comprehension' || t === 'reading comprehension') return 'text';
  if (t === 'quiz' || t === 'question' || t === 'true_false' || t === 'mc' || t === 'multiple-choice' || t === 'error-analysis' || t === 'error_analysis') return 'multiple_choice';
  if (t === 'vocab' || t === 'words' || t === 'flashcard' || t === 'cards' || t === 'vocabulary_building' || t === 'vocabulary building') return 'flashcards';
  if (t === 'prompt' || t === 'speaking' || t === 'discussion' || t === 'question_input' || t === 'writing') return 'open_input';
  if (t === 'rule' || t === 'grammar' || t === 'grammar-card' || t === 'grammarcard' || t === 'grammar_focus' || t === 'grammar focus') return 'grammar_card';
  if (t === 'gapfill' || t === 'gap-fill' || t === 'fill_gap' || t === 'fill-in-the-blank' || t === 'fill_in_the_blank') return 'gap_fill';
  if (t === 'gapfill_bank' || t === 'gap-fill-bank' || t === 'word_bank' || t === 'wordbank' || t === 'drag-and-drop' || t === 'drag_and_drop') return 'gap_fill_bank';
  if (t === 'reorder' || t === 'reorder_sentence' || t === 'sentence-reorder' || t === 'unscramble' || t === 'sentence-construction' || t === 'sentence_construction') return 'sentence_reorder';
  if (t === 'categories' || t === 'bucket' || t === 'sorting' || t === 'category') return 'categorization';
  if (t === 'inline' || t === 'inline_select' || t === 'dropdown_select' || t === 'select_gap' || t === 'drop_down' || t === 'inline-select') return 'inline_select';
  if (t === 'wheel' || t === 'roulette' || t === 'spinning_wheel' || t === 'speaking_wheel' || t === 'spinning-wheel') return 'spinning_wheel';
  if (t === 'notes' || t === 'teacher_notes' || t === 'teacher-notes') return 'teacher_notes';
  if (t === 'url' || t === 'link' || t === 'website' || t === 'web_link' || t === 'embed') return 'link';

  return t;
}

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
  const { level = '', folder = '', search = '' } = filters;

  let query = 'SELECT id, title, level, topic, description, folder_name, teacher_id, created_at FROM lessons WHERE 1=1';
  const params = [];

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
  } catch {
    return { error: 'Папка с таким названием уже существует' };
  }
}

export async function deleteFolder(env, folderId) {
  await ensureTables(env);
  try {
    const folder = await env.DB.prepare('SELECT name FROM folders WHERE id = ?').bind(folderId).first();
    const stmts = [env.DB.prepare('DELETE FROM folders WHERE id = ?').bind(folderId)];
    if (folder?.name) {
      stmts.unshift(
        env.DB.prepare("UPDATE lessons SET folder_name = '' WHERE folder_name = ?").bind(folder.name)
      );
    }
    await env.DB.batch(stmts);
    return { success: true };
  } catch (e) {
    return { error: e.message };
  }
}

export async function saveLesson(env, lesson) {
  await ensureTables(env);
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

  const jsonString = JSON.stringify(normalizedLesson);

  await env.DB.prepare(`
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
  `).bind(
    id,
    teacherId,
    normalizedLesson.folder_name,
    normalizedLesson.title,
    normalizedLesson.level,
    normalizedLesson.topic,
    normalizedLesson.description,
    jsonString
  ).run();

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
    folder_name: parsed.folder_name || row.folder_name || '',
    description: parsed.description || row.description || '',
    pages
  };
}

export async function deleteLesson(env, lessonId) {
  await ensureTables(env);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM homework_submissions WHERE lesson_id = ?').bind(lessonId),
    env.DB.prepare('DELETE FROM room_participants WHERE room_id IN (SELECT room_id FROM room_states WHERE lesson_id = ?) OR room_id = ?').bind(lessonId, lessonId),
    env.DB.prepare('DELETE FROM room_shared_answers WHERE room_id IN (SELECT room_id FROM room_states WHERE lesson_id = ?) OR room_id = ?').bind(lessonId, lessonId),
    env.DB.prepare('DELETE FROM room_states WHERE room_id = ? OR lesson_id = ?').bind(lessonId, lessonId),
    env.DB.prepare('DELETE FROM lessons WHERE id = ?').bind(lessonId)
  ]);

  return { success: true };
}
