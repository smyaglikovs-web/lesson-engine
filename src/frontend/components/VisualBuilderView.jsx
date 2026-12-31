import { LessonPreview } from './LessonPreview.jsx';
import { Copy, Eye, ChevronDown, ChevronUp, Trash2, Puzzle, Layers3, MessageCircle, Plus, Save, Sparkles, GripVertical, LayoutPanelLeft, Minus as MinusIcon } from 'lucide-react';
import React, { useState, useEffect, useRef } from 'react';
import { BuilderPagesBar } from './builder/BuilderPagesBar.jsx';
import { createLessonTemplate, createDefaultBlock, createEmptyBlock, insertBuilderBlocks, seedBuilderLesson } from './builder/lessonBuilder.js';
import { BuilderPalette } from './builder/BuilderPalette.jsx';
import { EditableBlockCard } from './builder/EditableBlockCard.jsx';
import { BuilderAiModal } from './builder/BuilderAiModal.jsx';
import { normalizeBlockType } from './BlockRenderer.jsx';
import { blockPresentation, BLOCK_GROUPS } from './builder/blockPresentation.js';
import { canGenerate, canRevise, material, createAiTarget, applyBuilderProposal, undoBuilderProposal, updateBuilderBlock } from './builder/builderAi.js';
import './builder/builder-design.css';
import { useFeedback } from './ui/FeedbackProvider.jsx';

function QuickInsertMenu({onManual,onGenerate,onClose}) {
  const [type,setType]=useState('text');
  const [blank,setBlank]=useState(false);
  return <div className="lego-quick-insert">
    <label>Вставить сюда<select aria-label="Тип блока для вставки" value={type} onChange={e=>setType(e.target.value)}>
      {BLOCK_GROUPS.map(group=><optgroup key={group.title} label={group.title}>{group.items.map(([kind,label])=><option key={kind} value={kind}>{label}</option>)}</optgroup>)}
    </select></label>
    <label className="lego-palette-blank"><input type="checkbox" checked={blank} onChange={e=>setBlank(e.target.checked)}/> Пустой блок</label>
    <button className="lego-ai-secondary" type="button" onClick={()=>onManual(type,blank)}><Plus size={16}/> Вручную</button>
    <button className="lego-ai-primary" type="button" disabled={!canGenerate(type)} onClick={()=>onGenerate(type)}><Sparkles size={16}/> С ИИ</button>
    <button className="lego-ai-icon" type="button" aria-label="Закрыть меню вставки" onClick={onClose}>✕</button>
  </div>;
}

const DEFAULT_LESSON = {
  title: 'New Interactive English Lesson',
  level: 'B1',
  topic: 'General English',
  description: 'Interactive lesson created with Visual Builder',
  pages: [
    {
      id: 'page-1',
      title: 'Часть 1: Введение',
      blocks: [
        { id: 'b-1', type: 'heading', level: 1, text: 'Welcome to the Lesson' },
        { id: 'b-2', type: 'text', text: 'Read the following story carefully and complete all interactive tasks below.' }
      ]
    }
  ]
};

