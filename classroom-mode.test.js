import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveRoomMode, roomDraftKey, roomExitTarget } from './src/frontend/utils/classroomMode.js';

test('in-app replay and the dictionary trainer are private; a stale URL never enables broadcasts', () => {
  assert.equal(resolveRoomMode('practice', false, '?room=old'), 'practice');
  assert.equal(resolveRoomMode('homework', false, '?room=old'), 'homework');
  assert.equal(resolveRoomMode('live', false, '?trainer=old'), 'live');
});

test('direct invitations and old homework/trainer URLs remain recognized', () => {
  assert.equal(resolveRoomMode(undefined, false, '?room=abc&role=student'), 'live');
  assert.equal(resolveRoomMode(undefined, false, '?session=abc'), 'live');
  assert.equal(resolveRoomMode(undefined, false, '?homework=one'), 'homework');
  assert.equal(resolveRoomMode(undefined, false, '?trainer=one'), 'practice');
  assert.equal(resolveRoomMode(undefined, true, '?room=abc&role=teacher'), 'live');
});

test('finishing a replay does not erase the existing homework draft, and personal replays are separate', () => {
  assert.equal(roomDraftKey('homework','lesson','stu1'), 'ls_ans_lesson');
  assert.notEqual(roomDraftKey('practice','lesson','stu1'), roomDraftKey('homework','lesson','stu1'));
  assert.notEqual(roomDraftKey('practice','lesson','stu1'), roomDraftKey('practice','lesson','stu2'));
});

test('leaving a classroom returns to a reachable view for the actual account', () => {
  assert.deepEqual(roomExitTarget(null), {path:'/',view:'role_select',isTeacher:false});
  assert.deepEqual(roomExitTarget({role:'student'}), {path:'/student',view:'student_dashboard',isTeacher:false});
  for (const actor of [{role:'teacher'},{role:'admin'},{isMaster:true}]) {
    assert.deepEqual(roomExitTarget(actor), {path:'/teacher',view:'library',isTeacher:true});
  }
});
