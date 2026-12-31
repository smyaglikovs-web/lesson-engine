export function normalizePageIndex(value, pageCount) {
  const count = Math.max(1, Number(pageCount) || 1);
  const index = Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : 0;
  return Math.max(0, Math.min(index, count - 1));
}

// Live room snapshots are authoritative for keys that were previously shared.
// Never discard a locally queued edit or a saved local-only draft just because
// a remote snapshot has not seen it yet.
export function reconcileSharedAnswers(previous, previousSharedKeys, shared, isPending = () => false) {
  const next = { ...previous };
  const sharedKeys = Object.keys(shared || {});
  const present = new Set(sharedKeys);
  for (const id of previousSharedKeys || []) {
    if (!present.has(id) && !isPending(id)) delete next[id];
  }
  for (const id of sharedKeys) {
    if (!isPending(id)) {
      if (shared[id] == null) delete next[id];
      else next[id] = shared[id];
    }
  }
  return next;
}

// A new teacher action (not an unrelated heartbeat, note or answer) returns
// a browsing learner to the shared page. Legacy state without an event ID
// keeps working by detecting page changes.
export function isNewTeacherBroadcast(previous, page, revision = '') {
  return previous == null || page !== previous.page || (revision || '') !== (previous.revision || '');
}
