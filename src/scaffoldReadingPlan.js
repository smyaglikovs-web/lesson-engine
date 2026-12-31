// A starter limits page/exercise count, not the substance of the core reading.
// These are teaching design targets, NOT automated CEFR certification.
export const SCAFFOLD_READING_RANGES={
  A1:[50,95,75], A2:[90,145,120], B1:[140,215,180],
  B2:[190,265,230], C1:[250,330,290], C2:[280,350,315]
};
// Word targets are didactic guidance; the real safety limit is characters.
export const MAX_GENERATED_SCAFFOLD_CHARS=3600;
export const scaffoldReadingStatus=(words,min,max)=>words<min?'short':words>max?'long':'on_target';
const SHORT_FUNCTIONAL={A1:[32,90,55],A2:[50,120,80],B1:[85,155,120],B2:[110,200,155],C1:[140,240,190],C2:[150,250,200]};
export const scaffoldWordCount=value=>typeof value==='string'?value.trim().split(/\s+/u).filter(word=>/[\p{L}\p{N}]/u.test(word)).length:0;
// The fact that a topic mentions e-mail/security is NOT a request to write a
// message. A teacher must indicate the genre, e.g. 'write a short email',
// 'business letter', 'в формате письма'. Conservative: no generic topic rewrite.
export function scaffoldReadingPlan({level,topic='',context='',sourceText=''}) {
  const instruction=`${topic}\n${context}`;
  const functionalGenre=/\b(?:short|brief|formal|informal|business|personal|workplace)\s+(?:e-?mail|letter|message|memo|notice|notification)\b|\b(?:write|read|draft|compose|practi[cs]e|format|genre)\s+(?:(?:an?|the|one|short|brief|formal|informal|business|personal|workplace|writing|reading|of|as)\s+){0,5}(?:e-?mail|letter|message|memo|notice|notification)\b|\b(?:e-?mail|letter|message|memo)\s+(?:writing|reading|practice|format|genre)\b|(?:в (?:форме|формате|виде)|написа\p{L}*|прочита\p{L}*|состав\p{L}*|коротк\p{L}*|делов\p{L}*)\s+(?:(?:коротк|делов|официальн|неформальн)\p{L}*\s+)?(?:письм|сообщени|уведомлени|записк|объявлени)\p{L}*/iu.test(instruction);
  const explicitlyShort=/\b(?:short|brief|concise)\s+(?:e-?mail|letter|message|memo|notice|notification)\b|коротк\p{L}*\s+(?:письм|сообщени|уведомлени|записк|объявлени)\p{L}*/iu.test(instruction);
  const [minWords,maxWords,targetWords]=(functionalGenre&&(['A1','A2'].includes(level)||explicitlyShort)?SHORT_FUNCTIONAL[level]:SCAFFOLD_READING_RANGES[level])||SCAFFOLD_READING_RANGES.B1;
  return {sourcePreserved:!!sourceText.trim(),functionalGenre,minWords,maxWords,targetWords,minimumUsableWords:Math.ceil(minWords*.9)};
}

// Keep every authored character, including paragraph breaks. Split long audio
// at actual double-newline boundaries only; no manufactured speech or silent
// truncation. For unsplittable source text, the original one-part local device
// voice remains valid; the teacher can adjust the recording script separately.
export function exactScaffoldAudioParts(reading,max=1800) {
  if(reading.length<=max)return [reading];
  const paragraphs=reading.split('\n\n');
  if(paragraphs.some(p=>!p.trim()||p.length>max))return [reading];
  const result=[];let current='';
  for(const p of paragraphs){
    const combined=current?current+'\n\n'+p:p;
    if(combined.length>max){result.push(current);current=p;}else current=combined;
  }
  if(current)result.push(current);
  return result.join('\n\n')===reading?result:[reading];
}

// Generative text can be formatted into natural paragraphs when a model
// returns one very long paragraph. Replace ONLY boundary whitespace; never
// remove words/punctuation, never apply to teacher-supplied source material.
export function formatGeneratedScaffoldReading(reading,max=1800) {
  if(exactScaffoldAudioParts(reading,max).every(p=>p.length<=max))return reading;
  const paragraphs=[];
  for(let paragraph of reading.split('\n\n')) {
    while(paragraph.length>max) {
      const candidates=[...paragraph.slice(0,max+1).matchAll(/\s+/gu)].filter(m=>m.index>0&&m.index<=max);
      if(!candidates.length)return reading; // one unbreakable oversized token
      const natural=candidates.filter(m=>m.index>=max*.55&&/[.!?]["'’”)]?$/u.test(paragraph.slice(0,m.index)));
      const boundary=natural.at(-1)||candidates.at(-1);
      // Match the complete whitespace run, not merely its prefix in the slice.
      const whitespace=paragraph.slice(boundary.index).match(/^\s+/u)[0];
      paragraphs.push(paragraph.slice(0,boundary.index));
      paragraph=paragraph.slice(boundary.index+whitespace.length);
    }
    if(paragraph.trim())paragraphs.push(paragraph);
  }
  const formatted=paragraphs.join('\n\n'),norm=t=>t.replace(/\s+/gu,' ').trim();
  return norm(formatted)===norm(reading)?formatted:reading;
}
