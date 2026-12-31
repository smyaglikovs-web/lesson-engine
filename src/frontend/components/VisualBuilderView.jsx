import { LessonPreview } from './LessonPreview.jsx';
import { Copy, Eye, ChevronDown, ChevronUp, Trash2, Puzzle, Layers3, MessageCircle, Plus, Save, Sparkles, GripVertical, LayoutPanelLeft } from 'lucide-react';
import React, { useState, useEffect, useRef } from 'react';
import { BuilderPagesBar } from './builder/BuilderPagesBar.jsx';
import { createLessonTemplate, createDefaultBlock, insertBuilderBlocks, seedBuilderLesson } from './builder/lessonBuilder.js';
import { BuilderPalette } from './builder/BuilderPalette.jsx';
import { EditableBlockCard } from './builder/EditableBlockCard.jsx';
import { BuilderAiModal } from './builder/BuilderAiModal.jsx';
import { normalizeBlockType } from './BlockRenderer.jsx';
import { blockPresentation } from './builder/blockPresentation.js';
import './builder/builder-design.css';
import { useFeedback } from './ui/FeedbackProvider.jsx';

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

  const extractLessonContext = (overrideBlockId) => {
    if (overrideBlockId) {
      const found = availableSourceBlocks.find(b => b.id === overrideBlockId);
      if (found) {
        if (found.type === 'grammar_card') {
          return `Grammar Rule: ${found.title || ''}\nFormula: ${found.formula || ''}\nExplanation: ${found.explanation || ''}\nExamples: ${(found.examples || []).join('; ')}`;
        }
        if (found.type === 'video' || found.type === 'audio') {
          return `Title: ${found.title || 'Media Presentation'}\nTranscript / Content:\n${found.transcript || found.text || ''}`;
        }
        if (found.type === 'link') {
          return `Resource Title: ${found.title || 'Web Link'}\nURL: ${found.url || ''}\nDescription: ${found.description || ''}`;
        }
        return found.text || found.transcript || found.explanation || found.description || JSON.stringify(found);
      }
    }
    let contextText = '';
    lesson.pages?.forEach(page => {
      if (page && Array.isArray(page.blocks)) {
        page.blocks.forEach(b => {
          if (b && b.type === 'text' && b.text) contextText += b.text + '\n';
          if (b && (b.type === 'video' || b.type === 'audio')) {
            contextText += `Media (${b.title || 'Presentation'}):\n${b.transcript || ''}\n`;
          }
          if (b && b.type === 'link' && b.description) contextText += `${b.title}: ${b.description}\n`;
          if (b && b.type === 'grammar_card') {
            contextText += `Grammar Rule (${b.title}): Formula: ${b.formula || ''} - Explanation: ${b.explanation || ''}\n`;
          }
        });
      }
    });
    return contextText || lesson.title || 'General English Practice';
  };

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

  const handleInsertBlockAt = (targetIdx, rawType = 'text', copy = null) => {
    const newBlock = copy ? { ...structuredClone(copy), id: crypto.randomUUID() } : createDefaultBlock(rawType);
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

  const handleAddBlock = (rawType) => {
    handleInsertBlockAt(activePage.blocks?.length || 0, rawType);
  };

  const handleUniversalDrop = (e, targetIdx, dropKind = 'divider') => {
    e.preventDefault();
    setDragOverTarget(null);

    const paletteData = e.dataTransfer.getData('new-block-type') || e.dataTransfer.getData('text/plain');
    if (paletteData && paletteData.startsWith('palette:')) {
      const cleanType = paletteData.replace('palette:', '').trim();
      handleInsertBlockAt(targetIdx, cleanType);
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

  const handleUpdateBlock = (blockIdx, updatedBlock) => {
    updateLessonState(prev => ({
      ...prev,
      pages: (prev.pages || []).map((p, pIdx) =>
        pIdx === activePageIndex
          ? { ...p, blocks: (p.blocks || []).map((b, bIdx) => bIdx === blockIdx ? updatedBlock : b) }
          : p
      )
    }));
  };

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
  function saveCurrentLesson() {
    onSaveLesson({ ...lesson, id: lesson.id || `lesson-${crypto.randomUUID().slice(0, 10)}` });
  }

  function applyAi(blocks, replace) {
    const index = activePage.blocks.findIndex(b => b.id === aiModalTarget.block.id);
    if (index < 0 || activePage.blocks[index] !== aiModalTarget.block) {
      toast.error('Исходное задание изменилось. Откройте редактор повторно.');
      return;
    }
    const next = [...activePage.blocks];
    next.splice(replace ? index : index+1, replace ? 1 : 0, ...blocks);
    const after = {...lesson,pages:lesson.pages.map((p,i)=>i===activePageIndex ? {...p,blocks:next} : p)};
    setUndoAi({before:lesson,after});
    insertedBlock.current = blocks[0].id;
    setLesson(after);
    setAiModalTarget(null);
  }

  const renderQuickInsertMenu = (insertIdx) => (
    <div className="relative z-20 bg-white border-2 border-indigo-500 shadow-xl rounded-2xl p-2 flex flex-wrap gap-1.5 items-center justify-center max-w-xl animate-fade-in my-1">
      <span className="text-[10px] font-extrabold text-indigo-900 uppercase px-2">Вставить:</span>
      <button type="button" onClick={() => { handleInsertBlockAt(insertIdx, 'text'); setActiveInsertMenuIdx(null); }} className="px-2.5 py-1 bg-slate-50 hover:bg-indigo-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 transition">📄 Текст</button>
      <button type="button" onClick={() => { handleInsertBlockAt(insertIdx, 'flashcards'); setActiveInsertMenuIdx(null); }} className="px-2.5 py-1 bg-slate-50 hover:bg-indigo-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 transition">🎴 Флешкарты</button>
      <button type="button" onClick={() => { handleInsertBlockAt(insertIdx, 'multiple_choice'); setActiveInsertMenuIdx(null); }} className="px-2.5 py-1 bg-slate-50 hover:bg-indigo-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 transition">❓ Тест</button>
      <button type="button" onClick={() => { handleInsertBlockAt(insertIdx, 'image'); setActiveInsertMenuIdx(null); }} className="px-2.5 py-1 bg-slate-50 hover:bg-indigo-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 transition">🖼️ Фото</button>
      <button type="button" onClick={() => { handleInsertBlockAt(insertIdx, 'audio'); setActiveInsertMenuIdx(null); }} className="px-2.5 py-1 bg-slate-50 hover:bg-indigo-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 transition">🎧 Подкаст</button>
      <button type="button" onClick={() => { handleInsertBlockAt(insertIdx, 'matching'); setActiveInsertMenuIdx(null); }} className="px-2.5 py-1 bg-slate-50 hover:bg-indigo-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 transition">🔗 Пары</button>
      <button type="button" onClick={() => { handleInsertBlockAt(insertIdx, 'gap_fill_bank'); setActiveInsertMenuIdx(null); }} className="px-2.5 py-1 bg-slate-50 hover:bg-indigo-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 transition">🧩 Банк слов</button>
      <button type="button" onClick={() => { handleInsertBlockAt(insertIdx, 'sentence_reorder'); setActiveInsertMenuIdx(null); }} className="px-2.5 py-1 bg-slate-50 hover:bg-indigo-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 transition">🔤 Сборка</button>
      <button type="button" onClick={() => setActiveInsertMenuIdx(null)} className="px-2 py-1 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-bold text-slate-600">✕</button>
    </div>
  );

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

      {undoAi?.after === lesson && <button className="lib-tab" onClick={()=>{setLesson(undoAi.before);setUndoAi(null);}}>Отменить правку ИИ</button>}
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
            <BuilderPalette onAddTemplate={addTemplate} onAddBlock={type=>{handleAddBlock(type); setToolsOpen(false);}} />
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
                          onClick={() => setAiModalTarget({block,blockIdx:idx})}
                          className="studio-ai-action"
                        >
                          <Sparkles size={16}/><span>Редактор с ИИ</span>
                        </button>
                        <button type="button" aria-label="Переместить блок вверх" onClick={() => handleMoveBlock(idx, -1)} disabled={idx === 0} className="studio-icon-action disabled:opacity-30 cursor-pointer">▲</button>
                        <button type="button" aria-label="Переместить блок вниз" onClick={() => handleMoveBlock(idx, 1)} disabled={idx === (activePage.blocks?.length || 1) - 1} className="studio-icon-action disabled:opacity-30 cursor-pointer">▼</button>
                        <button type="button" onClick={() => handleDeleteBlock(idx)} className="studio-icon-action studio-delete-action" title="Удалить блок"><Trash2 size={16}/></button>
                      </div>
                    </div>

                    <div className="studio-module-body" hidden={!!collapsed[block.id]}>
                    <EditableBlockCard
                      block={block}
                      onChange={updated => handleUpdateBlock(idx, updated)}
                      lesson={lesson}
                      pages={lesson.pages || []}
                      availableSourceBlocks={availableSourceBlocks}
                      extractLessonContext={extractLessonContext}
                      sourceText={extractLessonContext()}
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

      {aiModalTarget && <BuilderAiModal target={aiModalTarget} page={activePage} lesson={lesson}
        onApply={applyAi} onClose={()=>setAiModalTarget(null)}/>}
    </div>
  );
};
