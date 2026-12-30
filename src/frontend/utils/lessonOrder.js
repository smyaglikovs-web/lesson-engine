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
