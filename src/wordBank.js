// One parser for stored word-bank exercises, their learner controls and grading.
// A legacy '?' had a tile/ordinal despite not being an answer. Reserve its
// previous slot index so known responses after it do not shift on old work.
// Blank underscores/dashes and empty brackets never had a UI tile; they get
// separate ungraded text fields. Nothing is invented or rewritten in lessons.
export function parseWordBankText(text='') {
  text=typeof text==='string'?text:String(text??'');
  const segments=[],keys=[];let cursor=0,slot=0,manualCount=0;
  for(const match of String(text).matchAll(/\[(.*?)\]/g)){
    segments.push({kind:'text',text:text.slice(cursor,match.index)});
    cursor=match.index+match[0].length;
    const answer=match[1].trim();
    const hadTile=Boolean(answer)&&!/^[-_.\s]+$/.test(answer);
    const legacyIndex=hadTile?slot++:null;
    if(!answer||/^[-_.?\s]+$/.test(answer))segments.push({kind:'manual',manualIndex:manualCount++,legacyIndex});
    else{const gap={kind:'key',answer,slotIndex:legacyIndex};segments.push(gap);keys.push(gap);}
  }
  segments.push({kind:'text',text:text.slice(cursor)});
  return {segments,keys,manualCount};
}
