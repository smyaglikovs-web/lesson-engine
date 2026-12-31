import {layoutWarnings} from '../../lessonLayout.js';
import { prepareLesson } from '../../lessonInput.js';
import React, { useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, CopyPlus, Play, Pencil, Upload } from 'lucide-react';
import { apiFetch } from '../utils/api.js';
import { useFeedback } from './ui/FeedbackProvider.jsx';
import { LessonPreview } from './LessonPreview.jsx';

const colors = ['#414894','#006960','#94432e','#35355d'];
const fetchBooks = () => apiFetch('/api/books');

export function BookShelf({ isMaster, onOpenLesson, onReloadLessons, onEditLesson }) {
  const {toast, confirm} = useFeedback();
  const [rows,setRows] = useState(null);
  const [book,setBook] = useState('');
  const [preview,setPreview] = useState(null);
  const [busy,setBusy] = useState('');
  const [error,setError] = useState('');
  useEffect(() => {
    let live = true;
    fetchBooks().then(data => { if (live) setRows(data); })
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, []);

  async function upload(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      setBusy('Проверка файла…');
      if (file.size>25*1024*1024) throw Error('Размер файла превышает 25 МБ');
      const raw = /\.zip$/i.test(file.name)
        ? await (await import('../../bookArchive.js')).readBookArchive(new Uint8Array(await file.arrayBuffer()),file.name,rows || [])
        : JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
      const entries = Array.isArray(raw) ? raw : raw.lessons;
      if (!Array.isArray(entries) || !entries.length) throw Error('Нужен массив уроков');
      const corrections = !!entries[0]?.before;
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
          return {...row,pages:lesson.pages,before:corrections ? entry.before : undefined};
        } catch(e) { throw Error('Урок '+(i+1)+'. '+e.message); }
      });
      if (new Set(items.map(l => l.id)).size !== items.length) throw Error('Повторяются ID уроков');
      if (!await confirm({title:corrections ? 'Исправления учебников' : 'Загрузка учебников',
        message:(issues.length ? 'Проверьте разметку таблиц в уроках ('+issues.length+'). '+issues.slice(0,5).join(', ')+'. Исходный текст сохранится. ' : '') +
          (corrections ? 'Обновить общие уроки ('+items.length+') только при совпадении с исходной версией? Личные копии не изменятся.' :
          'Добавить уроки в общую библиотеку преподавателей (' + items.length + ')? Существующие уроки останутся без изменений.'), confirmText:'Загрузить'})) return;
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
        const original = prepareLesson(await apiFetch(url));
        return await onEditLesson(null,{...original,title:original.title+' · Копия'});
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
  return <section className="space-y-4">
    <div className="flex items-center flex-wrap gap-3">
      {book && <button className="tool" onClick={() => setBook('')}><ArrowLeft size={16}/>К учебникам</button>}
      <h2 className="font-bold text-lg">{book || (rows && 'Уроков в учебниках · ' + rows.length)}</h2>
      {busy && <span role="status" className="text-sm">{busy}</span>}
      {isMaster && !book && <label className="tool ml-auto focus-within:ring-2">
        <Upload size={16}/>Загрузить подборку<small>JSON / ZIP</small>
        <input type="file" className="sr-only" accept=".json,.zip" onChange={upload} disabled={!!busy}/>
      </label>}
    </div>
    {error && <p role="alert" className="text-rose-700">{error}</p>}
    {!error && !rows && <p>Загрузка…</p>}
    {rows?.length === 0 && <p>Здесь появятся учебники после загрузки владельцем.</p>}
    {book && <p className="text-sm text-slate-600">Нажмите название для просмотра. Карандаш открывает вашу копию. Кнопка «Новая копия» создаёт черновик из актуального учебника.</p>}
    <div className={book ? 'space-y-2' : 'grid sm:grid-cols-2 lg:grid-cols-4 gap-5'}>
      {[...groups].map(([key,items],i) => book ?
        <details key={key} className="bg-white rounded-xl border border-slate-200 group">
          <summary className="cursor-pointer flex items-center gap-3 p-4 font-semibold">
            <ChevronRight className="group-open:rotate-90 shrink-0 text-indigo-600" size={18}/>{key}
            <span className="ml-auto text-sm text-slate-500">{items.length}</span>
          </summary>
          {items.map(row => <div key={row.id} className="border-t flex gap-2 items-center p-3 sm:px-5">
            <button className="flex-1 text-left hover:text-indigo-700 text-sm sm:text-base" onClick={() => open(row,'preview')}>{row.pos}. {row.title}</button>
            <button className="tool" disabled={!!busy} title="Новая копия" aria-label={'Новая копия '+row.title} onClick={() => open(row,'fresh')}><CopyPlus size={17}/></button>
            <button className="tool" disabled={!!busy} title="Редактировать личную копию" onClick={() => open(row,'copy')}><Pencil size={17}/></button>
            <button className="lib-primary" disabled={!!busy} aria-label={'Провести урок '+row.title} onClick={() => open(row,'launch')}><Play size={16}/><span className="hidden sm:inline">Провести</span></button>
          </div>)}
        </details> :
        <button key={key} onClick={() => setBook(key)} style={{backgroundColor:colors[i%colors.length]}}
          className="book-cover text-left rounded-2xl p-6 pl-8 text-white relative overflow-hidden flex flex-col gap-7 min-h-60 hover:brightness-110 transition">
          <span className="text-sm font-bold tracking-wider">{items[0].level}</span>
          <span className="text-2xl font-bold tracking-tight leading-tight">{key.split(' · ')[0]}
            <span className="block text-lg font-medium mt-1">{key.split(' · ')[1]}</span>
          </span>
          <span className="mt-auto text-sm">Разделов {new Set(items.map(x => x.unit)).size} · Уроков {items.length}</span>
        </button>)}
    </div>
    {preview && <LessonPreview lesson={preview} onClose={() => setPreview(null)}/>}
  </section>;
}
