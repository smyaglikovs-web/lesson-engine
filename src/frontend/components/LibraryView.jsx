import { prepareLesson } from '../../lessonInput.js';
import React, { useState, useEffect, useRef, useMemo, memo } from 'react';
import {
  ArrowUpRight, Plus, Upload, Search, Folder, FolderPlus, Printer, Download, Grid2X2, List,
  Pencil, BarChart2, Trash2, Play, Link2, BookOpen, MoreHorizontal, Eye, Send
} from 'lucide-react';
import { LessonCardSkeleton } from './ui/Skeleton.jsx';
import { apiFetch } from '../utils/api.js';
import { useFeedback } from './ui/FeedbackProvider.jsx';
import { DeferredView, lazyView } from './ui/DeferredView.jsx';
import { SendLessonDialog } from './ManagedStudents.jsx';

const BookShelf = lazyView(() => import('./BookShelf.jsx'), 'BookShelf');
const LessonPreview = lazyView(() => import('./LessonPreview.jsx'), 'LessonPreview');
const PrintWorksheetModal = lazyView(() => import('./PrintWorksheetModal.jsx'), 'PrintWorksheetModal');

function createdLabel(value) {
  const date = new Date(String(value).replace(' ', 'T').replace(/(T\d\d:\d\d:\d\d)$/, '$1Z'));
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
}

// Decorative, original vector covers. Topic matching influences art, not lesson metadata.
const coverKinds = ['chat', 'world', 'words', 'puzzle', 'sound'];
function lessonCover(lesson) {
  const subject = [lesson.title, lesson.topic, lesson.folder_name].filter(Boolean).join(' ').toLowerCase();
  if (/travel|airport|city|world|london|путешеств|город|аэропорт|viaj|ciudad/.test(subject)) return 'world';
  if (/vocab|word|lexic|слова|лексик|словар|vocabulario/.test(subject)) return 'words';
  if (/grammar|tense|verb|граммат|времена|глагол|gramática/.test(subject)) return 'puzzle';
  if (/audio|listen|music|phon|аудир|произнош|звук|escuch/.test(subject)) return 'sound';
  if (/speak|convers|dialog|chat|разговор|диалог|говорен|кафе|debate|дискус/.test(subject)) return 'chat';
  const seed = String(lesson.id || lesson.title || 'lesson');
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return coverKinds[hash % coverKinds.length];
}

// Scrapbook cut-paper art, drawn with layered irregular silhouettes and original vector marks.
function CollagePage({ children, x = 0, y = 0, rotate = 0, fill = '#FFF9E8' }) {
  const shape = 'M3 4 22 2 41 4 60 1 81 4 101 2 127 4 130 18 128 37 131 55 129 74 111 75 94 79 74 76 56 80 37 77 19 80 2 77 4 61 1 43 4 24Z';
  return <g transform={`translate(${x} ${y}) rotate(${rotate} 66 40)`}>
    <path d={shape} transform="translate(2 5)" fill="#171B30" opacity=".34"/>
    <path d={shape} fill={fill} stroke="#171B30" strokeWidth="1.4" strokeLinejoin="round"/>
    {children}
  </g>;
}
function Tape({ x, y, rotate = 0, fill = '#FFE147' }) {
  return <g transform={`translate(${x} ${y}) rotate(${rotate} 20 6)`}>
    <path d="M0 1 8 2 15 0 23 2 31 1 40 0 39 5 41 11 33 13 25 11 17 13 9 11 0 12 2 6Z" fill={fill} opacity=".94"/>
    <path d="M4 6 34 5m-23 4 25-1" stroke="#171B30" strokeWidth=".5" opacity=".3"/>
  </g>;
}