export const VisualBuilderView = ({ initialLesson, onSaveLesson, onChangeLesson, onCancel }) => {
  const { toast, confirm } = useFeedback();
  const [toolsOpen,setToolsOpen] = useState(false);
  const [preview, setPreview] = useState(false);
  const [collapsed, setCollapsed] = useState({});
  const [lesson, setLesson] = useState(() => seedBuilderLesson(initialLesson || DEFAULT_LESSON));
  const [activePageIndex, setActivePageIndex] = useState(0);

  const [aiModalTarget, setAiModalTarget] = useState(null);
  const [undoAi,setUndoAi] = useState(null);

  const [draggableCardIdx, setDraggableCardIdx] = useState(null);
  const [draggedBlockIdx, setDraggedBlockIdx] = useState(null);
  const [dragOverTarget, setDragOverTarget] = useState(null);
  const [activeInsertMenuIdx, setActiveInsertMenuIdx] = useState(null);

  const onChangeLessonRef = useRef(onChangeLesson);
  onChangeLessonRef.current = onChangeLesson;
  const lastSeedRef = useRef(initialLesson);

  const updateLessonState = (updater) => {
    setLesson(updater);
  };

  useEffect(() => {
    if (onChangeLessonRef.current) {
      onChangeLessonRef.current(lesson);
    }
  }, [lesson]);

  useEffect(() => {
    if (initialLesson && initialLesson !== lastSeedRef.current) {
      lastSeedRef.current = initialLesson;
      setLesson(seedBuilderLesson(initialLesson));
      setUndoAi(null);
      setActivePageIndex(0);
    }
  }, [initialLesson]);

  const activePage = lesson.pages?.[activePageIndex] || lesson.pages?.[0] || { blocks: [] };

  const availableSourceBlocks = React.useMemo(() => {
    const list = [];
    lesson.pages?.forEach(p => {
      if (p && Array.isArray(p.blocks)) {
        p.blocks.forEach(b => {
          if (b && (b.type === 'text' || b.type === 'video' || b.type === 'audio' || b.type === 'grammar_card' || b.type === 'link')) {
            list.push(b);
          }
        });
      }
    });
    return list;
  }, [lesson]);

  const lessonContext=React.useMemo(()=>availableSourceBlocks.map(material).join('\n')||lesson.title||'General English Practice',[availableSourceBlocks,lesson.title]);
  const sourceById=React.useMemo(()=>new Map(availableSourceBlocks.map(b=>[b.id,material(b)])),[availableSourceBlocks]);
  const extractLessonContext=(id)=>sourceById.get(id)||lessonContext;

  const handleAddPage = () => {
    const newPage = { id: `page-${crypto.randomUUID().slice(0, 8)}`, title: `Часть ${(lesson.pages?.length || 0) + 1}`, blocks: [] };
    updateLessonState(prev => ({ ...prev, pages: [...(prev.pages || []), newPage] }));
    setActivePageIndex(lesson.pages?.length || 0);
  };

  const handleDeletePage = async (idx) => {
    const page = lesson.pages?.[idx];
    if (!page || lesson.pages.length <= 1) return;
    if (page.blocks?.length && !await confirm({ title: 'Удалить страницу?',
      message: `«${page.title || 'Страница'}» и все её блоки будут удалены из черновика.`, confirmText: 'Удалить страницу', danger: true })) return;
    updateLessonState(prev => ({
      ...prev,
      pages: (prev.pages || []).filter(p => p.id !== page.id)
    }));
    setActivePageIndex(current => current >= idx ? Math.max(0, current - 1) : current);
  };

  const handleUpdatePageTitle = (newTitle) => {
    updateLessonState(prev => ({
      ...prev,
      pages: (prev.pages || []).map((p, i) => i === activePageIndex ? { ...p, title: newTitle } : p)
    }));
  };

  const handleReorderPages = (fromIdx, toIdx) => {
    if (fromIdx === toIdx) return;
    updateLessonState(prev => {
      const pages = [...(prev.pages || [])];
      const [movedPage] = pages.splice(fromIdx, 1);
      pages.splice(toIdx, 0, movedPage);
      return { ...prev, pages };
    });

    if (activePageIndex === fromIdx) setActivePageIndex(toIdx);
    else if (activePageIndex > fromIdx && activePageIndex <= toIdx) setActivePageIndex(activePageIndex - 1);
    else if (activePageIndex < fromIdx && activePageIndex >= toIdx) setActivePageIndex(activePageIndex + 1);
  };

  const insertedBlock = useRef(null);
  useEffect(() => {
    if (!insertedBlock.current) return;
    document.getElementById('editor-' + insertedBlock.current)?.scrollIntoView({ block: 'start' });
    insertedBlock.current = null;
  }, [lesson]);

  const handleInsertBlockAt = (targetIdx, rawType = 'text', copy = null, blank = false) => {
    const newBlock = copy ? { ...structuredClone(copy), id: crypto.randomUUID() } : blank ? createEmptyBlock(rawType) : createDefaultBlock(rawType);
    insertBlocks(targetIdx, [newBlock]);
  };

  function insertBlocks(targetIdx, blocks) {
    insertedBlock.current = blocks[0].id;
    updateLessonState(prev => insertBuilderBlocks(prev, activePageIndex, targetIdx, blocks));
  }

  function addTemplate(templateId) {
    insertBlocks(activePage.blocks?.length || 0, createLessonTemplate(templateId));
    setToolsOpen(false);
    toast.success('Сценарий добавлен в конец страницы. Все блоки можно редактировать.');
  }

  const handleAddBlock = (rawType, blank=false) => {
    handleInsertBlockAt(activePage.blocks?.length || 0, rawType, null, blank);
  };
  function openAi(index,operation,type){
    try{setAiModalTarget(createAiTarget(activePage,index,operation,type));setActiveInsertMenuIdx(null);}
    catch(e){toast.error(e.message);}
  }

  const handleUniversalDrop = (e, targetIdx, dropKind = 'divider') => {
    e.preventDefault();
    setDragOverTarget(null);

    const paletteData = e.dataTransfer.getData('new-block-type') || e.dataTransfer.getData('text/plain');
    if (paletteData && paletteData.startsWith('palette:')) {
      const [cleanType,style] = paletteData.replace('palette:', '').trim().split(':');
      if(!BLOCK_GROUPS.some(g=>g.items.some(([type])=>type===cleanType))) return;
      handleInsertBlockAt(targetIdx, cleanType, null, style==='blank');
      return;
    }

    if (draggedBlockIdx !== null) {
      updateLessonState(prev => {
        const pages = [...(prev.pages || [])];
        const blocks = [...(pages[activePageIndex]?.blocks || [])];
        if (draggedBlockIdx < 0 || draggedBlockIdx >= blocks.length) return prev;

        const [draggedItem] = blocks.splice(draggedBlockIdx, 1);
        let insertAt = targetIdx;
        if (dropKind === 'divider' && targetIdx > draggedBlockIdx) {
          insertAt = targetIdx - 1;
        }
        insertAt = Math.max(0, Math.min(blocks.length, insertAt));
        blocks.splice(insertAt, 0, draggedItem);

        pages[activePageIndex] = { ...pages[activePageIndex], blocks };
        return { ...prev, pages };
      });
      setDraggedBlockIdx(null);
      setDraggableCardIdx(null);
    }
  };

  const handleUpdateBlock=(pageId,block,updated)=>updateLessonState(prev=>updateBuilderBlock(prev,pageId,block.id,block,updated));

  const handleMoveBlock = (blockIdx, direction) => {
    updateLessonState(prev => {
      const blocks = [...(prev.pages?.[activePageIndex]?.blocks || [])];
      const targetIdx = blockIdx + direction;
      if (targetIdx < 0 || targetIdx >= blocks.length) return prev;

      const temp = blocks[blockIdx];
      blocks[blockIdx] = blocks[targetIdx];
      blocks[targetIdx] = temp;

      return {
        ...prev,
        pages: (prev.pages || []).map((p, pIdx) => pIdx === activePageIndex ? { ...p, blocks } : p)
      };
    });
  };

  const handleDeleteBlock = async (blockIdx) => {
    const pageId = activePage.id, blockId = activePage.blocks?.[blockIdx]?.id;
    if (!blockId) return;
    if (!await confirm({ title: 'Удалить блок?', message: 'Упражнение исчезнет со страницы.', confirmText: 'Удалить', danger: true })) return;
    updateLessonState(prev => ({
      ...prev,
      pages: (prev.pages || []).map(p =>
        p.id === pageId ? { ...p, blocks: (p.blocks || []).filter(b => b.id !== blockId) } : p
      )
    }));
  };

  const allCollapsed = Boolean(activePage.blocks?.length) && activePage.blocks.every(b => collapsed[b.id]);
  function togglePageBlocks() {
    setCollapsed(previous => ({...previous, ...Object.fromEntries((activePage.blocks || []).map(b => [b.id, !allCollapsed]))}));
  }
  function jumpToBlock(id) {
    if (!id) return;
    setCollapsed(previous => ({ ...previous, [id]: false }));
    requestAnimationFrame(() => {
      const element = document.getElementById('editor-' + id);
      element?.focus({ preventScroll: true });
      element?.scrollIntoView({ block: 'start' });
    });
  }
  const fallbackSaveId=useRef('lesson-'+crypto.randomUUID().slice(0,12));
  function saveCurrentLesson() {
    onSaveLesson({ ...lesson, id: lesson.id || fallbackSaveId.current });
  }

  function applyAi(blocks, placement) {
    try {
      const result=applyBuilderProposal(lesson,aiModalTarget,blocks,placement);
      setUndoAi(result.transaction);
      insertedBlock.current=result.firstId;
      setLesson(result.lesson);
      setAiModalTarget(null);
      toast.success(placement==='replace'?'Блок заменён. Можно отменить правку ИИ.':'Вариант добавлен. Исходные блоки не изменены.');
    }catch(e){throw e;}
  }
  function undoAiChange(){
    try{setLesson(undoBuilderProposal(lesson,undoAi));setUndoAi(null);toast.success('Изменение ИИ отменено.');}
    catch(e){toast.error(e.message);}
  }

  const renderQuickInsertMenu=(insertIdx)=><QuickInsertMenu onClose={()=>setActiveInsertMenuIdx(null)}
    onManual={(type,blank)=>{handleInsertBlockAt(insertIdx,type,null,blank);setActiveInsertMenuIdx(null);}}
    onGenerate={type=>openAi(insertIdx,'generate',type)}/>;

  return (
    <div className="lesson-studio space-y-4 w-full min-w-0">
      <header className="studio-header">
        <div className="studio-hero">
          <div className="studio-hero-copy">
            <div className="studio-hero-tag"><Puzzle size={17} aria-hidden="true"/> Студия урока <span>·</span> Визуальный конструктор</div>
            <label htmlFor="studio-lesson-title" className="studio-title-label">Название урока</label>
            <input id="studio-lesson-title" type="text" value={lesson.title || ''}
              onChange={e => updateLessonState(prev => ({ ...prev, title: e.target.value }))}
              placeholder="Название урока (Lesson Title)..." className="studio-title-input" />
            <p>Соберите живой урок: добавляйте, меняйте местами и пробуйте задания.</p>
          </div>
          <div className="studio-hero-art" aria-hidden="true">
            <span className="studio-art-paper art-grid" />
            <span className="studio-art-tile art-lime"><small>01 / WORDS</small><b>Aa</b></span>
            <span className="studio-art-tile art-peach"><small>02 / TALK</small><MessageCircle size={30}/></span>
            <span className="studio-art-tile art-violet"><small>03 / PLAY</small><Puzzle size={30}/></span>
            <svg className="studio-art-underline" viewBox="0 0 230 105" fill="none" focusable="false">
              <path d="M189 13l6 12 13 1-10 8 4 13-12-7-10 8 3-13-10-8 13-2 3-12zM24 89c35-13 68-15 93-13m-89 16c20-5 39-7 54-7M213 72c8 2 10 5 9 10" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            <span className="studio-handwritten">make it yours!</span>
          </div>
        </div>
        <div className="studio-command">
          <div className="studio-meta">
            <label><span>Уровень CEFR</span>
              <select value={lesson.level || 'B1'} onChange={e => updateLessonState(prev => ({ ...prev, level: e.target.value }))} title="Уровень CEFR">
                {lesson.level?.includes('–') && <option>{lesson.level}</option>}
                <option>A1</option><option>A2</option><option>B1</option><option>B2</option><option>C1</option><option>C2</option>
              </select>
            </label>
            <label><span>Папка</span><input type="text" value={lesson.folder_name || ''}
              onChange={e => updateLessonState(prev => ({ ...prev, folder_name: e.target.value }))} placeholder="Папка..." /></label>
            <label><span>Тема</span><input type="text" value={lesson.topic || ''}
              onChange={e => updateLessonState(prev => ({ ...prev, topic: e.target.value }))} placeholder="Тема..." /></label>
          </div>
          <div className="studio-actions">
            <button type="button" className="studio-action-secondary" onClick={() => setPreview(true)}><Eye size={18}/> Просмотр</button>
            <button type="button" className="studio-action-cancel" onClick={onCancel}>Отмена</button>
            <button type="button" className="studio-action-primary" onClick={saveCurrentLesson}>
              <Save size={17}/> Сохранить
            </button>
          </div>
        </div>
      </header>

      {undoAi && <button type="button" className="lib-tab" onClick={undoAiChange}>Отменить правку ИИ</button>}
      {preview && <LessonPreview lesson={lesson} initialIndex={activePageIndex} allowTeacherView onClose={() => setPreview(false)} />}
      <BuilderPagesBar
        pages={lesson.pages || []}
        activePageIndex={activePageIndex}
        setActivePageIndex={index => { setActivePageIndex(index); setActiveInsertMenuIdx(null); }}
        onAddPage={handleAddPage}
        onDeletePage={handleDeletePage}
        onUpdatePageTitle={handleUpdatePageTitle}
        onReorderPages={handleReorderPages}
      />

      <div className="studio-layout">
        <aside className="studio-tools">
          <button type="button" className="studio-mobile-tools lg:hidden" aria-expanded={toolsOpen} onClick={()=>setToolsOpen(!toolsOpen)}>
            <LayoutPanelLeft size={18}/> {toolsOpen ? 'Свернуть инструменты' : '+ Добавить блок'}
          </button>
          <div className={toolsOpen ? '' : 'hidden lg:block'}>
            <BuilderPalette onAddTemplate={addTemplate} onAddBlock={(type,blank)=>{handleAddBlock(type,blank); setToolsOpen(false);}} onGenerateBlock={type=>openAi(activePage.blocks?.length||0,'generate',type)}/>
          </div>
        </aside>

        <div className="studio-canvas min-w-0">
          <div className="studio-canvas-head">
            <span className="studio-stage-number">{String(activePageIndex + 1).padStart(2, '0')}</span>
            <div className="min-w-0">
              <span className="studio-kicker">Лист / {lesson.pages?.length || 1}</span>
              <h2>{activePage.title || `Часть ${activePageIndex + 1}`}</h2>
            </div>
            <div className="studio-block-count"><Layers3 size={16}/> <span>Блоков: <b>{activePage.blocks?.length || 0}</b></span></div>
            <div className="studio-page-tools">
              <select aria-label="Перейти к блоку" value="" disabled={!activePage.blocks?.length} onChange={event => jumpToBlock(event.target.value)}>
                <option value="" disabled>Перейти к блоку…</option>
                {(activePage.blocks || []).map((b,i) => <option key={b.id} value={b.id}>{i+1}. {blockPresentation(b.type).label}{b.title ? ' · '+b.title : ''}</option>)}
              </select>
              <button type="button" className="studio-page-tool" disabled={!activePage.blocks?.length} onClick={togglePageBlocks}>
                {allCollapsed ? <ChevronDown size={16}/> : <ChevronUp size={16}/>} <span>{allCollapsed ? 'Развернуть все' : 'Свернуть все'}</span>
              </button>
              <button type="button" className="studio-page-tool studio-page-preview" aria-label="Предпросмотр текущей страницы" title="Предпросмотр текущей страницы" onClick={() => setPreview(true)}><Eye size={18}/></button>
              <button type="button" className="studio-page-tool studio-page-save" aria-label="Сохранить из рабочей области" title="Сохранить урок" onClick={saveCurrentLesson}><Save size={18}/></button>
            </div>
          </div>
          {(activePage.blocks || []).length === 0 ? (
            <div
              onDragOver={(e) => { e.preventDefault(); setDragOverTarget('empty-canvas'); }}
              onDragLeave={() => setDragOverTarget(null)}
              onDrop={(e) => handleUniversalDrop(e, 0, 'divider')}
              className={`studio-empty p-10 rounded-3xl border-2 border-dashed transition-all text-center space-y-3 ${
                dragOverTarget === 'empty-canvas' ? 'border-indigo-500 bg-indigo-50/50 scale-101' : 'border-slate-200'
              }`}
            >
              <span className="studio-empty-icon"><Puzzle size={32}/></span>
              <p className="font-bold text-slate-900">На этой странице пока нет блоков.</p>
              <p className="text-slate-600 text-sm">
                Выберите готовый сценарий или любой блок из библиотеки.
              </p>
              <button type="button" className="studio-action-primary" onClick={() => handleAddBlock('text')}><Plus size={16}/> Начать с текста</button>
              <button type="button" className="studio-action-secondary" onClick={()=>openAi(0,'generate','text')}><Sparkles size={16}/> Создать блок с ИИ</button>
            </div>
          ) : (
            <>
              {(activePage.blocks || []).map((block, idx) => (
                <React.Fragment key={block.id || idx}>
                  <div
                    onDragOver={(e) => { e.preventDefault(); setDragOverTarget(`divider-${idx}`); }}
                    onDragLeave={() => { if (dragOverTarget === `divider-${idx}`) setDragOverTarget(null); }}
                    onDrop={(e) => handleUniversalDrop(e, idx, 'divider')}
                    className={`relative group/divider py-1 flex flex-col items-center justify-center transition-all ${
                      dragOverTarget === `divider-${idx}` ? 'py-3' : ''
                    }`}
                  >
                    <div className="absolute inset-0 flex items-center">
                      <div className={`w-full border-t transition-all ${
                        dragOverTarget === `divider-${idx}`
                          ? 'border-indigo-500 border-2'
                          : 'border-transparent group-hover/divider:border-indigo-300 border-dashed'
                      }`} />
                    </div>

                    {activeInsertMenuIdx === idx ? (
                      renderQuickInsertMenu(idx)
                    ) : (
                      <button
                        type="button"
                        onClick={() => setActiveInsertMenuIdx(idx)}
                        aria-label={`Вставить блок перед блоком ${idx + 1}`}
                        className="studio-insert-control relative z-10"
                      >
                        <span>+ Вставить блок сюда</span>
                      </button>
                    )}
                  </div>

                  <div
                    id={'editor-' + block.id}
                    tabIndex={-1}
                    style={{ scrollMarginTop: '7rem' }}
                    draggable={draggableCardIdx === idx}
                    onDragStart={() => setDraggedBlockIdx(idx)}
                    onDragEnd={() => {
                      setDraggableCardIdx(null);
                      setDraggedBlockIdx(null);
                      setDragOverTarget(null);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverTarget(`card-${idx}`);
                    }}
                    onDragLeave={() => {
                      if (dragOverTarget === `card-${idx}`) setDragOverTarget(null);
                    }}
                    onDrop={(e) => handleUniversalDrop(e, idx, 'card')}
                    data-tone={blockPresentation(block?.type).tone}
                    className={`studio-module p-4 sm:p-5 border transition-all duration-200 relative group ${
                      draggedBlockIdx === idx ? 'opacity-40 border-dashed border-indigo-500 scale-98' : 'border-slate-200/90 hover:border-indigo-300'
                    } ${dragOverTarget === `card-${idx}` ? 'ring-2 ring-indigo-500 ring-offset-2' : ''}`}
                  >
                    <div className="studio-module-header flex justify-between items-center pb-3 mb-3 flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          onMouseDown={() => setDraggableCardIdx(idx)}
                          onMouseUp={() => setDraggableCardIdx(null)}
                          className="studio-grip"
                          title="Потяните для изменения порядка"
                        >
                          <GripVertical size={18}/>
                        </span>
                        <span className="studio-module-number">{String(idx + 1).padStart(2,'0')}</span>
                        <span className="studio-module-label">
                          <strong>{blockPresentation(block?.type).label}</strong>
                          <small>{blockPresentation(block?.type).detail}</small>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button type="button" title="Дублировать блок" className="studio-icon-action" onClick={() => handleInsertBlockAt(idx+1, block.type, block)}><Copy size={16}/></button>
                        <button type="button" title={collapsed[block.id] ? 'Развернуть блок' : 'Свернуть блок'} className="studio-icon-action" aria-expanded={!collapsed[block.id]}
                          onClick={() => setCollapsed(c => ({ ...c, [block.id]: !c[block.id] }))}>
                          {collapsed[block.id] ? <ChevronDown size={16}/> : <ChevronUp size={16}/>}
                        </button>
                        <button
                          type="button"
                          onClick={()=>openAi(idx,canRevise(block.type)?'revise':'append',block.type)}
                          className="studio-ai-action"
                        >
                          <Sparkles size={16}/><span>Редактор с ИИ</span>
                        </button>
                        <button type="button" aria-label="Переместить блок вверх" onClick={() => handleMoveBlock(idx, -1)} disabled={idx === 0} className="studio-icon-action disabled:opacity-30 cursor-pointer">▲</button>
                        <button type="button" aria-label="Переместить блок вниз" onClick={() => handleMoveBlock(idx, 1)} disabled={idx === (activePage.blocks?.length || 1) - 1} className="studio-icon-action disabled:opacity-30 cursor-pointer">▼</button>
                        <button type="button" onClick={() => handleDeleteBlock(idx)} className="studio-icon-action studio-delete-action" title="Удалить блок"><Trash2 size={16}/></button>
                      </div>
                    </div>

                    <div className="lego-block-actions" role="group" aria-label={`Действия с ИИ для блока ${idx+1}`}>
                      {canRevise(block.type)&&<>
                        <button type="button" className="lego-block-action" onClick={()=>openAi(idx,'expand',block.type)}><Plus size={15}/> Расширить</button>
                        <button type="button" className="lego-block-action" onClick={()=>openAi(idx,'shorten',block.type)}><MinusIcon size={15}/> Сократить</button>
                      </>}
                      <button type="button" className="lego-block-action lego-block-append" onClick={()=>openAi(idx,'append','multiple_choice')}><Sparkles size={15}/> Добавить ИИ-задание</button>
                    </div>
                    <div className="studio-module-body" hidden={!!collapsed[block.id]}>
                    <EditableBlockCard
                      block={block}
                      onChange={updated => handleUpdateBlock(activePage.id,block,updated)}
                      lesson={lesson}
                      pages={lesson.pages || []}
                      availableSourceBlocks={availableSourceBlocks}
                      extractLessonContext={extractLessonContext}
                      sourceText={lessonContext}
                      lessonTitle={lesson.title || lesson.topic || ''}
                      level={lesson.level || 'B1'}
                    />
                    </div>
                  </div>
                </React.Fragment>
              ))}

              <div
                onDragOver={(e) => { e.preventDefault(); setDragOverTarget('bottom-zone'); }}
                onDragLeave={() => { if (dragOverTarget === 'bottom-zone') setDragOverTarget(null); }}
                onDrop={(e) => handleUniversalDrop(e, activePage.blocks.length, 'divider')}
                className={`relative group/bottom py-2 flex flex-col items-center justify-center transition-all ${
                  dragOverTarget === 'bottom-zone' ? 'py-5' : ''
                }`}
              >
                <div className="absolute inset-0 flex items-center">
                  <div className={`w-full border-t transition-all ${
                    dragOverTarget === 'bottom-zone'
                      ? 'border-indigo-500 border-2 border-dashed'
                      : 'border-transparent group-hover/bottom:border-indigo-300 border-dashed'
                  }`} />
                </div>

                {activeInsertMenuIdx === 'bottom' ? (
                  renderQuickInsertMenu(activePage.blocks.length)
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveInsertMenuIdx('bottom')}
                    className="studio-insert-control studio-insert-end relative z-10"
                  >
                    <span>+ Добавить блок в конец</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {aiModalTarget && <BuilderAiModal target={aiModalTarget} page={lesson.pages.find(p=>p.id===aiModalTarget.pageId)||activePage} lesson={lesson}
        onApply={applyAi} onClose={()=>setAiModalTarget(null)}/>}
    </div>
  );
};
