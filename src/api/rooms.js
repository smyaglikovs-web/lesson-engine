import { ensureTables } from '../db/schema.js';

let roomTableReady = false;

async function ensureRoomParticipantsTable(env) {
  if (!env?.DB || roomTableReady) return;
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS room_participants (
      room_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      student_name TEXT DEFAULT 'Student',
      last_seen INTEGER DEFAULT 0,
      answers_json TEXT DEFAULT '{}',
      PRIMARY KEY (room_id, student_id)
    );
  `).run();
  roomTableReady = true;
}

function createInitialSessionState(lessonId) {
  return {
    lessonId,
    teacherPage: 0,
    broadcastPage: 0,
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
  await ensureRoomParticipantsTable(env);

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
  await ensureRoomParticipantsTable(env);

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

  const row = await env.DB.prepare('SELECT lesson_id, page_idx, state_data FROM room_states WHERE room_id = ?')
    .bind(roomId)
    .first();

  let current = createInitialSessionState(row?.lesson_id || roomId);
  if (row?.state_data) {
    try {
      const parsed = JSON.parse(row.state_data);
      if (parsed && typeof parsed === 'object') current = { ...current, ...parsed };
    } catch {}
  }

  // Never persist transient participants/isOnline inside room_states
  const { participants: _ignored, onlineCount: _ignoredCount, ...cleanBase } = current;

  const updatedState = {
    ...cleanBase,
    teacherPage: payload.teacherPage !== undefined ? payload.teacherPage : current.teacherPage,
    broadcastPage: payload.broadcastPage !== undefined ? payload.broadcastPage : current.broadcastPage,
    notepad: payload.notepad !== undefined ? payload.notepad : current.notepad,
    xp: payload.xp !== undefined ? payload.xp : current.xp,
    reaction: payload.reaction !== undefined ? payload.reaction : current.reaction,
    whiteboard: payload.whiteboard !== undefined ? payload.whiteboard : current.whiteboard,
    resetEpoch: payload.resetEpoch !== undefined ? payload.resetEpoch : current.resetEpoch
  };

  await env.DB.prepare(`
    INSERT INTO room_states (room_id, lesson_id, page_idx, state_data, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(room_id) DO UPDATE SET
      page_idx = excluded.page_idx,
      state_data = excluded.state_data,
      updated_at = excluded.updated_at
  `).bind(
    roomId,
    updatedState.lessonId || roomId,
    updatedState.broadcastPage,
    JSON.stringify(updatedState),
    nowUnix
  ).run();

  return { success: true };
}

export async function recordStudentPresence(env, roomId, studentId, studentName) {
  await ensureTables(env);
  await ensureRoomParticipantsTable(env);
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
  await ensureRoomParticipantsTable(env);
  if (!studentId || !blockId) return { error: 'Missing parameters' };

  const nowUnix = Math.floor(Date.now() / 1000);
  const existing = await env.DB.prepare(
    'SELECT student_name, answers_json FROM room_participants WHERE room_id = ? AND student_id = ?'
  ).bind(roomId, studentId).first();

  let answers = {};
  if (existing?.answers_json) {
    try {
      answers = JSON.parse(existing.answers_json);
    } catch {}
  }

  if (answerVal === null || answerVal === undefined) {
    delete answers[blockId];
  } else {
    answers[blockId] = answerVal;
  }

  await env.DB.prepare(`
    INSERT INTO room_participants (room_id, student_id, student_name, last_seen, answers_json)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(room_id, student_id) DO UPDATE SET
      last_seen = excluded.last_seen,
      answers_json = excluded.answers_json
  `).bind(
    roomId,
    studentId,
    existing?.student_name || (studentId === 'teacher' ? 'Teacher' : 'Student'),
    nowUnix,
    JSON.stringify(answers)
  ).run();

  return { success: true };
}

export async function resetRoomState(env, roomId) {
  await ensureTables(env);
  await ensureRoomParticipantsTable(env);

  const nowUnix = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare('SELECT lesson_id FROM room_states WHERE room_id = ?').bind(roomId).first();

  const resetState = {
    ...createInitialSessionState(row?.lesson_id || roomId),
    resetEpoch: nowUnix
  };

  await env.DB.batch([
    env.DB.prepare('UPDATE room_states SET page_idx = 0, state_data = ?, updated_at = ? WHERE room_id = ?')
      .bind(JSON.stringify(resetState), nowUnix, roomId),
    env.DB.prepare("UPDATE room_participants SET answers_json = '{}' WHERE room_id = ?")
      .bind(roomId)
  ]);

  return { success: true };
}