const CoverGraphic = memo(function CoverGraphic({ kind }) {
  return <svg className="lesson-cover-svg" viewBox="0 0 300 130" preserveAspectRatio="xMidYMid slice" fill="none" focusable="false" aria-hidden="true">
    {/* Torn strip of printed paper and asymmetric small cut-outs give every cover texture. */}
    <path d="M-5 92 15 85 34 89 53 83 75 90 91 85 107 92 132 86 149 93 164 87 189 94 210 88 229 94 251 88 271 96 305 88V133H-5Z" fill="#FFF9E8" opacity=".96"/>
    <path d="M-4 101H306M-4 110H306M-4 119H306" stroke="#171B30" strokeWidth=".6" opacity=".22" strokeDasharray="18 3 6 2 11 4"/>
    <g stroke="#171B30" strokeWidth="1.15" opacity=".59" strokeLinecap="round">
      <path d="M28 52v14m-7-7h14m229 12v18m-9-9h18M52 32l10 3m-7-12 9 4m159 80 14-9"/>
      <path d="M17 81q13-8 26-4M271 22q10 3 15 12" strokeDasharray="2 4"/>
    </g>
    {kind === 'world' ? <>
      <CollagePage x={83} y={16} rotate={-10}>
        <path d="M12 12h106v53H12Z" fill="#9BE26A" stroke="#171B30" strokeWidth="1.3"/>
        <circle cx="65" cy="38" r="24" fill="#2338DB" stroke="#171B30" strokeWidth="1.6"/>
        <path d="M41 38h48M65 14q-32 24 0 48m0-48q32 24 0 48M45 25q20 11 40 0M45 51q20-11 40 0" stroke="#FFF9E8" strokeWidth="1.4"/>
        <path d="M20 70h56" stroke="#171B30" strokeWidth="1.3" strokeLinecap="round"/>
      </CollagePage>
      <Tape x={98} y={9} rotate={-10} fill="#FF543F"/>
      <g transform="rotate(12 205 72)">
        <path d="m174 35 71 8-7 61-69-8z" fill="#171B30" opacity=".26" transform="translate(2 4)"/>
        <path d="m174 35 71 8-7 61-69-8z" fill="#FFE147" stroke="#171B30" strokeWidth="1.6"/>
        <path d="m181 53 47 20-21 7-7 12-4-12z" fill="#FF543F" stroke="#171B30" strokeWidth="1.6" strokeLinejoin="round"/>
        <path d="m183 88 10 2m25 8 11 1" stroke="#171B30" strokeWidth="1.2" strokeDasharray="3 2"/>
      </g>
      <path d="M58 93q-10 14 29 18m0 0-5-7m5 7-8 4" stroke="#171B30" strokeWidth="1.7" strokeLinecap="round"/>
    </> : kind === 'words' ? <>
      <CollagePage x={76} y={13} rotate={-12}>
        <path d="M12 61h100M12 66h65M12 16h27" stroke="#171B30" strokeWidth=".9" opacity=".5"/>
        <text x="64" y="53" fontSize="39" fontFamily="Georgia,serif" fontWeight="bold" textAnchor="middle" fill="#2338DB">Aa</text>
      </CollagePage>
      <Tape x={82} y={7} rotate={-12} fill="#FFE147"/>
      <g transform="rotate(8 209 77)"><path d="M179 39 241 42 238 115 178 112Z" fill="#171B30" transform="translate(2 3)"/><path d="M179 39 241 42 238 115 178 112Z" fill="#FF543F" stroke="#171B30" strokeWidth="1.4"/>
        <text x="209" y="84" fontSize="37" fontFamily="Georgia,serif" fontWeight="700" textAnchor="middle" fill="#171B30">ñ</text><path d="M186 96q20 4 46 0" stroke="#FFF9E8" strokeWidth="3" strokeLinecap="round"/></g>
      <path d="m62 78 4 10 10 4-10 4-4 10-4-10-10-4 10-4Z" fill="#FFE147" stroke="#171B30" strokeWidth="1.4"/>
    </> : kind === 'puzzle' ? <>
      <CollagePage x={83} y={15} rotate={-6} fill="#FFF9E8">
        <path d="M13 18h103M13 37h103M13 56h103" stroke="#2338DB" strokeWidth=".9" opacity=".5"/>
        <path d="M16 13v63" stroke="#FF543F" strokeWidth="1.5" opacity=".75"/>
        <g transform="rotate(-3 56 21)"><rect x="27" y="9" width="72" height="22" rx="1" fill="#FFE147"/><text x="63" y="24" textAnchor="middle" fill="#171B30" fontFamily="Georgia,serif" fontSize="13" fontWeight="700">was</text></g>
        <g transform="rotate(3 74 42)"><rect x="42" y="32" width="68" height="23" rx="1" fill="#A684FF"/><text x="76" y="48" textAnchor="middle" fill="#171B30" fontFamily="Georgia,serif" fontSize="13" fontWeight="700">is</text></g>
      </CollagePage>
      <Tape x={86} y={10} rotate={-12} fill="#9BE26A"/>
      <g transform="rotate(12 210 76)">
        <path d="M171 50 238 43 245 105 177 112Z" fill="#171B30" transform="translate(2 4)"/><path d="M171 50 238 43 245 105 177 112Z" fill="#9BE26A" stroke="#171B30" strokeWidth="1.5"/>
        <path d="m188 78 13 11 24-29" stroke="#2338DB" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M187 97h42" stroke="#171B30" strokeWidth="1.4" strokeDasharray="4 2"/>
      </g>
    </> : kind === 'sound' ? <>
      <CollagePage x={84} y={20} rotate={-9}>
        <path d="M13 12h106v55H13Z" fill="#A684FF" stroke="#171B30" strokeWidth="1.2"/>
        <path d="M37 40h8l6-14 8 27 9-36 8 43 8-34 7 19 6-5h10" stroke="#FFF9E8" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M20 73h55" stroke="#171B30" strokeWidth="1.2"/>
      </CollagePage>
      <Tape x={92} y={10} rotate={-14} fill="#FFE147"/>
      <g transform="rotate(9 209 78)">
        <path d="M177 53 240 50 244 111 179 115Z" fill="#171B30" transform="translate(2 4)"/><path d="M177 53 240 50 244 111 179 115Z" fill="#FFE147" stroke="#171B30" strokeWidth="1.2"/>
        <path d="M192 83v-9a17 17 0 0 1 34 0v9m-35-1h5v15h-5a5 5 0 0 1-5-5v-5a5 5 0 0 1 5-5m35 0h-5v15h5a5 5 0 0 0 5-5v-5a5 5 0 0 0-5-5" stroke="#2338DB" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"/>
      </g>
    </> : <>
      <CollagePage x={77} y={15} rotate={-8}>
        <path d="M11 12h108v53H11Z" fill="#9BE26A" opacity=".8"/>
        <path d="M14 15h100M14 62h55" stroke="#171B30" strokeWidth=".9" strokeDasharray="9 3"/>
        <path d="M19 21h89a7 7 0 017 7v17a7 7 0 01-7 7H49l-19 10V52h-11a7 7 0 01-7-7V28a7 7 0 017-7Z" fill="#2338DB" stroke="#171B30" strokeWidth="1.3"/>
        <text x="65" y="42" fontSize="17" fontWeight="800" textAnchor="middle" fill="white">hello!</text>
      </CollagePage>
      <Tape x={88} y={11} rotate={-12} fill="#FFE147"/>
      <g transform="rotate(9 207 80)">
        <path d="M169 55 242 52 245 100 219 101 209 115 200 102 171 105Z" fill="#171B30" transform="translate(2 4)"/><path d="M169 55 242 52 245 100 219 101 209 115 200 102 171 105Z" fill="#FF543F" stroke="#171B30" strokeWidth="1.4" strokeLinejoin="round"/>
        <path d="M181 70h50m-43 10h34m-39 9h43" stroke="#171B30" strokeWidth="2.4" strokeLinecap="round"/>
      </g>
      <path d="m61 75 4 9 10 3-10 4-4 10-4-10-9-4 9-3Z" fill="#FFE147" stroke="#171B30" strokeWidth="1.4"/>
    </>}
  </svg>;
});

