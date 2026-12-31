import {tableCells} from '../../lessonLayout.js';
import React from 'react';

// Render only the small set of markup used in lesson exports. Never interpret HTML.
export function Inline({text}) {
  return String(text ?? '').split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|~~[^~\n]+~~|==[^=\n]+==|\n)/).map((part,i)=>{
    if (part === '\n') return <br key={i}/>;
    if (i%2) {
      if (part.startsWith('**')) return <strong key={i} className="font-bold text-slate-950">{part.slice(2,-2)}</strong>;
      if (part.startsWith('~~')) return <s key={i}>{part.slice(2,-2)}</s>;
      if (part.startsWith('==')) return <mark key={i} className="bg-amber-100 rounded px-0.5">{part.slice(2,-2)}</mark>;
      return <em key={i}>{part.slice(1,-1)}</em>;
    }
    const label = part.match(/^(\d+[.)]|Example:|•)\s+/);
    return label ? <React.Fragment key={i}><strong className="text-teal-700">{label[1]}</strong> {part.slice(label[0].length)}</React.Fragment> : part;
  });
}

export function LessonTable({rows,renderCell}) {
  return <div className="max-w-full overflow-x-auto rounded-xl border border-slate-200 my-3" tabIndex={0}>
    <table className="w-full text-left text-sm leading-relaxed border-collapse">
      <tbody>{rows.map((row,r)=><tr key={r} className="border-b border-slate-200 last:border-0 even:bg-white/60">
        {row.map((cell,c)=>{
          const Tag = r && c ? 'td' : 'th';
          return <Tag key={c} scope={!r?'col':!c?'row':undefined}
            className={'align-top p-3 border-r last:border-0 border-slate-200 '+(!r?'bg-slate-100 text-slate-700':!c?'text-teal-700 whitespace-nowrap':'min-w-32')}>
            {renderCell ? renderCell(cell,r,c) : <Inline text={cell.replace(/<br\s*\/?>/gi,'\n')}/>}
          </Tag>;
        })}
      </tr>)}</tbody>
    </table>
  </div>;
}

export function LessonText({block}) {
  const text = block.text || '';
  const tone = block.tone || (/^(?:\*\*)?(?:💬|🗣|👀|🔊)/u.test(text) ? 'discussion' :
    /^(?:\*\*)?(?:🔎|📘|🎯)/u.test(text) ? 'note' : 'plain');
  const styles = {discussion:'bg-amber-50/80 border-amber-200',note:'bg-sky-50 border-sky-200',plain:'bg-white border-slate-200'};
  return <div className={'rounded-2xl p-4 sm:p-6 border space-y-4 break-words '+(styles[tone] || styles.plain)}>
    {text.split(/\n\s*\n/).map((para,i)=>{
      const rows = para.split('\n').map(tableCells);
      if (rows.length>1 && rows.every(row=>row && row.length===rows[0].length))
        return <LessonTable key={i} rows={rows.filter(row=>!row.every(cell=>/^:?-{3,}:?$/.test(cell)))}/>;
      return <p key={i}><Inline text={para}/></p>;
    })}
  </div>;
}
