export function normalizeAnswer(str = '') {
  if (!str || typeof str !== 'string') return '';
  return str
    .toLowerCase()
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u2035]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033\u2036«»]/g, '"')
    .replace(/\s+/g, ' ')
    .replace(/^[.,/#!$%^&*;:{}=\-_`~()?"']+|[.,/#!$%^&*;:{}=\-_`~()?"']+$/g, '')
    .trim();
}

const CONTRACTION_PAIRS = [
  ['do not', "don't"],
  ['does not', "doesn't"],
  ['did not', "didn't"],
  ['cannot', "can't"],
  ['could not', "couldn't"],
  ['would not', "wouldn't"],
  ['should not', "shouldn't"],
  ['will not', "won't"],
  ['is not', "isn't"],
  ['are not', "aren't"],
  ['was not', "wasn't"],
  ['were not', "weren't"],
  ['have not', "haven't"],
  ['has not', "hasn't"],
  ['had not', "hadn't"],
  ['i am', "i'm"],
  ['you are', "you're"],
  ['he is', "he's"],
  ['she is', "she's"],
  ['it is', "it's"],
  ['we are', "we're"],
  ['they are', "they're"],
  ['i have', "i've"],
  ['you have', "you've"],
  ['we have', "we've"],
  ['they have', "they've"],
  ['i will', "i'll"],
  ['you will', "you'll"],
  ['he will', "he'll"],
  ['she will', "she'll"],
  ['we will', "we'll"],
  ['they will', "they'll"]
];

export function areAnswersEquivalent(userVal, expectedVal) {
  const cleanUser = normalizeAnswer(userVal);
  if (!cleanUser) return false;

  const expectedOptions = String(expectedVal).split('|').map(normalizeAnswer).filter(Boolean);

  for (const opt of expectedOptions) {
    if (cleanUser === opt) return true;

    for (const [full, short] of CONTRACTION_PAIRS) {
      const userExpanded = cleanUser.replace(new RegExp(`\\b${short}\\b`, 'g'), full);
      const optExpanded = opt.replace(new RegExp(`\\b${short}\\b`, 'g'), full);
      if (userExpanded === optExpanded) return true;

      const userContracted = cleanUser.replace(new RegExp(`\\b${full}\\b`, 'g'), short);
      const optContracted = opt.replace(new RegExp(`\\b${full}\\b`, 'g'), short);
      if (userContracted === optContracted) return true;
    }
  }
  return false;
}

// A word-bank tile shows one phrase. The grader still accepts every alternative.
export function bankLabel(key) {
  return String(key).split('|').map(s => s.trim()).find(Boolean) || '';
}

// Keep valid legacy numeric strings, but never turn null, '', booleans or
// arrays into integer zero. Used identically by answer UI and homework grade.
export function numericChoiceIndex(value){
  const n=typeof value==='number'?value:typeof value==='string'&&/^\d+$/.test(value.trim())?Number(value.trim()):NaN;
  return Number.isSafeInteger(n)&&n>=0?n:null;
}
export function categoryExpectedIndex(item,categories){
  const index=numericChoiceIndex(item?.categoryIndex);
  return index===null||Array.isArray(categories)&&index>=categories.length?null:index;
}
export function categoryPlacementIndex(placements,id,categoryCount){
  const index=placements&&Object.hasOwn(placements,id)?numericChoiceIndex(placements[id]):null;
  return index!==null&&index<categoryCount?index:null;
}