function CreateArt() {
  return <svg className="library-create-art" viewBox="0 0 300 225" fill="none" aria-hidden="true">
    {/* Big torn graph-paper backing. Repeated rules are print, not functional UI. */}
    <path d="M54 26 88 19 115 23 143 16 180 19 209 12 240 18 252 63 247 93 259 123 248 163 252 190 222 201 185 198 157 205 125 198 96 207 63 201 47 172 52 140 41 105 48 68Z" fill="#171B30" opacity=".55" transform="translate(4 7)"/>
    <path d="M54 26 88 19 115 23 143 16 180 19 209 12 240 18 252 63 247 93 259 123 248 163 252 190 222 201 185 198 157 205 125 198 96 207 63 201 47 172 52 140 41 105 48 68Z" fill="#FFF9E8" stroke="#171B30" strokeWidth="1.7" strokeLinejoin="round"/>
    <path d="M63 44h171M63 64h175M63 84h177M60 104h180M60 124h177M60 144h177M65 164h169M68 184h166M83 31v161M103 29v161M123 30v159M143 28v163M163 28v163M183 29v162M203 29v161M223 31v159" stroke="#2338DB" strokeWidth=".65" opacity=".25"/>
    <g transform="rotate(-13 110 101)">
      <path d="M34 37 58 34 79 38 106 34 133 36 171 33 177 60 173 87 177 115 174 145 179 164 147 169 123 164 98 168 73 164 36 169 32 139 35 109 30 80Z" fill="#171B30" transform="translate(3 6)"/>
      <path d="M34 37 58 34 79 38 106 34 133 36 171 33 177 60 173 87 177 115 174 145 179 164 147 169 123 164 98 168 73 164 36 169 32 139 35 109 30 80Z" fill="#FFE147" stroke="#171B30" strokeWidth="1.7" strokeLinejoin="round"/>
      <path d="M45 55h40v42H45z" fill="#2338DB" stroke="#171B30" strokeWidth="1.3"/>
      <path d="M56 77h18m-9-9v18" stroke="white" strokeWidth="3" strokeLinecap="round"/>
      <text x="126" y="74" textAnchor="middle" fill="#171B30" fontFamily="Georgia,serif" fontSize="18" fontStyle="italic" fontWeight="700">abc.</text>
      <path d="M96 83 154 84M46 111q53-2 111 0M46 125h97" stroke="#171B30" strokeWidth="2.2" strokeLinecap="round"/>
      <path d="M47 140q45-4 92 0" stroke="#FF543F" strokeWidth="4" strokeLinecap="round"/>
      <path d="M153 141 159 131 162 142 175 145 163 151 161 164 154 152 142 150Z" fill="#9BE26A" stroke="#171B30" strokeWidth="1.3"/>
    </g>
    <Tape x={44} y={24} rotate={-17} fill="#FF543F"/>
    <g transform="rotate(11 215 145)">
      <path d="M153 99 180 96 201 100 223 97 253 99 256 120 253 144 258 169 228 173 210 191 207 173 181 174 157 170Z" fill="#171B30" transform="translate(3 5)"/>
      <path d="M153 99 180 96 201 100 223 97 253 99 256 120 253 144 258 169 228 173 210 191 207 173 181 174 157 170Z" fill="#FF543F" stroke="#171B30" strokeWidth="1.8" strokeLinejoin="round"/>
      <text x="207" y="144" fill="#171B30" fontFamily="Georgia,serif" fontSize="35" fontWeight="800" textAnchor="middle">Aa</text>
      <path d="M178 151q29 8 55-1" stroke="#FFF9E8" strokeWidth="4.3" strokeLinecap="round"/>
    </g>
    <Tape x={194} y={83} rotate={11} fill="#9BE26A"/>
    <g transform="rotate(-12 249 60)"><path d="m249 28 8 19 22-4-9 20 18 13-21 4-4 21-15-16-18 10 2-23-20-10 21-7Z" fill="#171B30" opacity=".45" transform="translate(2 3)"/>
      <path d="m249 28 8 19 22-4-9 20 18 13-21 4-4 21-15-16-18 10 2-23-20-10 21-7Z" fill="#9BE26A" stroke="#171B30" strokeWidth="1.7" strokeLinejoin="round"/><text x="250" y="73" fontWeight="800" fontSize="20" textAnchor="middle" fill="#171B30">!</text></g>
    <path d="M14 121q-11 39 28 56m0 0-11-2m11 2-6-10M272 15l4-9m4 15 8-4M17 27l16 7m-6-17 11 12" stroke="#FFF9E8" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}

