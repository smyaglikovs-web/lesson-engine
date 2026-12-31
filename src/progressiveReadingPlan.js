// Shared client/server reading policy for explicit progressive lessons.
// A supplied source is immutable reading content, not a writing request.
const RANGES={A1:[70,110],A2:[90,150],B1:[140,220],B2:[190,260],C1:[200,280],C2:[220,300]};
export const progressiveWordCount=value=>typeof value==='string'&&value.trim()?value.trim().split(/\s+/u).length:0;
// Paragraphs are bookkeeping/context only. The final native reading retains
// the complete received source string, including its original line breaks.
export const progressiveSourceParagraphs=sourceText=>typeof sourceText==='string'?
  sourceText.split(/(?:\r?\n)[ \t]*(?:\r?\n)+/u).map(p=>p.trim()).filter(Boolean):[];
export function progressiveReadingPlan(level,sourceText='') {
  const [normalMin,normalMax]=RANGES[level]||RANGES.B1, sourceWords=progressiveWordCount(sourceText);
  const sourcePreserved=sourceWords>0,shortSource=sourcePreserved&&sourceWords<normalMin,tooShort=sourcePreserved&&sourceWords<12;
  if(sourcePreserved){const count=progressiveSourceParagraphs(sourceText).length;
    return {sourceWords,minWords:sourceWords,maxWords:sourceWords,targetWords:sourceWords,minParagraphs:count,maxParagraphs:count,sourcePreserved,shortSource,tooShort};}
  return {sourceWords,minWords:normalMin,maxWords:normalMax,targetWords:Math.round((normalMin+normalMax)/2),minParagraphs:3,maxParagraphs:3,sourcePreserved,shortSource,tooShort};
}
