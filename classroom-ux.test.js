import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePageIndex, reconcileSharedAnswers, isNewTeacherBroadcast } from './src/frontend/utils/classroomUx.js';

test('page indices are constrained without changing available personal navigation', () => {
  assert.equal(normalizePageIndex(-10, 4), 0);
  assert.equal(normalizePageIndex(99, 4), 3);
  assert.equal(normalizePageIndex(2.8, 4), 2);
  assert.equal(normalizePageIndex('invalid', 4), 0);
});

test('a remote clear removes the old shared answer even with local-only drafts present', () => {
  const previous = { removed: {selected: 1}, retained: 2, localDraft: 'not sent' };
  const next = reconcileSharedAnswers(previous, ['removed', 'retained'], {retained: 3, newAnswer: 0});
  assert.deepEqual(next, {retained: 3, localDraft: 'not sent', newAnswer: 0});
  assert.deepEqual(previous, {removed: {selected: 1}, retained: 2, localDraft: 'not sent'});
});

test('remote snapshots do not overwrite or resurrect queued local edits or deletion', () => {
  const pending = new Set(['edited', 'deleted']);
  const next = reconcileSharedAnswers({edited: 'fresh'}, ['edited', 'deleted'], {edited:'old', deleted:'old', other:false}, id=>pending.has(id));
  assert.deepEqual(next, {edited: 'fresh', other:false});
});

test('a null remote answer clears the key and falsy answers remain valid', () => {
  assert.deepEqual(reconcileSharedAnswers({q:1}, ['q'], {q:null, r:false, s:0}), {r:false,s:0});
});

test('only a new teacher page event ends browsing; old servers fall back to page changes', () => {
  assert.equal(isNewTeacherBroadcast(null, 0), true);
  assert.equal(isNewTeacherBroadcast({page:0, revision:''}, 0, ''), false);
  assert.equal(isNewTeacherBroadcast({page:0, revision:''}, 1, ''), true);
  assert.equal(isNewTeacherBroadcast({page:0, revision:'one'}, 0, 'one'), false);
  assert.equal(isNewTeacherBroadcast({page:0, revision:'one'}, 0, 'two'), true);
});
