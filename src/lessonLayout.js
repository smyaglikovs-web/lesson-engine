// Treat layout as a view of the original lines so that saved answer positions stay stable.
export function tableCells(line) {
  if (line.includes('\t')) return line.split('\t').map(s=>s.trim());
  if (!/^\s*\|.*\|.*\|\s*$/.test(line)) return null;
  return line.trim().slice(1,-1).split('|').map(v=>v.trim());
}

function headings(prefix,count) {
  const tokens=prefix.trim().split(/\s*(?:\||;|\t|·|(?<=\?))\s*/).filter(Boolean);
  if (tokens.length===count) return {cols:tokens};
  const numbers=Array.from({length:count},(_,i)=>String(i+1));
  if (count>1 && prefix.endsWith(numbers.join(''))) return {cols:numbers,intro:prefix.slice(0,-numbers.join('').length)};
  // A small vocabulary of column labels, independent of titles, page numbers and row labels.
  const labels=prefix.match(/name and occupation|relation to them|past participle|past simple|infinitive|adjective|adverb|verb|noun|person|year|date|place|name|age|country|job|time|reason|answer|question|number|example|meaning|word|definition/gi);
  if (labels?.length===count && labels.join('').toLowerCase()===prefix.replace(/\s+/g,' ').trim().toLowerCase()) return {cols:labels};
  return null;
}

function recoverRows(line) {
  if (!line.includes('][')) return null;
  // Some grids start with a completed model row and numbered prompts.
  const numbered=line.match(/^(.+?)(\d+\.\s*[^\d\[]+)((?:\[\?\]){2,})(?=\d+\.)/);
  if (numbered && +numbered[2].split('.')[0]===2) {
    const start=numbered[1].match(/^(verb)(past simple)(past participle)1\.\s*(.+)$/i);
    const rest=[...line.slice(numbered[1].length).matchAll(/(\d+)\.\s*([^\d\[]+)((?:\[\?\])+)/g)];
    if (start && rest.length>1 && rest.every((m,i)=>+m[1]===i+2 && m[3]==='[?][?]') &&
        rest.map(m=>m[0]).join('')===line.slice(numbered[1].length)) {
      // The completed example has lost its cell boundaries. Keep it intact.
      return {intro:'1. '+start[4],rows:[start.slice(1,4),...rest.map(m=>[m[1]+'. '+m[2],'[?]','[?]'])]};
    }
  }
  // A repeated label, consecutive index and a constant number of blanks per row.
  const matches=[...line.matchAll(/([A-Z][a-z-]{0,30})\s+(\d+)((?:\s*\[[^\]\n]*\])+)/g)];
  if (matches.length<2) return null;
  const rows=matches.map(m=>[m[1]+' '+m[2],...m[3].match(/\[[^\]]*\]/g)]);
  const width=rows[0].length;
  const prefix=line.slice(0,matches[0].index);
  if (prefix.includes('[') || !matches.every((m,i)=>m[1]===matches[0][1] &&
    +m[2]===i+1 && rows[i].length===width) ||
    matches.map(m=>m[0]).join('').replace(/\s/g,'')!==line.slice(prefix.length).replace(/\s/g,'')) return null;
  const header=headings(prefix,width-1);
  if (!header) return null;
  return {rows:[['',...header.cols],...rows],intro:header.intro};
}

export function gapTable(lines) {
  for (let start=0; start<lines.length; start++) {
    const restored=recoverRows(lines[start]);
    if (restored) return {...restored,start,end:start+1,flat:true};
    // Some HTML exporters keep row breaks but discard all cell separators.
    if (lines[start+1]?.includes('][') && !lines[start].includes('[')) {
      let end=start+1;
      while (end<lines.length && /^[A-Z][a-z-]*\s+\d+(?:\[[^\]]*\]){2,}$/.test(lines[end])) end++;
      if (end>start+2) {
        const grid=recoverRows(lines.slice(start,end).join(''));
        if (grid && grid.rows.length===end-start)
          return {...grid,start,end,indices:grid.rows.map((_,i)=>start+i)};
      }
    }
    const first=tableCells(lines[start]);
    if (!first) continue;
    if (start && tableCells(lines[start-1])) continue;
    const rows=[first],indices=[start];
    let end=start+1;
    for (;end<lines.length;end++) {
      const row=tableCells(lines[end]);
      if (!row || row.length!==first.length) break;
      if (end===start+1 && row.every(v=>/^:?-{3,}:?$/.test(v))) continue;
      rows.push(row);
      indices.push(end);
    }
    if (rows.length>1) return {rows,start,end,indices};
  }
  return null;
}

export function layoutWarnings(lesson) {
  const issues=[];
  for (const [i,page] of lesson.pages.entries()) {
    for (const [j,b] of page.blocks.entries()) {
      if (b.type!=='gap_fill') continue;
      const text=typeof b.text==='string'?b.text:'';
      const lines=text.split('\n').filter(l=>l.trim());
      if ((/\[\?\]\[\?\]/.test(text) || lines.some(l=>tableCells(l))) && !gapTable(lines))
        issues.push((i+1)+'.'+(j+1));
    }
  }
  return issues;
}
