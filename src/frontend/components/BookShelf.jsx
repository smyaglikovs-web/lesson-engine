import {layoutWarnings} from '../../lessonLayout.js';
import { prepareLesson } from '../../lessonInput.js';
import { createBookEditorCopy } from './builder/builderSave.js';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, BookOpen, ChevronRight, CopyPlus, Play, Pencil, Upload, MoreHorizontal, Download, Trash2, RefreshCw, Search } from 'lucide-react';
import { apiFetch } from '../utils/api.js';
import { useFeedback } from './ui/FeedbackProvider.jsx';
import { DeferredView, lazyView } from './ui/DeferredView.jsx';

const LessonPreview = lazyView(() => import('./LessonPreview.jsx'), 'LessonPreview');

const colors = ['#ffe147','#9be26a','#a684ff','#ff927c','#80dce8'];
const manage=(action,book,items,name)=>apiFetch('/api/books/manage/'+action,{
  method:'POST',body:JSON.stringify({book,ids:items.map(r=>r.id),name})
});

async function snapshot(book,items) {
  const result=[];
  for (let i=0;i<items.length;i+=10)
    result.push(...await manage('export',book,items.slice(i,i+10)));
  return result;
}

const fetchBooks = async () => {
  const data = await apiFetch('/api/books');
  if (!Array.isArray(data)) throw Error('Сервер вернул неверный формат списка учебников');
  return data;
};

