import { BookShelf } from './BookShelf.jsx';
import { LessonPreview } from './LessonPreview.jsx';
import React, { useState, useEffect, useRef } from 'react';
import {
  Plus, Upload, Search, Folder, FolderPlus, Printer, Download,
  Pencil, BarChart2, Trash2, Play, Link2, BookOpen, MoreHorizontal, Eye
} from 'lucide-react';
import { LessonCardSkeleton } from './ui/Skeleton.jsx';
import { PrintWorksheetModal } from './PrintWorksheetModal.jsx';
import { apiFetch } from '../utils/api.js';
import { useFeedback } from './ui/FeedbackProvider.jsx';

function createdLabel(value) {
  const date = new Date(String(value).replace(' ', 'T').replace(/(T\d\d:\d\d:\d\d)$/, '$1Z'));
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
}

export const LibraryView = ({
  lessons = [],
  loading,
  isMaster = false,
  onOpenLesson,
  onCreateNew,
  onDeleteLesson,
  onViewSubmissions,
  onEditLesson,
  onReloadLessons
}) => {
  const { toast, prompt } = useFeedback();
  const fileInputRef = useRef(null);
  const [folders, setFolders] = useState([]);
  const [activeFolder, setActiveFolder] = useState('');
  const [filterLevel, setFilterLevel] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [printLesson, setPrintLesson] = useState(null);
  const [scope, setScope] = useState('all');
  const [preview, setPreview] = useState(null);
  async function showPreview(id) {
    try { setPreview(await apiFetch('/api/lessons/' + id)); }
    catch (e) { toast.error(e.message); }
  }

  const folderNames = [...new Set([
    ...folders.map(f => f.name), ...lessons.map(l => l.folder_name)
  ].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));

  const fetchFolders = async () => {
    try {
      const data = await apiFetch('/api/folders');
      setFolders(Array.isArray(data) ? data : []);
    } catch {}
  };

  useEffect(() => {
    fetchFolders();
  }, []);

  const handleAddFolder = async () => {
    const name = await prompt({
      title: 'Новая папка',
      message: 'Сгруппируйте уроки по группам или курсам (например: B2 Speaking Group).',
      placeholder: 'Название папки...',
      confirmText: 'Создать папку'
    });
    if (!name?.trim()) return;

    try {
      await apiFetch('/api/folders', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim() })
      });
      toast.success(`Папка «${name.trim()}» создана`);
      fetchFolders();
      setActiveFolder(name.trim());
    } catch (e) {
      toast.error(e.message || 'Не удалось создать папку');
    }
  };

  const filteredLessons = lessons.filter(l => {
    if (scope === 'my' && l.teacher_id && l.teacher_id !== 'master_owner') return false;
    const matchFolder = !activeFolder || l.folder_name === activeFolder;
    const matchLevel = !filterLevel || l.level === filterLevel;
    const q = searchQuery.toLowerCase().trim();
    const matchSearch = !q ||
      (l.title && l.title.toLowerCase().includes(q)) ||
      (l.topic && l.topic.toLowerCase().includes(q)) ||
      (l.description && l.description.toLowerCase().includes(q));

    return matchFolder && matchLevel && matchSearch;
  });


  const handleExportLesson = async (lessonSummary, e) => {
    e.stopPropagation();
    try {
      const fullLessonData = await apiFetch(`/api/lessons/${lessonSummary.id}`);
      const jsonString = `data:text/json;charset=utf-8,${encodeURIComponent(JSON.stringify(fullLessonData, null, 2))}`;
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute('href', jsonString);
      downloadAnchor.setAttribute('download', `${(lessonSummary.title || 'lesson').replace(/[^a-z0-9]/gi, '_').toLowerCase()}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      toast.success('JSON файл скачан');
    } catch (err) {
      toast.error(err.message || 'Ошибка экспорта');
    }
  };

  const handleImportFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const imported = JSON.parse(event.target.result);
        if (Array.isArray(imported)) throw Error('Для подборки откройте «Учебники» → «Загрузить подборку»');
        await apiFetch('/api/lessons', {
          method: 'POST',
          body: JSON.stringify({
            ...imported,
            id: `lesson-${crypto.randomUUID().slice(0, 10)}`,
            title: `${imported.title || 'Lesson'} (Import)`
          })
        });
        toast.success('Урок импортирован в библиотеку!');
        if (onReloadLessons) onReloadLessons();
      } catch (err) {
        toast.error(err.message || 'Неверный формат JSON');
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handleCopyHomeworkLink = async (lessonId) => {
    const url = `${window.location.origin}/?homework=${lessonId}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Ссылка на ДЗ скопирована!');
    } catch {
      toast.info(url);
    }
  };

  return (
    <div className="space-y-6 w-full min-w-0">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">Библиотека уроков</h1>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleImportFile}
            accept=".json"
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-bold rounded-xl text-xs transition cursor-pointer shadow-2xs flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Импорт JSON</span>
          </button>
          <button
            type="button"
            onClick={onCreateNew}
            className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs transition shadow-sm cursor-pointer flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Новый урок</span>
          </button>
        </div>
      </div>

      <div className="space-y-4">
        <div className="flex flex-wrap gap-2 items-center">
          {[['all','Все уроки'], ['books','Учебники'], ...(isMaster ? [['my','Мои личные']] : [])].map(([key,label]) =>
            <button key={key} aria-pressed={scope === key} className="lib-tab"
              onClick={() => { setScope(key); setActiveFolder(''); }}>{label}</button>)}
        </div>
        {scope === 'books' ? <BookShelf {...{isMaster,onOpenLesson,onReloadLessons}}
          onAdded={row => {
            setFilterLevel('');
            setActiveFolder(row.book + ' / ' + row.section);
            setSearchQuery('');
            setScope(isMaster ? 'my' : 'all');
          }}/> : <>
        <div className="flex flex-wrap gap-2 items-center">
          <label className="flex w-full sm:flex-1 min-w-[min(100%,16rem)] items-center gap-2 px-3 bg-white border border-slate-200 rounded-xl focus-within:ring-2 focus-within:ring-indigo-400">
            <Search size={18} className="text-slate-500"/>
            <input type="search" aria-label="Поиск уроков" className="w-full min-w-0 py-3 bg-transparent text-sm outline-none"
              placeholder="Название, тема или описание" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}/>
          </label>
          <select className="lib-filter" aria-label="Уровень" value={filterLevel} onChange={e => setFilterLevel(e.target.value)}>
            <option value="">Все уровни</option>
            {[...new Set(['A1','A2','B1','B2','C1','C2', ...lessons.map(l => l.level).filter(Boolean)])].map(v => <option key={v}>{v}</option>)}
          </select>
          <select className="lib-filter min-w-0 flex-1 sm:flex-none" aria-label="Папка" value={activeFolder} onChange={e => setActiveFolder(e.target.value)}>
            <option value="">Все папки</option>
            {folderNames.map(name => <option key={name}>{name}</option>)}
          </select>
          <button title="Создать папку" onClick={handleAddFolder} className="lib-filter"><FolderPlus size={18}/></button>
        </div>
        <p role="status" className="text-sm text-slate-600">Показано {filteredLessons.length} из {lessons.length} · Папок {folderNames.length}</p>
      {loading ? <div className="grid sm:grid-cols-2 gap-4"><LessonCardSkeleton/><LessonCardSkeleton/></div> :
        !filteredLessons.length ? (
          <div className="text-center rounded-2xl bg-white border p-10 space-y-3">
            <BookOpen className="mx-auto text-indigo-500"/>
            <p>Уроки не найдены</p>
            <button className="text-indigo-700 font-bold" onClick={() => {
              setScope('all'); setFilterLevel(''); setSearchQuery(''); setActiveFolder('');
            }}>Показать все уроки</button>
          </div>
        ) : (
        <div className={'grid md:grid-cols-2 xl:grid-cols-3 gap-4'}>
          {filteredLessons.map(l => {
            return (
              <article key={l.id} className='lesson-panel p-5'>
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-indigo-700 bg-indigo-50 text-xs font-bold rounded-md px-2 py-1">{l.level}</span>
                    {l.folder_name && <button className="truncate text-slate-600 text-xs" onClick={() => setActiveFolder(l.folder_name)}>
                      <Folder className="inline mr-1" size={14}/>{l.folder_name}</button>}
                    <details className="relative ml-auto" name="lesson-tools">
                      <summary className="tool list-none" aria-label={'Действия · '+l.title}><MoreHorizontal size={19}/></summary>
                      <div className="lesson-options" onClick={e => { e.currentTarget.parentElement.open = false; }}>
                        <button onClick={() => onViewSubmissions(l)}><BarChart2/>Результаты ДЗ</button>
                        <button onClick={() => setPrintLesson(l)}><Printer/>Печать A4</button>
                        <button onClick={e => handleExportLesson(l,e)}><Download/>Скачать JSON</button>
                        <button className="text-rose-700" onClick={e => onDeleteLesson(l.id,e)}><Trash2/>Удалить урок</button>
                      </div>
                    </details>
                  </div>
                  <button className="block text-left text-lg font-bold leading-snug hover:text-indigo-700 break-words" onClick={() => showPreview(l.id)}>{l.title}</button>
                  {l.description && !l.description.startsWith('Imported from ') &&
                    <p className="text-sm text-slate-600 line-clamp-2">{l.description}</p>}
                  {l.created_at && <p className="text-xs text-slate-500">{createdLabel(l.created_at)}</p>}
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  <button className="lib-primary mr-auto" onClick={() => {
                    onOpenLesson(l.id);
                  }}><Play size={15}/> Провести урок</button>
                  <button className="tool" title="Предпросмотр" onClick={() => showPreview(l.id)}><Eye size={17}/></button>
                  <button className="tool" title="Редактировать" onClick={() => onEditLesson(l)}><Pencil size={16}/></button>
                  <button className="tool text-indigo-700" title="Скопировать ссылку на ДЗ" onClick={() => handleCopyHomeworkLink(l.id)}><Link2 size={16}/>ДЗ</button>
                </div>
              </article>
            );
          })}
        </div>
      )}
        </>}
      </div>
      {preview && <LessonPreview lesson={preview} onClose={() => setPreview(null)}/>}
      {printLesson && (
        <PrintWorksheetModal lesson={printLesson} onClose={() => setPrintLesson(null)} />
      )}
    </div>
  );
};
