import { LessonPreview } from './LessonPreview.jsx';
import { Copy, Eye, ChevronDown, ChevronUp, Trash2 } from 'lucide-react';
import React, { useState, useEffect, useRef } from 'react';
import { BuilderPagesBar } from './builder/BuilderPagesBar.jsx';
import { BuilderPalette } from './builder/BuilderPalette.jsx';
import { EditableBlockCard } from './builder/EditableBlockCard.jsx';
import { BuilderAiModal } from './builder/BuilderAiModal.jsx';
import { normalizeBlockType } from './BlockRenderer.jsx';
import { apiFetch } from '../utils/api.js';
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
  const [preview, setPreview] = useState(false);
  const [collapsed, setCollapsed] = useState({});
  const [lesson, setLesson] = useState(initialLesson || DEFAULT_LESSON);
  const [activePageIndex, setActivePageIndex] = useState(0);

  const [aiModalTarget, setAiModalTarget] = useState(null);
  const [selectedSourceId, setSelectedSourceId] = useState('');
  const [selectedTasks, setSelectedTasks] = useState(['listening']);
  const [matchingType, setMatchingType] = useState('synonym');
  const [flashcardType, setFlashcardType] = useState('russian');
  const [modalLevel, setModalLevel] = useState('B1');
  const [aiGenerating, setAiGenerating] = useState(false);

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
      const normalized = { ...initialLesson };
      if (!normalized.pages || !Array.isArray(normalized.pages) || normalized.pages.length === 0) {
        if (normalized.blocks && Array.isArray(normalized.blocks)) {
          normalized.pages = [{ id: 'p1', title: 'Часть 1', blocks: normalized.blocks }];
        } else {
          normalized.pages = [{ id: 'p1', title: 'Часть 1', blocks: [] }];
        }
      }
      setLesson(normalized);
      setModalLevel(normalized.level || 'B1');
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

  const handleDeletePage = (idx) => {
    if ((lesson.pages?.length || 0) <= 1) return;
    updateLessonState(prev => ({
      ...prev,
      pages: (prev.pages || []).filter((_, i) => i !== idx)
    }));
    setActivePageIndex(Math.max(0, idx - 1));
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

  const createDefaultBlock = (rawType) => {
    const type = normalizeBlockType(rawType);
    const newBlock = { id: `b-${crypto.randomUUID().slice(0, 8)}`, type };

    if (rawType === 'true_false') {
      newBlock.type = 'multiple_choice';
      newBlock.question = 'Утверждение по материалу (True / False):';
      newBlock.options = ['True', 'False'];
      newBlock.correct = 0;
    } else if (type === 'heading') {
      newBlock.level = 2;
      newBlock.text = 'Новый раздел';
    } else if (type === 'text') {
      newBlock.text = 'Введите текст статьи или рассказа здесь...';
    } else if (type === 'link') {
      newBlock.title = 'Полезный ресурс';
      newBlock.url = 'https://en.wikipedia.org';
      newBlock.description = 'Нажмите для просмотра справочных материалов.';
      newBlock.displayMode = 'modal';
    } else if (type === 'video') {
      newBlock.title = 'Посмотрите видео:';
      newBlock.url = '';
      newBlock.transcript = '';
    } else if (type === 'audio') {
      newBlock.title = 'Прослушайте аудиозапись:';
      newBlock.url = '';
      newBlock.transcript = '';
    } else if (type === 'image') {
      newBlock.caption = '';
      newBlock.images = [];
    } else if (type === 'grammar_card') {
      newBlock.title = 'Правило грамматики';
      newBlock.formula = 'Subject + Verb';
      newBlock.explanation = 'Объяснение правила...';
      newBlock.examples = ['Пример предложения в контексте.'];
    } else if (type === 'teacher_notes') {
      newBlock.aim = 'To introduce target vocabulary in communicative context...';
      newBlock.speech = 'Look at these sentences and discuss what you notice.';
    } else if (type === 'inline_select') {
      newBlock.instruction = 'Выберите правильный вариант:';
      newBlock.text = '1. We should [focus on* | ignore] the main goal.\n2. By next year they [will have completed* | completed] the project.';
    } else if (type === 'spinning_wheel') {
      newBlock.title = 'Discussion Roulette';
      newBlock.instruction = 'Крутите колесо и ответьте на выпавший вопрос!';
      newBlock.items = [
        'What was the most surprising revelation?',
        'How does this relate to contemporary events?',
        'What alternative solution would you propose?'
      ];
      newBlock.eliminateMode = true;
    } else if (type === 'flashcards') {
      newBlock.title = 'Ключевые слова';
      newBlock.cards = [
        { front: 'Key Concept', back: 'Основная идея', example: 'Understanding this key concept will help you grasp the whole lesson.' },
        { front: 'To engage with', back: 'Взаимодействовать', example: 'Students should engage with the material through interactive discussions.' }
      ];
    } else if (type === 'multiple_choice') {
      newBlock.question = 'Вопрос по материалу?';
      newBlock.options = ['Правильный вариант', 'Дистрактор 1', 'Дистрактор 2'];
      newBlock.correct = 0;
    } else if (type === 'gap_fill') {
      newBlock.instruction = 'Вставьте пропущенное слово:';
      newBlock.text = '1. Yesterday she [went] home.\n2. They [have seen] this movie before.';
      newBlock.answers = ['went', 'have seen'];
    } else if (type === 'gap_fill_bank') {
      newBlock.instruction = 'Заполните пропуски словами из банка:';
      newBlock.text = 'Consistent [practice] is the foundation of mastering any foreign [language].';
      newBlock.distractors = ['barrier', 'hesitation'];
    } else if (type === 'matching') {
      newBlock.instruction = 'Соедините слова и их значения:';
      newBlock.pairs = [
        { left: 'Key Concept', right: 'Основное понятие (main idea)' },
        { left: 'To cultivate', right: 'Развивать (develop over time)' },
        { left: 'Perspective', right: 'Точка зрения (viewpoint)' }
      ];
    } else if (type === 'sentence_reorder') {
      newBlock.instruction = 'Соберите предложения из слов:';
      newBlock.sentences = [
        'Consistent daily practice builds speaking fluency.',
        'They decided to explore new ideas together.',
        'Learning languages requires regular practice.'
      ];
      newBlock.sentence = newBlock.sentences[0];
    } else if (type === 'categorization') {
      newBlock.instruction = 'Распределите слова по категориям:';
      newBlock.categories = ['Формальный стиль', 'Разговорный стиль'];
      newBlock.items = [
        { id: 'it-1', text: 'Furthermore', categoryIndex: 0 },
        { id: 'it-2', text: 'Catch you later', categoryIndex: 1 }
      ];
    } else if (type === 'open_input') {
      newBlock.prompt = '💬 Вопрос для обсуждения:\n1. Что вы думаете по этой теме?\n2. Приведите пример из своего опыта.';
    }

    return newBlock;
  };

  const insertedBlock = useRef(null);
  useEffect(() => {
    if (!insertedBlock.current) return;
    document.getElementById('editor-' + insertedBlock.current)?.scrollIntoView({ block: 'start' });
    insertedBlock.current = null;
  }, [lesson]);

  const handleInsertBlockAt = (targetIdx, rawType = 'text', copy = null) => {
    const newBlock = copy ? { ...structuredClone(copy), id: crypto.randomUUID() } : createDefaultBlock(rawType);
    insertedBlock.current = newBlock.id;
    updateLessonState(prev => {
      const pages = [...(prev.pages || [])];
      if (!pages[activePageIndex]) {
        pages[activePageIndex] = { id: 'p1', title: 'Часть 1', blocks: [newBlock] };
      } else {
        const blocks = [...(pages[activePageIndex].blocks || [])];
        blocks.splice(targetIdx, 0, newBlock);
        pages[activePageIndex] = { ...pages[activePageIndex], blocks };
      }
      return { ...prev, pages };
    });
  };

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
    if (!await confirm({ title: 'Удалить блок?', message: 'Упражнение исчезнет со страницы.', confirmText: 'Удалить', danger: true })) return;
    updateLessonState(prev => ({
      ...prev,
      pages: (prev.pages || []).map((p, pIdx) =>
        pIdx === activePageIndex
          ? { ...p, blocks: (p.blocks || []).filter((_, i) => i !== blockIdx) }
          : p
      )
    }));
  };

  const handleOpenAiModal = (block, blockIdx) => {
    const normType = normalizeBlockType(block.type);
    setAiModalTarget({ block: { ...block, type: normType }, blockIdx });

    const isAnchor = normType === 'text' || normType === 'grammar_card' || normType === 'video' || normType === 'audio' || normType === 'link';
    if (isAnchor) {
      setSelectedSourceId(block.id);
    } else {
      const nearestSource = availableSourceBlocks[0];
      setSelectedSourceId(nearestSource ? nearestSource.id : '');
    }

    const isTrueFalseBlock = normType === 'multiple_choice' && Array.isArray(block.options) &&
      block.options.length === 2 && block.options.includes('True') && block.options.includes('False');

    if (isTrueFalseBlock) setSelectedTasks(['true_false']);
    else if (normType === 'grammar_card') setSelectedTasks(['grammar_quiz']);
    else if (normType === 'matching') setSelectedTasks(['matching']);
    else if (normType === 'flashcards') setSelectedTasks(['flashcards']);
    else if (normType === 'categorization') setSelectedTasks(['categorization']);
    else if (normType === 'spinning_wheel') setSelectedTasks(['spinning_wheel']);
    else if (normType === 'sentence_reorder') setSelectedTasks(['sentence_reorder']);
    else if (normType === 'inline_select') setSelectedTasks(['inline_select']);
    else setSelectedTasks(['listening']);
  };

  const toggleTaskSelection = (taskKey) => {
    setSelectedTasks(prev => prev.includes(taskKey) ? prev.filter(t => t !== taskKey) : [...prev, taskKey]);
  };

  const handleExecuteBlockAi = async (explicitActions) => {
    if (!aiModalTarget) return;
    const actionsToRun = Array.isArray(explicitActions) && explicitActions.length > 0 ? explicitActions : selectedTasks;

    if (actionsToRun.length === 0) {
      toast.info('Выберите хотя бы одно задание');
      return;
    }
    setAiGenerating(true);

    try {
      const data = await apiFetch('/api/ai/transform-block', {
        method: 'POST',
        body: JSON.stringify({
          actions: actionsToRun,
          sourceBlock: aiModalTarget.block,
          sourceText: extractLessonContext(selectedSourceId || aiModalTarget.block.id),
          matchingType,
          flashcardType,
          level: modalLevel || lesson.level || 'B1'
        })
      });

      if (data.success && Array.isArray(data.newBlocks)) {
        const blocksWithIds = data.newBlocks.map(b => ({ ...b, id: `ai-${crypto.randomUUID().slice(0, 8)}` }));
        const isSingleFill = actionsToRun.includes('fill_this_block') || actionsToRun.includes('expand_text') || actionsToRun.includes('shorten_text') || actionsToRun.includes('refine_level');

        updateLessonState(prev => ({
          ...prev,
          pages: (prev.pages || []).map((p, pIdx) => {
            if (pIdx !== activePageIndex) return p;
            const currentBlocks = [...(p.blocks || [])];
            if (isSingleFill && blocksWithIds.length > 0) {
              currentBlocks[aiModalTarget.blockIdx] = {
                ...blocksWithIds[0],
                id: aiModalTarget.block.id,
                type: blocksWithIds[0].type || aiModalTarget.block.type
              };
              if (blocksWithIds.length > 1) {
                currentBlocks.splice(aiModalTarget.blockIdx + 1, 0, ...blocksWithIds.slice(1));
              }
            } else {
              currentBlocks.splice(aiModalTarget.blockIdx + 1, 0, ...blocksWithIds);
            }
            return { ...p, blocks: currentBlocks };
          })
        }));

        toast.success(`Добавлено блоков: ${blocksWithIds.length}`);
        setAiModalTarget(null);
      } else {
        toast.error(data.error || 'Не удалось сгенерировать блоки');
      }
    } catch (err) {
      toast.error(err.message || 'Ошибка соединения с AI сервисом');
    } finally {
      setAiGenerating(false);
    }
  };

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
    <div className="space-y-4 w-full min-w-0">
      <div className="bg-white p-3 sm:p-4 rounded-3xl border border-slate-200/90 shadow-xs sm:sticky sm:top-16 z-30 transition">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <div className="w-9 h-9 bg-indigo-50 border border-indigo-100 rounded-xl flex items-center justify-center text-base shadow-2xs shrink-0">
              🧩
            </div>
            <input
              type="text"
              value={lesson.title || ''}
              onChange={e => updateLessonState(prev => ({ ...prev, title: e.target.value }))}
              placeholder="Название урока (Lesson Title)..."
              className="w-full font-extrabold text-sm sm:text-base text-slate-900 outline-none bg-transparent hover:bg-slate-50 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 px-2.5 py-1.5 rounded-xl transition border border-transparent focus:border-slate-200"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
            <select
              value={lesson.level || 'B1'}
              onChange={e => {
                const newLvl = e.target.value;
                updateLessonState(prev => ({ ...prev, level: newLvl }));
                setModalLevel(newLvl);
              }}
              className="px-2.5 py-2 bg-slate-50 border border-slate-200 hover:border-indigo-400 rounded-xl text-xs font-extrabold text-indigo-700 outline-none transition cursor-pointer"
              title="Уровень CEFR"
            >
              <option>A1</option><option>A2</option><option>B1</option><option>B2</option><option>C1</option><option>C2</option>
            </select>

            <input
              type="text"
              value={lesson.folder_name || ''}
              onChange={e => updateLessonState(prev => ({ ...prev, folder_name: e.target.value }))}
              placeholder="Папка..."
              className="w-28 sm:w-32 px-2.5 py-2 bg-slate-50 border border-slate-200 focus:bg-white rounded-xl text-xs font-semibold text-slate-800 outline-none transition"
            />

            <input
              type="text"
              value={lesson.topic || ''}
              onChange={e => updateLessonState(prev => ({ ...prev, topic: e.target.value }))}
              placeholder="Тема..."
              className="w-28 sm:w-32 px-2.5 py-2 bg-slate-50 border border-slate-200 focus:bg-white rounded-xl text-xs font-semibold text-slate-800 outline-none transition"
            />

            <button type="button" className="flex items-center gap-1 py-2 px-3 rounded-xl text-indigo-700 bg-indigo-50 font-bold text-xs"
              onClick={() => setPreview(true)}><Eye size={16}/> Просмотр</button>
            <button
              type="button"
              onClick={onCancel}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition cursor-pointer"
            >
              Отмена
            </button>

            <button
              type="button"
              onClick={() => onSaveLesson({ ...lesson, id: lesson.id || `lesson-${crypto.randomUUID().slice(0, 10)}` })}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-xl text-xs shadow-xs transition cursor-pointer flex items-center gap-1.5"
            >
              <span>💾</span>
              <span>Сохранить</span>
            </button>
          </div>
        </div>
      </div>

      {preview && <LessonPreview lesson={lesson} onClose={() => setPreview(false)} />}
      <BuilderPagesBar
        pages={lesson.pages || []}
        activePageIndex={activePageIndex}
        setActivePageIndex={setActivePageIndex}
        onAddPage={handleAddPage}
        onDeletePage={handleDeletePage}
        onUpdatePageTitle={handleUpdatePageTitle}
        onReorderPages={handleReorderPages}
      />

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 sm:gap-6">
        <BuilderPalette onAddBlock={handleAddBlock} />

        <div className="lg:col-span-3 space-y-2 min-w-0">
          {(activePage.blocks || []).length === 0 ? (
            <div
              onDragOver={(e) => { e.preventDefault(); setDragOverTarget('empty-canvas'); }}
              onDragLeave={() => setDragOverTarget(null)}
              onDrop={(e) => handleUniversalDrop(e, 0, 'divider')}
              className={`bg-white p-10 rounded-3xl border-2 border-dashed transition-all text-center space-y-3 ${
                dragOverTarget === 'empty-canvas' ? 'border-indigo-500 bg-indigo-50/50 scale-101' : 'border-slate-200'
              }`}
            >
              <span className="text-3xl block">🧩</span>
              <p className="font-bold text-slate-600">На этой странице пока нет блоков.</p>
              <p className="text-slate-400 text-xs">
                Кликните любой блок из левой палитры или перетащите его прямо сюда.
              </p>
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
                        className="relative z-10 opacity-0 group-hover/divider:opacity-100 transition-all px-3 py-1 bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-700 rounded-full text-[10px] font-extrabold shadow-2xs flex items-center gap-1 cursor-pointer"
                      >
                        <span>+ Вставить блок сюда</span>
                      </button>
                    )}
                  </div>

                  <div
                    id={'editor-' + block.id}
                    style={{ scrollMarginTop: '14rem' }}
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
                    className={`bg-white p-4 sm:p-6 rounded-3xl border transition-all duration-200 shadow-xs hover:shadow-md relative group ${
                      draggedBlockIdx === idx ? 'opacity-40 border-dashed border-indigo-500 scale-98' : 'border-slate-200/90 hover:border-indigo-300'
                    } ${dragOverTarget === `card-${idx}` ? 'ring-2 ring-indigo-500 ring-offset-2' : ''}`}
                  >
                    <div className="flex justify-between items-center pb-3 mb-3 border-b border-slate-100 flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          onMouseDown={() => setDraggableCardIdx(idx)}
                          onMouseUp={() => setDraggableCardIdx(null)}
                          className="cursor-grab active:cursor-grabbing text-slate-400 hover:text-indigo-600 font-bold px-1.5 py-0.5 rounded text-base select-none hover:bg-indigo-50 transition"
                          title="Потяните для изменения порядка"
                        >
                          ⣿
                        </span>
                        <span className="w-6 h-6 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-xs flex items-center justify-center">#{idx + 1}</span>
                        <span className="font-extrabold text-xs uppercase tracking-wider text-slate-600">
                          {normalizeBlockType(block?.type).replace(/_/g, ' ')}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button type="button" title="Дублировать блок" className="tool" onClick={() => handleInsertBlockAt(idx+1, block.type, block)}><Copy size={16}/></button>
                        <button type="button" title={collapsed[block.id] ? 'Развернуть блок' : 'Свернуть блок'} className="tool"
                          onClick={() => setCollapsed(c => ({ ...c, [block.id]: !c[block.id] }))}>
                          {collapsed[block.id] ? <ChevronDown size={16}/> : <ChevronUp size={16}/>}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenAiModal(block, idx)}
                          className="px-3 py-1.5 bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 hover:opacity-95 text-white font-extrabold rounded-xl shadow-xs transition text-xs flex items-center gap-1.5 cursor-pointer"
                        >
                          <span>Создать с ИИ</span>
                        </button>
                        <button type="button" onClick={() => handleMoveBlock(idx, -1)} disabled={idx === 0} className="p-1.5 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer">▲</button>
                        <button type="button" onClick={() => handleMoveBlock(idx, 1)} disabled={idx === (activePage.blocks?.length || 1) - 1} className="p-1.5 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer">▼</button>
                        <button type="button" onClick={() => handleDeleteBlock(idx)} className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer" title="Удалить блок"><Trash2 size={16}/></button>
                      </div>
                    </div>

                    <div hidden={!!collapsed[block.id]}>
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
                    className="relative z-10 opacity-0 group-hover/bottom:opacity-100 transition-all px-4 py-1.5 bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-700 rounded-full text-xs font-extrabold shadow-2xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>+ Добавить блок в конец</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <BuilderAiModal
        aiModalTarget={aiModalTarget}
        availableSourceBlocks={availableSourceBlocks}
        selectedSourceId={selectedSourceId}
        setSelectedSourceId={setSelectedSourceId}
        selectedTasks={selectedTasks}
        toggleTaskSelection={toggleTaskSelection}
        matchingType={matchingType}
        setMatchingType={setMatchingType}
        flashcardType={flashcardType}
        setFlashcardType={setFlashcardType}
        modalLevel={modalLevel}
        setModalLevel={setModalLevel}
        onExecute={handleExecuteBlockAi}
        onClose={() => setAiModalTarget(null)}
        aiGenerating={aiGenerating}
      />
    </div>
  );
};
