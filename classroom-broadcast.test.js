import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createRoomSession, getRoomState, updateTeacherBroadcast, recordStudentPresence, saveStudentAnswer, resetRoomState } from './src/api/rooms.js';

const db = new DatabaseSync(':memory:');
const DB = {
  prepare(sql) {
    const stmt = db.prepare(sql);
    let params = [];
    return {
      bind(...values) { params = values; return this; },
      run() { return stmt.run(...params); },
      first() { return stmt.get(...params); },
      all() { return { results: stmt.all(...params) }; }
    };
  },
  batch(statements) {
    db.exec('BEGIN');
    try {
      const result = statements.map(stmt => stmt.run());
      db.exec('COMMIT');
      return result;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
};
const env = { DB };
test('teacher page events can re-sync the same page; notes, answers and presence preserve them', async () => {
  const { sessionId } = await createRoomSession(env, 'test-lesson');
  let state = await getRoomState(env, sessionId);
  assert.equal(state.broadcastRevision, '');
  await updateTeacherBroadcast(env, sessionId, { broadcastPage: 2, teacherPage: 2 });
  state = await getRoomState(env, sessionId);
  const event = state.broadcastRevision;
  assert.ok(event);
  assert.equal(state.broadcastPage, 2);
  await updateTeacherBroadcast(env, sessionId, { notepad: 'draft saved' });
  await recordStudentPresence(env, sessionId, 'student-local', 'Learner');
  await saveStudentAnswer(env, sessionId, 'student-local', 'q1', {selected:0});
  assert.equal((await getRoomState(env, sessionId)).broadcastRevision, event);
  await updateTeacherBroadcast(env, sessionId, { broadcastPage: 2 });
  state = await getRoomState(env, sessionId);
  const resyncEvent = state.broadcastRevision;
  assert.notEqual(resyncEvent, event);
  assert.equal(state.broadcastPage, 2);
  assert.equal(state.notepad, 'draft saved');
  await resetRoomState(env, sessionId);
  state = await getRoomState(env, sessionId);
  assert.equal(state.broadcastPage, 0);
  assert.ok(state.broadcastRevision);
  assert.notEqual(state.broadcastRevision, resyncEvent);
});
test('existing room JSON without a broadcast event remains compatible', async () => {
  db.prepare('INSERT INTO room_states (room_id,lesson_id,page_idx,state_data,updated_at) VALUES (?,?,?,?,?)')
    .run('legacy-room','legacy-lesson',1,JSON.stringify({lessonId:'legacy-lesson',broadcastPage:1,teacherPage:1}),0);
  const state = await getRoomState(env, 'legacy-room');
  assert.equal(state.broadcastPage, 1);
  assert.equal(state.broadcastRevision, '');
  await updateTeacherBroadcast(env, 'legacy-room', { notepad: 'legacy note' });
  assert.equal((await getRoomState(env, 'legacy-room')).broadcastRevision, '');
});

test('auto-board patches preserve concurrent page, note and reaction changes and reject stale snapshots', async () => {
  const {sessionId} = await createRoomSession(env, 'board-test');
  const board = {isOpen:true, openSessionId:'one', sessionStartedAt:100, publishedAt:105, activeNoteIdx:0, notes:[{text:'A'}]};
  const fresh = {...board,publishedAt:107,notes:[{text:'Latest'}]};
  assert.equal((await updateTeacherBroadcast(env, sessionId, {whiteboard:board})).success,true);
  await Promise.all([
    updateTeacherBroadcast(env,sessionId,{broadcastPage:1,teacherPage:1}),
    updateTeacherBroadcast(env,sessionId,{notepad:'Teacher note'}),
    updateTeacherBroadcast(env,sessionId,{reaction:{emoji:'👍',id:10}}),
    updateTeacherBroadcast(env,sessionId,{whiteboard:fresh})
  ]);
  let state = await getRoomState(env,sessionId);
  assert.equal(state.broadcastPage,1);
  assert.equal(state.notepad,'Teacher note');
  assert.equal(state.reaction.emoji,'👍');
  assert.equal(state.whiteboard.notes[0].text,'Latest');
  const stale = await updateTeacherBroadcast(env,sessionId,{whiteboard:board});
  assert.equal(stale.success,false);
  assert.equal(stale.whiteboard.publishedAt,107);
  const newer = {...fresh,openSessionId:'two',sessionStartedAt:200,publishedAt:201,notes:[{text:'New session'}]};
  assert.equal((await updateTeacherBroadcast(env,sessionId,{whiteboard:newer})).success,true);
  const lateRetry = await updateTeacherBroadcast(env,sessionId,{whiteboard:{...fresh,publishedAt:202}});
  assert.equal(lateRetry.success,false);
  state=await getRoomState(env,sessionId);
  assert.equal(state.whiteboard.notes[0].text,'New session');
  assert.equal(state.broadcastPage,1);
});