export const LibraryView = ({
  lessons = [],
  loading,
  loadError = false,
  isMaster = false,
  telegramEnabled = false,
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
  const [layout, setLayout] = useState('cards');
  const [preview, setPreview] = useState(null);
  const [sendLesson,setSendLesson]=useState(null);
  async function showPreview(id) {
    try { setPreview(await apiFetch('/api/lessons/' + id)); }
    catch (e) { toast.error(e.message); }
  }

  const folderNames = useMemo(() => [...new Set([
    ...folders.map(f => f.name), ...lessons.map(l => l.folder_name)
  ].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru')), [folders, lessons]);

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

  const filteredLessons = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return lessons.filter(l => {
      if (scope === 'my' && l.teacher_id && l.teacher_id !== 'master_owner') return false;
      const matchFolder = !activeFolder || l.folder_name === activeFolder;
      const matchLevel = !filterLevel || l.level === filterLevel;
      const matchSearch = !q ||
        (l.title && l.title.toLowerCase().includes(q)) ||
        (l.topic && l.topic.toLowerCase().includes(q)) ||
        (l.description && l.description.toLowerCase().includes(q));

      return matchFolder && matchLevel && matchSearch;
    });
  }, [lessons, scope, activeFolder, filterLevel, searchQuery]);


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

  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const raw = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
      if (Array.isArray(raw) && raw[0]?.pages) throw Error('Для подборки откройте «Учебники» → «Загрузить подборку»');
      const lesson = prepareLesson(raw);
      lesson.title ||= file.name.replace(/\.json$/i,'');
      await onEditLesson(null,lesson);
    } catch(err) {
      toast.error(err instanceof SyntaxError ? 'Ошибка синтаксиса JSON' : err.message);
    }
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
    <div className="library-studio w-full min-w-0">
      <div className="library-heading">
        <div>
          <p className="library-kicker"><span aria-hidden="true"/> Рабочая студия <span aria-hidden="true">/</span> Материалы</p>
          <h1>Библиотека <em>уроков</em><span aria-hidden="true">.</span></h1>
          <p>Ваши материалы для живых занятий, домашней работы и практики.</p>
        </div>
        {!loading && !loadError && <div className="library-totals" aria-label="Состав библиотеки">
          <div><strong>{lessons.length}</strong><span>уроков</span></div>
          <div><strong>{folderNames.length}</strong><span>папок</span></div>
        </div>}
      </div>
      <div className="library-bento">
        <div className="library-create" role="group" aria-label="Конструктор урока">
          <div className="library-create-copy">
            <span className="library-create-tag"><span aria-hidden="true">✦</span> Конструктор</span>
            <h2>Соберите<br/><em>новый урок.</em></h2>
            <p>Карточки, задания, медиа и AI-помощник.</p>
            <button type="button" className="library-main-action" onClick={onCreateNew}><Plus size={19}/> Новый урок <ArrowUpRight size={17}/></button>
          </div>
          <CreateArt/>
        </div>
        <div className="library-shortcuts">
          <button type="button" className="library-quick library-quick--books" onClick={() => { setScope('books'); setActiveFolder(''); }}>
            <span className="library-quick-icon"><BookOpen size={24} strokeWidth={2}/></span><span><strong>Учебники</strong><small>Коллекции и подборки</small></span><ArrowUpRight size={19}/>
          </button>
          <input ref={fileInputRef} type="file" accept=".json" className="hidden" onChange={handleImportFile} />
          <button type="button" className="library-quick library-quick--import" onClick={() => fileInputRef.current?.click()}>
            <span className="library-quick-icon"><Upload size={23} strokeWidth={2}/></span><span><strong>Импорт JSON</strong><small>Готовый урок из файла</small></span><ArrowUpRight size={19}/>
          </button>
        </div>
      </div>

      <section aria-label="Коллекция материалов" className="library-collection">
        <div className="library-collection-top">
          <div role="group" aria-label="Раздел библиотеки" className="library-tabs">
            {[['all','Все уроки'], ['books','Учебники'], ...(isMaster ? [['my','Мои личные']] : [])].map(([key,label]) =>
              <button key={key} type="button" aria-pressed={scope === key} className="lib-tab"
                onClick={() => { setScope(key); setActiveFolder(''); }}>{label}</button>)}
          </div>
          {scope !== 'books' && <div role="group" className="library-layout-control" aria-label="Вид библиотеки">
            <button type="button" aria-pressed={layout === 'cards'} className="tool" aria-label="Карточки" title="Карточки" onClick={() => setLayout('cards')}><Grid2X2 size={18}/></button>
            <button type="button" aria-pressed={layout === 'list'} className="tool" aria-label="Список" title="Список" onClick={() => setLayout('list')}><List size={20}/></button>
          </div>}
        </div>
        {scope === 'books' ? <DeferredView><BookShelf {...{isMaster,onOpenLesson,onReloadLessons,onEditLesson}}/></DeferredView> : <>
        <div className="library-filter-row">
          <label className="library-search">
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
          <button aria-label="Создать папку" title="Создать папку" onClick={handleAddFolder} className="lib-filter"><FolderPlus size={18}/></button>
        </div>
        <div className="library-results">
          <p role="status" className="text-sm text-slate-600">{loading ? 'Загрузка уроков…' : loadError ? 'Библиотека не обновилась' : <>Показано <strong>{filteredLessons.length}</strong> из {lessons.length} · Папок {folderNames.length}</>}</p>
          {(filterLevel || activeFolder || searchQuery) && <button className="studio-text-action" onClick={() => { setFilterLevel(''); setSearchQuery(''); setActiveFolder(''); }}>Сбросить фильтры</button>}
        </div>
        {loadError && !loading && <div role="alert" className="studio-alert">Не удалось загрузить список уроков. <button onClick={onReloadLessons}>Попробовать ещё раз</button></div>}
      {loading ? <div className="grid sm:grid-cols-2 gap-4"><LessonCardSkeleton/><LessonCardSkeleton/></div> :
        !filteredLessons.length ? (loadError ? null :
          <div className="studio-empty">
            <BookOpen size={24} className="text-indigo-600" aria-hidden="true"/>
            <h2>{lessons.length || activeFolder || searchQuery || filterLevel ? 'Уроки не найдены' : 'Здесь будет ваша библиотека'}</h2>
            <p>{lessons.length || activeFolder || searchQuery || filterLevel ? 'Попробуйте другое название, уровень или папку.' : 'Создайте первый урок в конструкторе или импортируйте готовый JSON.'}</p>
            {(lessons.length || activeFolder || searchQuery || filterLevel) ? <button className="studio-text-action" onClick={() => {
              setScope('all'); setFilterLevel(''); setSearchQuery(''); setActiveFolder('');
            }}>Показать все уроки</button> : <button className="lib-primary" onClick={onCreateNew}><Plus size={16}/>Создать урок</button>}
          </div>
        ) : (
        <div className="library-grid" data-layout={layout}>
          {filteredLessons.map(l => {
            const cover = lessonCover(l);
            return (
              <article key={l.id} className="lesson-panel library-lesson" data-band={String(l.level || '').trim().charAt(0).toUpperCase()}>
                <button className="library-lesson-cover" onClick={() => showPreview(l.id)} aria-label={"Открыть предпросмотр · " + l.title} data-graphic={cover}>
                  <span className="library-cover-kicker" aria-hidden="true">LESSON / STUDIO</span><CoverGraphic kind={cover}/><span className="library-cover-arrow" aria-hidden="true"><ArrowUpRight size={20}/></span>
                </button>
                <div className="library-lesson-body">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-center gap-2">
                    {l.level && <span className="studio-level">{l.level}</span>}
                    {l.folder_name && <button className="truncate text-slate-600 text-xs" onClick={() => setActiveFolder(l.folder_name)}>
                      <Folder className="inline mr-1" size={14}/>{l.folder_name}</button>}
                    <details className="relative ml-auto" name="lesson-tools" onKeyDown={e => {
                      if (e.key === 'Escape' && e.currentTarget.open) {
                        e.stopPropagation();
                        e.currentTarget.open = false;
                        e.currentTarget.querySelector('summary')?.focus();
                      }
                    }}>
                      <summary className="tool list-none" aria-label={'Действия · '+l.title}><MoreHorizontal size={19}/></summary>
                      <div className="lesson-options" onClickCapture={e => {
                        const disclosure = e.currentTarget.parentElement;
                        disclosure.open = false;
                        disclosure.querySelector('summary')?.focus({ preventScroll: true });
                      }}>
                        <button onClick={() => onViewSubmissions(l)}><BarChart2/>Результаты ДЗ</button>
                        <button onClick={() => setPrintLesson(l)}><Printer/>Печать A4</button>
                        <button onClick={e => handleExportLesson(l,e)}><Download/>Скачать JSON</button>
                        <button className="text-rose-700" onClick={e => onDeleteLesson(l.id,e)}><Trash2/>Удалить урок</button>
                      </div>
                    </details>
                  </div>
                  <button className="block text-left text-lg font-bold leading-snug hover:text-indigo-700 [overflow-wrap:anywhere]" onClick={() => showPreview(l.id)}>{l.title}</button>
                  {l.description && !l.description.startsWith('Imported from ') &&
                    <p className="text-sm text-slate-600 line-clamp-2">{l.description}</p>}
                  {l.created_at && <p className="text-xs text-slate-500">{createdLabel(l.created_at)}</p>}
                </div>
                <div className="library-lesson-actions">
                  <button className="lib-primary mr-auto" onClick={() => {
                    onOpenLesson(l.id);
                  }}><Play size={15}/> Провести урок</button>
                  <button className="tool" aria-label={"Предпросмотр · " + l.title} title="Предпросмотр" onClick={() => showPreview(l.id)}><Eye size={17}/></button>
                  <button className="tool" aria-label={"Редактировать · " + l.title} title="Редактировать" onClick={() => onEditLesson(l)}><Pencil size={16}/></button>
                  <button className="tool text-indigo-700" aria-label={"Отправить урок · " + l.title} title="Отправить урок ученику" onClick={()=>setSendLesson(l)}><Send size={16}/> Отправить</button>
                  <button className="tool text-indigo-700" aria-label={"Скопировать ссылку на ДЗ · " + l.title} title="Скопировать ссылку на ДЗ" onClick={() => handleCopyHomeworkLink(l.id)}><Link2 size={16}/>ДЗ</button>
                </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
        </>}
      </section>
      {sendLesson&&<SendLessonDialog lesson={sendLesson} telegramEnabled={telegramEnabled} onClose={()=>setSendLesson(null)}/>}
      {preview && <DeferredView onDismiss={() => setPreview(null)}><LessonPreview lesson={preview} onClose={() => setPreview(null)}/></DeferredView>}
      {printLesson && (
        <DeferredView onDismiss={() => setPrintLesson(null)}><PrintWorksheetModal lesson={printLesson} onClose={() => setPrintLesson(null)}/></DeferredView>
      )}
    </div>
  );
};
