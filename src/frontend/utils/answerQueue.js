// Serialize updates per exercise. A late response cannot acknowledge a newer edit.
export function createAnswerQueue(send, notify) {
  const pending = new Map();
  let revision = 0;
  function report() {
    notify([...pending.values()].some(e => e.failed) ? 'retry' : pending.size ? 'saving' : 'saved');
  }
  async function flush(id, entry) {
    entry.sending = true;
    const value = entry.value;
    try {
      await send(id, value);
      entry.failed = false;
    } catch {
      entry.failed = true;
    }
    if (pending.get(id) !== entry) return;
    revision++;
    entry.sending = false;
    if (entry.failed || entry.value !== value) {
      entry.timer = setTimeout(() => flush(id, entry), entry.failed ? 3000 : 0);
    } else {
      pending.delete(id);
    }
    report();
  }
  return {
    get revision() { return revision; },
    has: id => pending.has(id),
    push(id, value) {
      const entry = pending.get(id) || {};
      pending.set(id, entry);
      entry.value = value;
      revision++;
      if (!entry.sending) {
        clearTimeout(entry.timer);
        entry.timer = setTimeout(() => flush(id, entry), 180);
      }
      report();
    },
    clear() {
      revision++;
      for (const entry of pending.values()) clearTimeout(entry.timer);
      pending.clear();
    }
  };
}
