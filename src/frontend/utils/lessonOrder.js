// Both participants must see the same order, including after reconnecting.
export function lessonOrder(items, blockId = '') {
  let state = 17;
  for (const char of String(blockId)) state = (state * 31 + char.charCodeAt(0)) >>> 0;
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((state / 4294967296) * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// A label can belong to several pairs. Consume one occurrence per correct match.
export function remainingPairs(pairs, matched) {
  const remaining = pairs.slice();
  for (const answer of matched) {
    const index = remaining.findIndex(p => p.left === answer?.left && p.right === answer?.right);
    if (index >= 0) remaining.splice(index, 1);
  }
  return remaining;
}
