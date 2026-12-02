import React, { useState, useEffect, useRef } from 'react';
import { LessonCardSkeleton } from './ui/Skeleton.jsx';
import { PrintWorksheetModal } from './PrintWorksheetModal.jsx';
import { apiFetch } from '../utils/api.js';
import { useFeedback } from './ui/FeedbackProvider.jsx';

export const LibraryView = ({
  lessons = [],
  loading,
  isMaster = false,
  onOpenLesson,
  onCreateNew,
  onDeleteLesson,
  onViewSubmissions,
  onEditLesson,
  onScopeChange,
  onReloadLessons
}) => {
  const { toast, prompt } = useFeedback();
  const fileInputRef = useRef(null);
  const [folders, setFolders] = useState([]);
  const [activeFolder, setActiveFolder] = useState('');
  const [filterLevel, setFilterLevel] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [printLesson, setPrintLesson] = useState(null);
  const [masterScope, setMasterScope] = useState('all');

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

  const handleScopeToggle = (scope) => {
    setMasterScope(scope);
    if (onScopeChange) onScopeChange(scope);
  };

  const filteredLessons = lessons.filter(l => {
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
          <p className="text-slate-500 text-xs mt-1">Интерактивные учебные модули, печатные листы и запуск онлайн-классов</p>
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
            className="px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-bold rounded-2xl text-xs transition cursor-pointer shadow-2xs"
          >
            📥 Импорт JSON
          </button>
          <button
            type="button"
            onClick={onCreateNew}
            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-2xl text-xs transition shadow-md cursor-pointer"
          >
            + Новый урок
          </button>
        </div>
      </div>

      {/* BENTO STATS STRIP */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs">
          <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">Всего уроков</span>
          <span className="text-xl sm:text-2xl font-extrabold text-slate-900">{lessons.length}</span>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs">
          <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">Папок</span>
          <span className="text-xl sm:text-2xl font-extrabold text-indigo-600">{folders.length}</span>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs">
          <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">Найдено</span>
          <span className="text-xl sm:text-2xl font-extrabold text-emerald-600">{filteredLessons.length}</span>
        </div>
      </div>

      {/* MASTER OWNER SCOPE SELECTOR */}
      {isMaster && (
        <div className="flex items-center gap-2 p-1.5 bg-amber-50 border border-amber-200 rounded-2xl w-fit flex-wrap">
          <span className="text-[11px] font-extrabold text-amber-900 px-2 uppercase tracking-wider">
            👑 Режим Владельца:
          </span>
          <button
            type="button"
            onClick={() => handleScopeToggle('all')}
            className={`px-3 py-1 rounded-xl text-xs font-extrabold transition cursor-pointer ${
              masterScope === 'all' ? 'bg-amber-500 text-white shadow-2xs' : 'text-amber-800 hover:bg-amber-100'
            }`}
          >
            Все уроки платформы
          </button>
          <button
            type="button"
            onClick={() => handleScopeToggle('my')}
            className={`px-3 py-1 rounded-xl text-xs font-extrabold transition cursor-pointer ${
              masterScope === 'my' ? 'bg-amber-500 text-white shadow-2xs' : 'text-amber-800 hover:bg-amber-100'
            }`}
          >
            Мои личные уроки
          </button>
        </div>
      )}

      {/* FOLDER PILLS */}
      <div className="flex gap-2 flex-wrap items-center">
        <button
          type="button"
          onClick={() => setActiveFolder('')}
          className={`px-4 py-1.5 rounded-full text-xs font-bold transition cursor-pointer ${
            activeFolder === ''
              ? 'bg-indigo-600 text-white shadow-2xs'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          Все ({lessons.length})
        </button>

        {folders.map(f => (
          <button
            key={f.id}
            type="button"
            onClick={() => setActiveFolder(f.name)}
            className={`px-4 py-1.5 rounded-full text-xs font-bold transition cursor-pointer ${
              activeFolder === f.name
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            📁 {f.name}
          </button>
        ))}

        <button
          type="button"
          onClick={handleAddFolder}
          className="px-3.5 py-1.5 rounded-full border border-dashed border-slate-300 text-slate-500 hover:border-indigo-400 hover:text-indigo-600 text-xs font-bold transition cursor-pointer"
        >
          + Папка
        </button>
      </div>

      {/* SEARCH & LEVEL FILTER */}
      <div className="flex flex-col sm:flex-row gap-3">
        <select
          value={filterLevel}
          onChange={e => setFilterLevel(e.target.value)}
          className="px-4 py-3 bg-white border border-slate-200 rounded-2xl font-bold text-xs text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer shadow-2xs shrink-0"
        >
          <option value="">Все уровни</option>
          <option>A1</option><option>A2</option><option>B1</option><option>B2</option><option>C1</option><option>C2</option>
        </select>

        <input
          type="text"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="Поиск по названию, теме, грамматике..."
          className="w-full px-4 py-3 bg-white border border-slate-200 focus:border-indigo-600 rounded-2xl text-xs font-medium text-slate-900 outline-none shadow-2xs"
        />
      </div>

      {/* LESSONS GRID */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <LessonCardSkeleton />
          <LessonCardSkeleton />
          <LessonCardSkeleton />
          <LessonCardSkeleton />
        </div>
      ) : filteredLessons.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-3">
          <span className="text-4xl block">📚</span>
          <p className="font-extrabold text-slate-700">Уроки не найдены</p>
          <p className="text-slate-400 text-xs">Попробуйте изменить фильтры поиска или создайте новый урок.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filteredLessons.map(l => (
            <div
              key={l.id}
              className="bg-white p-6 rounded-3xl border border-slate-200/90 shadow-xs hover:shadow-soft hover:border-indigo-200 transition duration-200 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-3">
                <div className="flex justify-between items-center gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="px-3 py-1 bg-indigo-50 text-indigo-700 font-extrabold text-[11px] rounded-full uppercase tracking-wider">
                      {l.level || 'B1'}
                    </span>
                    {l.folder_name && (
                      <span className="px-2.5 py-1 bg-slate-100 text-slate-600 font-bold text-[10px] rounded-full">
                        📁 {l.folder_name}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setPrintLesson(l)}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl cursor-pointer transition"
                      title="Распечатать A4"
                    >
                      🖨️
                    </button>
                    <button
                      type="button"
                      onClick={e => handleExportLesson(l, e)}
                      className="px-2.5 py-1 text-slate-500 hover:text-slate-900 text-xs font-bold cursor-pointer"
                      title="Скачать JSON"
                    >
                      💾
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditLesson(l)}
                      className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl cursor-pointer"
                    >
                      ✏️ Правка
                    </button>
                    <button
                      type="button"
                      onClick={() => onViewSubmissions(l)}
                      className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-xl cursor-pointer"
                    >
                      📊 ДЗ
                    </button>
                    <button
                      type="button"
                      onClick={e => onDeleteLesson(l.id, e)}
                      className="p-1 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                      title="Удалить урок"
                    >
                      🗑️
                    </button>
                  </div>
                </div>

                <div>
                  <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 leading-snug">{l.title}</h3>
                  <p className="text-slate-500 text-xs mt-1.5 line-clamp-2 leading-relaxed">{l.description}</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onOpenLesson(l.id)}
                  className="py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-2xl text-xs transition shadow-xs cursor-pointer"
                >
                  Провести урок ➔
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyHomeworkLink(l.id)}
                  className="py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-2xl text-xs transition cursor-pointer"
                >
                  Ссылка на ДЗ 🏠
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {printLesson && (
        <PrintWorksheetModal lesson={printLesson} onClose={() => setPrintLesson(null)} />
      )}
    </div>
  );
};
