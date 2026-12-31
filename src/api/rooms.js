import { ensureTables } from '../db/schema.js';

function createInitialSessionState(lessonId) {
  return {
    lessonId,
    teacherPage: 0,
    broadcastPage: 0,
    broadcastRevision: '',
    notepad: '',
    xp: {},
    reaction: { emoji: '', id: 0, timestamp: 0 },
    whiteboard: {
      isOpen: false,
      activeNoteIdx: 0,
      notes: [
        { drawing: '', text: '', mode: 'draw' },
        { drawing: '', text: '', mode: 'draw' },
        { drawing: '', text: '', mode: 'draw' }
      ],
      publishedAt: 0
    },
    resetEpoch: 0
  };
}

export async function createRoomSession(env, lessonId) {
  await ensureTables(env);

  const sessionId = `ses_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
  const nowUnix = Math.floor(Date.now() / 1000);
  const initialState = createInitialSessionState(lessonId);

  await env.DB.prepare(`
    INSERT INTO room_states (room_id, lesson_id, page_idx, state_data, updated_at)
    VALUES (?, ?, 0, ?, ?)
  `).bind(sessionId, lessonId, JSON.stringify(initialState), nowUnix).run();

  return { success: true, sessionId };
}

export async function getRoomState(env, roomId) {
  await ensureTables(env);

  const [row, participantsRes] = await Promise.all([
    env.DB.prepare('SELECT room_id, lesson_id, page_idx, state_data, updated_at FROM room_states WHERE room_id = ?')
      .bind(roomId)
      .first(),
    env.DB.prepare('SELECT student_id, student_name, last_seen, answers_json FROM room_participants WHERE room_id = ?')
      .bind(roomId)
      .all()
  ]);

  let state = null;
  if (row?.state_data) {
    try {
      state = typeof row.state_data === 'string' ? JSON.parse(row.state_data) : row.state_data;
    } catch {}
  }

  if (!state || typeof state !== 'object') {
    state = createInitialSessionState(row?.lesson_id || roomId);
  }

  const nowUnix = Math.floor(Date.now() / 1000);
  const activeParticipants = {};
  let onlineCount = 0;

  // Include any legacy participants stored in state_data first, then override with atomic rows
  Object.entries(state.participants || {}).forEach(([id, p]) => {
    const isOnline = (nowUnix - (Number(p.lastSeen) || 0)) < 15;
    if (isOnline) onlineCount++;
    activeParticipants[id] = { ...p, isOnline };
  });

  (participantsRes?.results || []).forEach(pr => {
    let parsedAnswers = {};
    try {
      parsedAnswers = JSON.parse(pr.answers_json || '{}');
    } catch {}
    const isOnline = (nowUnix - (Number(pr.last_seen) || 0)) < 15;
    if (isOnline && !activeParticipants[pr.student_id]?.isOnline) onlineCount++;
    activeParticipants[pr.student_id] = {
      id: pr.student_id,
      name: pr.student_name || 'Student',
      lastSeen: Number(pr.last_seen) || 0,
      answers: parsedAnswers,
      isOnline
    };
  });

  return {
    roomId: row?.room_id || roomId,
    lessonId: row?.lesson_id || state.lessonId || roomId,
    teacherPage: typeof state.teacherPage === 'number' ? state.teacherPage : (row?.page_idx || 0),
    broadcastPage: typeof state.broadcastPage === 'number' ? state.broadcastPage : (row?.page_idx || 0),
    broadcastRevision: typeof state.broadcastRevision === 'string' ? state.broadcastRevision : '',
    notepad: state.notepad || '',
    xp: state.xp || {},
    reaction: state.reaction || { emoji: '', id: 0, timestamp: 0 },
    whiteboard: state.whiteboard || createInitialSessionState(roomId).whiteboard,
    resetEpoch: typeof state.resetEpoch === 'number' ? state.resetEpoch : 0,
    updatedAt: Number(row?.updated_at) || nowUnix,
    participants: activeParticipants,
    onlineCount
  };
}

export async function updateTeacherBroadcast(env, roomId, payload = {}) {
  await ensureTables(env);
  const nowUnix = Math.floor(Date.now() / 1000);

  const patch = {};
  for (const key of ['teacherPage','broadcastPage','notepad','xp','reaction','whiteboard','resetEpoch']) {
    if (payload[key] !== undefined) patch[key] = payload[key];
  }
  if (patch.broadcastPage !== undefined) patch.broadcastRevision = crypto.randomUUID();

  // Existing sessions use a single JSON document. Patch only the named fields,
  // atomically in one SQL statement, so auto-publishing the board cannot race
  // with a slide change, note save or reaction and overwrite unrelated fields.
  const initial = { ...createInitialSessionState(roomId), ...patch };
  const existing = 'CASE WHEN json_valid(room_states.state_data) THEN room_states.state_data ELSE excluded.state_data END';
  const expressions = [];
  const updateArgs = [];
  const board = patch.whiteboard;
  const versionedBoard = board && typeof board.openSessionId === 'string' && board.openSessionId.length > 0
    && Number.isFinite(board.publishedAt) && board.publishedAt > 0;

  for (const [key, value] of Object.entries(patch)) {
    if (key === 'whiteboard' && versionedBoard) {
      // Ignore delayed snapshots from already superseded board sessions (or
      // earlier frames of the same session), including retries after timeout.
      const currentSession = `json_extract(${existing}, '$.whiteboard.openSessionId')`;
      const currentTime = `COALESCE(CAST(json_extract(${existing}, '$.whiteboard.publishedAt') AS REAL), 0)`;
      const currentStart = `COALESCE(CAST(json_extract(${existing}, '$.whiteboard.sessionStartedAt') AS REAL), ${currentTime})`;
      const currentBoard = `json_extract(${existing}, '$.whiteboard')`;
      expressions.push(`'$.whiteboard', json(CASE WHEN ${currentSession} IS NOT NULL AND (
        (${currentSession} = ? AND ${currentTime} >= ?)
        OR (${currentSession} <> ? AND ${currentStart} > ?)
      ) THEN ${currentBoard} ELSE ? END)`);
      updateArgs.push(board.openSessionId, board.publishedAt, board.openSessionId,
        Number.isFinite(board.sessionStartedAt) ? board.sessionStartedAt : board.publishedAt, JSON.stringify(value));
    } else {
      expressions.push(`'$.${key}', json(?)`);
      updateArgs.push(JSON.stringify(value));
    }
  }
  const patched = expressions.length ? `json_set(${existing}, ${expressions.join(', ')})` : existing;
  const row = await env.DB.prepare(`
    INSERT INTO room_states (room_id, lesson_id, page_idx, state_data, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(room_id) DO UPDATE SET
      page_idx = CASE WHEN ? THEN excluded.page_idx ELSE room_states.page_idx END,
      state_data = json_remove(${patched}, '$.participants', '$.onlineCount'),
      updated_at = excluded.updated_at
    RETURNING state_data
  `).bind(
    roomId, initial.lessonId, initial.broadcastPage, JSON.stringify(initial), nowUnix,
    patch.broadcastPage !== undefined ? 1 : 0, ...updateArgs
  ).first();

  if (board !== undefined) {
    const authoritative = JSON.parse(row.state_data).whiteboard;
    if (versionedBoard && (authoritative?.openSessionId !== board.openSessionId ||
      authoritative?.publishedAt !== board.publishedAt)) {
      return { success: false, error: 'Доска уже обновлена другой публикацией', whiteboard: authoritative };
    }
    return { success: true, whiteboard: authoritative };
  }
  return { success: true };
}

export async function recordStudentPresence(env, roomId, studentId, studentName) {
  await ensureTables(env);
  if (!studentId) return { error: 'Student ID is required' };

  const nowUnix = Math.floor(Date.now() / 1000);
  const cleanName = (studentName || 'Student').trim().slice(0, 60);

  await env.DB.prepare(`
    INSERT INTO room_participants (room_id, student_id, student_name, last_seen, answers_json)
    VALUES (?, ?, ?, ?, '{}')
    ON CONFLICT(room_id, student_id) DO UPDATE SET
      student_name = excluded.student_name,
      last_seen = excluded.last_seen
  `).bind(roomId, studentId, cleanName, nowUnix).run();

  return { success: true };
}

export async function saveStudentAnswer(env, roomId, studentId, blockId, answerVal) {
  await ensureTables(env);
  if (!studentId || !blockId) return { error: 'Missing parameters' };

  const nowUnix = Math.floor(Date.now() / 1000);
  if (typeof blockId !== 'string' || /["\\\x00-\x1f]/.test(blockId)) return { error: 'Invalid block ID' };
  const path = '$."' + blockId + '"';
  const json = JSON.stringify(answerVal ?? null);
  const shared = answerVal == null
    ? env.DB.prepare('DELETE FROM room_shared_answers WHERE room_id = ? AND block_id = ?').bind(roomId, blockId)
    : env.DB.prepare(`
        INSERT INTO room_shared_answers (room_id, block_id, answer_json, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(room_id, block_id) DO UPDATE SET
          answer_json = excluded.answer_json, updated_at = excluded.updated_at
      `).bind(roomId, blockId, json, nowUnix);
  const personal = env.DB.prepare(`
    INSERT INTO room_participants (room_id, student_id, student_name, last_seen, answers_json)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(room_id, student_id) DO UPDATE SET
      last_seen = excluded.last_seen,
      answers_json = CASE WHEN ? = 1 THEN json_remove(answers_json, ?)
                          ELSE json_set(answers_json, ?, json(?)) END
  `).bind(roomId, studentId, studentId === 'teacher' ? 'Teacher' : 'Student',
    nowUnix, JSON.stringify(answerVal == null ? {} : { [blockId]: answerVal }),
    Number(answerVal == null), path, path, json);
  await env.DB.batch([personal, shared]);
  return { success: true };
}

export async function resetRoomState(env, roomId) {
  await ensureTables(env);

  const nowUnix = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare('SELECT lesson_id FROM room_states WHERE room_id = ?').bind(roomId).first();

  const resetState = {
    ...createInitialSessionState(row?.lesson_id || roomId),
    resetEpoch: Date.now(),
    broadcastRevision: crypto.randomUUID()
  };

  await env.DB.batch([
    env.DB.prepare('DELETE FROM room_shared_answers WHERE room_id = ?').bind(roomId),
    env.DB.prepare('INSERT OR REPLACE INTO room_states (room_id, lesson_id, page_idx, state_data, updated_at) VALUES (?, ?, 0, ?, ?)')
      .bind(roomId, resetState.lessonId, JSON.stringify(resetState), nowUnix),
    env.DB.prepare("UPDATE room_participants SET answers_json = '{}' WHERE room_id = ?")
      .bind(roomId)
  ]);

  return { success: true };
}
