import { prepareLesson } from '../lessonInput.js';

function bookData({title,level,topic,section,book,pages}) {
  return JSON.stringify({title,level,topic:String(topic || section),folder_name:book + ' / ' + section,pages});
}

function valid(row) {
  return row && typeof row.id === 'string' && /^[a-z0-9-]{1,80}$/.test(row.id) &&
    [row.title, row.book, row.level, row.section].every(s => typeof s === 'string' && s.trim()) &&
    [row.unit, row.pos].every(n => Number.isSafeInteger(n) && n > 0) &&
    Array.isArray(row.pages) && row.pages.length &&
    row.pages.every(p => Array.isArray(p?.blocks) && p.blocks.every(b => typeof b?.type === 'string'));
}

export async function booksApi(db, request, path, owner, master, respond) {
  if (!owner) return respond({error:'Требуется вход преподавателя'}, 403);
  if (path === '/api/books' && request.method === 'GET') {
    const {results} = await db.prepare(
      'SELECT id,book,level,unit,section,pos,title FROM book_lessons ORDER BY book,unit,pos'
    ).all();
    return respond(results);
  }
  if (path === '/api/books/import' && request.method === 'POST') {
    if (!master) return respond({error:'Только для владельца'}, 403);
    const rows = await request.json().catch(() => null);
    if (!Array.isArray(rows) || !rows.length || rows.length > 12 || !rows.every(valid) ||
        new Set(rows.map(r => r.id)).size !== rows.length) {
      return respond({error:'Неверный формат подборки'}, 400);
    }
    let statements;
    try {
      statements = rows.map(row => {
        const {id,book,level,unit,section,pos,title,before} = row;
        const data = bookData({...row,pages:prepareLesson(row).pages});
        if (before) {
          if (!valid(before) || before.id !== id) throw Error('Неверная исходная версия');
          // Compare and update in one statement. Personal copies live in another table.
          return db.prepare(`UPDATE book_lessons SET data=?, title=?, level=?, book=?, unit=?, section=?, pos=?
            WHERE id=? AND data=? AND data<>?`)
            .bind(data,title,level,book,unit,section,pos,id,bookData(before),data);
        }
        return db.prepare(`INSERT INTO book_lessons(id,book,level,unit,section,pos,title,data)
          VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`).bind(id,book,level,unit,section,pos,title,data);
      });
    } catch (e) { return respond({error:e.message},400); }
    const result = await db.batch(statements);
    return respond({success:true,changed:result.reduce((sum,r)=>sum+(r.meta?.changes ?? r.changes ?? 0),0)});
  }
  const match = path.match(/^\/api\/books\/([a-z0-9-]+)(\/copy)?$/);
  if (!match || request.method !== (match[2] ? 'POST' : 'GET')) return respond({error:'Нет маршрута'},404);
  const source = await db.prepare('SELECT data FROM book_lessons WHERE id=?').bind(match[1]).first();
  if (!source) return respond({error:'Урок не найден'},404);
  const lesson = JSON.parse(source.data);
  if (!match[2]) return respond(lesson);

  // The unique index also protects against simultaneous clicks in different tabs.
  const id = crypto.randomUUID();
  await db.prepare(`INSERT INTO lessons
    (id,teacher_id,book_ref,title,level,topic,folder_name,description,data)
    VALUES(?,?,?,?,?,?,?,'',?) ON CONFLICT(teacher_id,book_ref) DO NOTHING`)
    .bind(id,owner,match[1],lesson.title,lesson.level,lesson.topic,lesson.folder_name,
      JSON.stringify({...lesson,id,teacher_id:owner})).run();
  return respond(await db.prepare('SELECT id FROM lessons WHERE teacher_id=? AND book_ref=?')
    .bind(owner,match[1]).first());
}
