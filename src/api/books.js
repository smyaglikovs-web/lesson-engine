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

// Compare the confirmed set inside the write, so a stale tab cannot remove new lessons.
const confirmedBook = `book = ?
  AND (SELECT count(*) FROM book_lessons WHERE book = ?) = json_array_length(?)
  AND NOT EXISTS (SELECT 1 FROM book_lessons
    WHERE book = ? AND id NOT IN (SELECT value FROM json_each(?)))`;

async function manageBook(db, request, action, respond) {
  const {book, ids, name} = await request.json().catch(()=>null) || {};
  if (typeof book !== 'string' || !book.trim() || !Array.isArray(ids) || !ids.length ||
      !ids.every(id=>typeof id==='string') || new Set(ids).size!==ids.length)
    return respond({error:'Проверьте название и список уроков'},400);

  if (action === 'export') {
    if (ids.length>12) return respond({error:'Слишком много уроков в запросе'},400);
    const {results}=await db.prepare(`SELECT * FROM book_lessons WHERE book=? AND id IN
      (SELECT value FROM json_each(?)) ORDER BY unit,pos`).bind(book,JSON.stringify(ids)).all();
    if (results.length!==ids.length) return respond({error:'Обновите список учебников'},409);
    return respond(results.map(({data,...row})=>({...JSON.parse(data),...row})));
  }

  const confirmed=[book,book,JSON.stringify(ids),book,JSON.stringify(ids)];
  let statement;
  if (action === 'rename') {
    if (typeof name!=='string' || !name.trim() || name.trim().length>180 || name.trim()===book)
      return respond({error:'Введите новое название до 180 символов'},400);
    statement=db.prepare(`UPDATE book_lessons SET book=?,
      data=json_set(data,'$.folder_name',? || ' / ' || section)
      WHERE ${confirmedBook} AND NOT EXISTS
      (SELECT 1 FROM book_lessons WHERE book=? COLLATE NOCASE)`)
      .bind(name.trim(),name.trim(),...confirmed,name.trim());
  } else {
    statement=db.prepare(`DELETE FROM book_lessons WHERE ${confirmedBook}`).bind(...confirmed);
  }
  const result=await statement.run();
  const changed=result.meta?.changes ?? result.changes;
  if (!changed) return respond({error:'Состав учебника изменился или название занято. Обновите библиотеку.'},409);
  return respond({changed});
}

export async function booksApi(db, request, path, owner, master, respond) {
  if (!owner) return respond({error:'Требуется вход преподавателя'}, 403);
  if (path === '/api/books' && request.method === 'GET') {
    const {results} = await db.prepare(
      'SELECT id,book,level,unit,section,pos,title FROM book_lessons ORDER BY book,unit,pos'
    ).all();
    return respond(results);
  }
  const management=path.match(/^\/api\/books\/manage\/(export|rename|delete)$/);
  if (management && request.method==='POST') {
    if (!master) return respond({error:'Только для владельца'},403);
    return manageBook(db,request,management[1],respond);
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
        // D1 hard row size limit also applies to catalog chapter imports.
        // Unlike new personal lessons, keep old backup chapters above 1.8 MB
        // importable when they still fit the actual 2 MB row ceiling.
        const size=new TextEncoder().encode(data+id+book+level+section+title).length;
        if(size>2000000)throw Error('Глава учебника превышает предел базы данных (2 МБ). Разделите эту главу; подборка не изменена.');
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
  const source = await db.prepare('SELECT data,title,level,book,section FROM book_lessons WHERE id=?').bind(match[1]).first();
  if (!source) return respond({error:'Урок не найден'},404);
  const stored = JSON.parse(source.data);
  // Early/imported book rows may keep metadata only in the catalog columns.
  // Complete missing values in the read/copy result, never in the stored
  // chapter. In particular, retain any explicitly authored metadata.
  const lesson = {
    ...stored,
    title: stored.title ?? source.title,
    level: stored.level ?? source.level,
    topic: stored.topic ?? source.section,
    folder_name: stored.folder_name ?? (source.book + ' / ' + source.section),
  };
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
