// Move the actual tile, not its label: duplicate words must retain their IDs.
export function insertSentenceTile(selection, pool, id, beforeId = null) {
  const tile = pool.find(word => word.id === id);
  if (!tile || id === beforeId) return selection;
  const next = selection.filter(word => word.id !== id);
  const target = next.findIndex(word => word.id === beforeId);
  next.splice(target < 0 ? next.length : target, 0, tile);
  return next;
}

export function nudgeSentenceTile(selection, id, delta) {
  const from = selection.findIndex(word => word.id === id);
  const to = from + delta;
  if (from < 0 || ![-1, 1].includes(delta) || to < 0 || to >= selection.length) return selection;
  const next = [...selection];
  [next[from],next[to]] = [next[to],next[from]];
  return next;
}
