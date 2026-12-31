import {unzipSync,strFromU8} from 'fflate';

const clean = value => value.replace(/^\d+[_ -]+/,'').replace(/\s+_+\s+by .+$/i,'').trim();
const number = value => Number(value.match(/^\d+/)?.[0]);
const identity = name => name.toLowerCase().replace(/\b\d+(?:st|nd|rd|th)\s+edition\b|\b\d+e\b/g,'').replace(/[^\p{L}\p{N}]/gu,'');

async function lessonKey(book,section,name) {
  const bytes=new TextEncoder().encode(JSON.stringify([identity(book),section,name]));
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return 'book-'+Array.from(hash.slice(0,16),v=>v.toString(16).padStart(2,'0')).join('');
}

export async function readBookArchive(bytes,fileName,existing=[]) {
  if (bytes.length>25*1024*1024) throw Error('Размер ZIP превышает 25 МБ');
  let size=0;
  const seen=new Set();
  const files=unzipSync(bytes,{filter:entry=>{
    const path=entry.name;
    if (!/\.json$/i.test(path) || /(^|\/)(?:__MACOSX|\.)/.test(path)) return false;
    size+=entry.originalSize;
    if (seen.has(path)) throw Error('Повторяется файл '+path);
    seen.add(path);
    if (seen.size>500 || size>32*1024*1024 || entry.originalSize>2*1024*1024)
      throw Error('Слишком большая подборка. Разделите архив на части');
    return true;
  }});
  const paths=Object.keys(files).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
  if (!paths.length) throw Error('В архиве нет уроков JSON');
  const sections=new Map(),result=[];
  for (const [index,path] of paths.entries()) {
    const parts=path.split('/');
    const name=parts.pop();
    const folder=parts.pop();
    let lesson;
    try { lesson=JSON.parse(strFromU8(files[path]).replace(/^\uFEFF/,'')); }
    catch { throw Error('Ошибка JSON в '+path); }
    const rawBook=clean(parts[0] || fileName.replace(/\.zip$/i,''));
    const known=existing.find(r=>identity(r.book)===identity(rawBook) || identity(r.book+' · '+r.level)===identity(rawBook));
    const book=known?.book || rawBook;
    const section=clean(folder || lesson.folder_name || 'Lessons');
    const key=book+'/'+section;
    if (!sections.has(key)) sections.set(key,sections.size+1);
    const unit=Number(section.match(/^File\s+(\d+)/i)?.[1]) || number(folder || '') || sections.get(key);
    const pos=number(name) || index+1;
    const title=lesson.title || clean(name.replace(/\.json$/i,''));
    const prior=existing.find(r=>r.book===book && r.section===section && r.pos===pos);
    if (prior && prior.title!==title) throw Error('В разделе «'+section+'» уже есть другой урок под номером '+pos);
    result.push({...lesson,book,section,unit,pos,title,level:known?.level || lesson.level || '—',
      id:prior?.id || await lessonKey(book,section,pos)});
  }
  return result;
}

// Match the selected volume even after a rename. Missing ZIP entries are never removed.
export function planBookUpdate(incoming, current) {
  const book=current[0]?.book;
  if (!book || !incoming.length || new Set(incoming.map(r=>r.book)).size!==1)
    throw Error('Выберите ZIP с одним учебником');
  const slot = r=>JSON.stringify([r.section,r.pos]);
  const existing=new Map(current.map(r=>[slot(r),r]));
  if (existing.size!==current.length || new Set(incoming.map(slot)).size!==incoming.length)
    throw Error('Повторяются номера уроков в разделе');
  let replaced=0;
  const items=incoming.map(row=>{
    const before=existing.get(slot(row));
    if (before) replaced++;
    return {...row,book,level:before?.level || current[0].level,
      id:before?.id || row.id,before};
  });
  if (!replaced) throw Error('Разделы и номера уроков не совпадают. Проверьте ZIP.');
  return {items,replaced,added:items.length-replaced,kept:current.length-replaced};
}