export function BookShelf({ isMaster, onOpenLesson, onReloadLessons, onEditLesson }) {
  const {toast, confirm, prompt} = useFeedback();
  const [menu,setMenu]=useState('');
  const menuTriggers = useRef({});
  useEffect(()=>{
    if (!menu) return;
    const dismiss=e=>{if (!e.target.closest('[data-book-menu]')) setMenu('');};
    const escape=e=>{if (e.key==='Escape') {setMenu('');menuTriggers.current[menu]?.focus();}};
    document.addEventListener('pointerdown',dismiss);
    document.addEventListener('keydown',escape);
    return ()=>{
      document.removeEventListener('pointerdown',dismiss);
      document.removeEventListener('keydown',escape);
    };
  },[menu]);
  const [rows,setRows] = useState(null);
  const [book,setBook] = useState('');
  const [query,setQuery] = useState('');
  const [attempt,setAttempt] = useState(0);
  const [preview,setPreview] = useState(null);
  const [busy,setBusy] = useState('');
  const [error,setError] = useState('');
  useEffect(() => {
    let live = true;
    setError('');
    fetchBooks().then(data => { if (live) setRows(data); })
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [attempt]);

  async function bookAction(action,key,items) {
    setMenu('');
    setError('');
    try {
      if (action==='export') {
        setBusy('Готовлю копию…');
        const lessons=await snapshot(key,items);
        const file=new Blob([JSON.stringify({lessons})],{type:'application/json'});
        const link=document.createElement('a');
        link.href=URL.createObjectURL(file);
        link.download=key.replace(/[/\\]/g,'-')+'.json';
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),30000);
        return;
      }
      let name;
      if (action==='rename') {
        name=await prompt({title:'Переименовать учебник',defaultValue:key,message:'Название изменится у всех преподавателей.'});
        if (!name || name===key) return;
      } else if (!await confirm({danger:true,title:'Удалить учебник «'+key+'»?',
        message:'Из общей библиотеки всех преподавателей исчезнут уроки ('+items.length+'). Личные копии и результаты учеников сохранятся. Для восстановления понадобится резервная копия или исходный архив.',
        confirmText:'Удалить учебник'})) return;
      setBusy('Обновляю библиотеку…');
      await manage(action,key,items,name);
      setRows(await fetchBooks());
      toast.success(action==='rename'?'Учебник переименован':'Учебник удалён из общей библиотеки');
    } catch (e) {setError(e.message);}
    finally {setBusy('');}
  }

  async function upload(e,target) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setMenu('');
    setError('');
    try {
      setBusy('Проверка файла…');
      if (file.size>25*1024*1024) throw Error('Размер файла превышает 25 МБ');
      if (target && !/\.zip$/i.test(file.name)) throw Error('Выберите ZIP');
      const raw = /\.zip$/i.test(file.name)
        ? await (await import('../../bookArchive.js')).readBookArchive(new Uint8Array(await file.arrayBuffer()),file.name,target ? [] : rows || [])
        : JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
      const plan=target && (await import('../../bookArchive.js')).planBookUpdate(raw,await snapshot(target[0].book,target));
      const entries = plan ? plan.items : Array.isArray(raw) ? raw : raw.lessons;
      if (!Array.isArray(entries) || !entries.length) throw Error('Нужен массив уроков');
      const corrections = !plan && !!entries[0]?.before;
      const issues=[];
      const items = entries.map((entry,i) => {
        const row = corrections ? entry.after : entry;
        try {
          if (!row || !/^[a-z0-9-]{1,80}$/.test(row.id || '') || !row.book || !row.title ||
              !row.section || !row.level || !Number.isInteger(row.unit) || !Number.isInteger(row.pos) ||
              row.unit<1 || row.pos<1 || (corrections && entry.before?.id !== row.id)) throw Error('Проверьте раздел, номер, название и ID');
          const lesson=prepareLesson(row);
          const warnings=layoutWarnings(lesson);
          if (warnings.length) issues.push(row.title+' ('+warnings.join(', ')+')');
          return {...row,pages:lesson.pages,before:plan || corrections ? entry.before : undefined};
        } catch(e) { throw Error('Урок '+(i+1)+'. '+e.message); }
      });
      if (new Set(items.map(l => l.id)).size !== items.length) throw Error('Повторяются ID уроков');
      if (!await confirm({title:plan ? 'Обновить «'+target[0].book+'»?' : corrections ? 'Исправления учебников' : 'Загрузка учебников',
        message:(issues.length ? 'Проверьте разметку таблиц в уроках ('+issues.length+'). '+issues.slice(0,5).join(', ')+'. Исходный текст сохранится. ' : '') +
          (plan ? 'Заменить по разделу и номеру · '+plan.replaced+'. Добавить · '+plan.added+'. Оставить без изменений · '+plan.kept+'. Личные копии сохранятся.' :
          corrections ? 'Обновить общие уроки ('+items.length+') только при совпадении с исходной версией? Личные копии не изменятся.' :
          'Добавить уроки в общую библиотеку преподавателей (' + items.length + ')? Существующие уроки останутся без изменений.'), confirmText:plan?'Обновить':'Загрузить'})) return;
      let changed=0;
      for (let i=0; i<items.length; i+=10) {
        setBusy('Обработано ' + i + ' из ' + items.length);
        const result=await apiFetch('/api/books/import', {method:'POST', body:JSON.stringify(items.slice(i,i+10))});
        changed+=result.changed;
      }
      const updated = await fetchBooks();
      setRows(updated);
      setError('');
      toast.success('Изменено уроков · '+changed+' из '+items.length);
    } catch (e) {
      setError(e.message + '. Можно повторить загрузку без дубликатов.');
    } finally { setBusy(''); }
  }

  async function open(row, action) {
    if (busy) return;
    try {
      setBusy('Открываю урок…');
      const url = '/api/books/' + row.id;
      if (action === 'preview') return setPreview(await apiFetch(url));
      if (action === 'fresh') {
        const original = await apiFetch(url);
        return await onEditLesson(null,createBookEditorCopy(original));
      }
      const {id} = await apiFetch(url + '/copy', {method:'POST'});
      await onReloadLessons();
      if (action === 'launch') await onOpenLesson(id);
      else await onEditLesson({id});
    } catch(e) { toast.error(e.message); }
    finally { setBusy(''); }
  }

  const groups = new Map();
  for (const row of rows || []) {
    if (book && row.book !== book) continue;
    const key = book ? row.section : row.book;
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(row);
  }
  // Search whole book/section names, never individual rows for manage actions:
  // rename/export/delete must retain every lesson in the selected book.
  const visibleGroups = [...groups].filter(([key]) => !query.trim() || key.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <section className="paper-books space-y-4" aria-label="Учебники">
    <div className="paper-books-top">
      <div>
        {book && <button className="paper-back" onClick={() => {setBook('');setQuery('');}}><ArrowLeft size={16}/>К учебникам</button>}
        <h2>{book || 'Полка учебников'}</h2>
        {rows && !book && <p>Учебников {groups.size} · Уроков {rows.length}</p>}
      </div>
      {busy && <span role="status" className="paper-busy">{busy}</span>}
      {isMaster && !book && <label className="paper-primary paper-file-label">
        <Upload size={19}/>Загрузить подборку <small>JSON / ZIP</small>
        <input aria-label="Загрузить подборку JSON или ZIP" type="file" className="sr-only" accept=".json,.zip" onChange={upload} disabled={!!busy}/>
      </label>}
    </div>
    {error && <div role="alert" className="paper-error">{error}{!rows && <button className="paper-primary" onClick={()=>setAttempt(n=>n+1)}>Попробовать ещё раз</button>}</div>}
    {!error && !rows && <p role="status" className="paper-message">Загружаем учебники…</p>}
    {rows?.length === 0 && <p className="paper-message">Здесь появятся учебники после загрузки владельцем.</p>}
    {book && <p className="paper-book-instructions">Нажмите название для просмотра. Карандаш открывает вашу копию. «Новая копия» создаёт черновик из актуального учебника.</p>}
    {groups.size>0 && <label className="library-search paper-book-search"><Search size={18}/><input aria-label={book?'Поиск раздела':'Поиск учебника'} type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder={book?'Название раздела':'Название учебника'} className="w-full min-w-0 py-3 bg-transparent text-sm outline-none"/></label>}
    {groups.size>0&&!visibleGroups.length&&<div className="paper-message"><h3>Ничего не найдено</h3><button className="paper-primary" onClick={()=>setQuery('')}>Сбросить поиск</button></div>}
    <div className={book ? 'paper-chapter-stack' : 'paper-book-grid'}>
      {visibleGroups.map(([key,items],i) => book ?
        <details key={key} className="paper-book-section group">
          <summary className="paper-book-summary">
            <ChevronRight className="group-open:rotate-90 shrink-0 text-indigo-600" size={18}/>{key}
            <span className="ml-auto text-sm text-slate-500">{items.length}</span>
          </summary>
          {items.map(row => <div key={row.id} className="paper-book-row">
            <button className="paper-book-row-title" disabled={!!busy} onClick={() => open(row,'preview')}>{row.pos}. {row.title}</button>
            <button className="tool" disabled={!!busy} title="Новая копия" aria-label={'Новая копия '+row.title} onClick={() => open(row,'fresh')}><CopyPlus size={17}/></button>
            <button className="tool" disabled={!!busy} title="Редактировать личную копию" aria-label={'Редактировать личную копию '+row.title} onClick={() => open(row,'copy')}><Pencil size={17}/></button>
            <button className="lib-primary" disabled={!!busy} aria-label={'Провести урок '+row.title} onClick={() => open(row,'launch')}><Play size={16}/><span className="hidden sm:inline">Провести</span></button>
          </div>)}
        </details> :
        <div key={key} className="relative min-w-0">
        <button onClick={() => {setBook(key);setQuery('');}} style={{backgroundColor:colors[i%colors.length]}}
          className="book-cover paper-book-cover">
          <span className="paper-book-level">{items[0].level}</span>
          <span className="paper-book-art" aria-hidden="true"><BookOpen size={35} strokeWidth={1.6}/><span>abc.</span></span>
          <span className="paper-book-title">{key.split(' · ')[0]}{key.includes(' · ') && <span>{key.split(' · ').slice(1).join(' · ')}</span>}</span>
          <span className="paper-book-count">Разделов {new Set(items.map(x => x.unit)).size} · Уроков {items.length}<ArrowUpRight size={17}/></span>
        </button>
        {isMaster && <div data-book-menu className="absolute top-3 right-3">
          <button type="button" aria-expanded={menu===key} aria-label={'Действия · '+key}
            disabled={!!busy} onClick={()=>setMenu(menu===key?'':key)}
            ref={el=>{menuTriggers.current[key]=el;}} className="paper-book-menu-trigger"><MoreHorizontal size={20}/></button>
          {menu===key && <div className="paper-book-actions-menu">
            <button className="hover:bg-slate-100" onClick={()=>bookAction('rename',key,items)}><Pencil size={16}/>Переименовать</button>
            <label className="cursor-pointer hover:bg-slate-100 focus-within:ring-2"><RefreshCw size={16}/>Обновить из ZIP
              <input type="file" accept=".zip" className="sr-only" onChange={e=>upload(e,items)}/>
            </label>
            <button className="hover:bg-slate-100" onClick={()=>bookAction('export',key,items)}><Download size={16}/>Скачать копию JSON</button>
            <button className="hover:bg-rose-50 text-rose-700" onClick={()=>bookAction('delete',key,items)}><Trash2 size={16}/>Удалить учебник</button>
          </div>}
        </div>}
        </div>)}
    </div>
    {preview && <DeferredView onDismiss={() => setPreview(null)}><LessonPreview lesson={preview} onClose={() => setPreview(null)}/></DeferredView>}
  </section>;
}
