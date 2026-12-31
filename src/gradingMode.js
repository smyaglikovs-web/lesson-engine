export const discussionMarker = /^Open\s*\/\s*discussion question/i;

export function needsReview(block) {
  if (hasWrittenBlanks(block)) return true;
  if (block.type === 'multiple_choice') {
    const index = Number(block.correct);
    return discussionMarker.test(block.explanation || '') ||
      !/^\d+$/.test(String(block.correct)) || (Array.isArray(block.options) && index >= block.options.length);
  }
  if (block.type === 'inline_select') {
    return [...(block.text || '').matchAll(/\[(.*?)\]/g)].some(([,options]) =>
      options.split('|').filter(o=>o.trim().endsWith('*')).length !== 1);
  }
  return block.type === 'gap_fill' && /\[[?_.\s-]*\]/.test(block.text || '');
}

// Older reading blocks sometimes contain printable blanks alongside literal [hints].
export function hasWrittenBlanks(block) {
  return block.type === 'text' && /_{3,}/.test(block.text) &&
    (/(?:^|\n)\s*(?:\*\*)?\d+[.)]/.test(block.text) ||
      /\b(?:complete|fill in|write the missing)\b/i.test(block.text.slice(0,200)));
}

export function answerParts(line, block) {
  return line.split(hasWrittenBlanks(block) ? /(_{3,})/ : /\[(.*?)\]/);
}
