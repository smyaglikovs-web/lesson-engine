export const discussionMarker = /^Open\s*\/\s*discussion question/i;

export function needsReview(block) {
  if (block.type === 'multiple_choice') {
    const index = Number(block.correct);
    return discussionMarker.test(block.explanation || '') ||
      !/^\d+$/.test(String(block.correct)) || (Array.isArray(block.options) && index >= block.options.length);
  }
  return block.type === 'gap_fill' && /\[[?_.\s-]*\]/.test(block.text || '');
}
