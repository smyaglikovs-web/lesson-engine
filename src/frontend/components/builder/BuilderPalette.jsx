import { Plus, LayoutTemplate, Table2, Heading, AlignLeft, BookOpen, Image, Headphones, Video, Link, StickyNote, Layers, CheckCheck, ListChecks, GitMerge, ListFilter, PenLine, Puzzle, WholeWord, Boxes, Disc, MessageSquare, Search, X, ArrowUpRight, Sparkles } from 'lucide-react';
import React, { useId, useState } from 'react';
import { LESSON_TEMPLATES } from './lessonBuilder.js';
import { BLOCK_GROUPS } from './blockPresentation.js';
import { canGenerate } from './builderAi.js';

const ICONS = {
  heading: Heading, text: AlignLeft, table: Table2, grammar_card: BookOpen, image: Image,
  audio: Headphones, video: Video, link: Link, teacher_notes: StickyNote, flashcards: Layers,
  true_false: CheckCheck, multiple_choice: ListChecks, matching: GitMerge, inline_select: ListFilter,
  gap_fill: PenLine, gap_fill_bank: Puzzle, sentence_reorder: WholeWord, categorization: Boxes,
  spinning_wheel: Disc, open_input: MessageSquare
};

export const BuilderPalette = ({ onAddBlock, onAddTemplate, onGenerateBlock, onDragPaletteStart, onDragPaletteEnd }) => {
  const selectId = useId();
  const [templateId, setTemplateId] = useState(LESSON_TEMPLATES[0].id);
  const [query, setQuery] = useState('');
  const [mode,setMode]=useState('manual');
  const [blank,setBlank]=useState(false);
  const template = LESSON_TEMPLATES.find(item => item.id === templateId);
  const search = query.toLowerCase().trim();
  const matchingGroups = BLOCK_GROUPS.map(group => ({ ...group, items: group.items.filter(
    item => !search || [group.title, ...item].join(' ').toLowerCase().includes(search)
  ) })).filter(group => group.items.length);

  const handleDragStart = (e, type) => {
    e.dataTransfer.setData('new-block-type', `palette:${type}${blank?':blank':''}`);
    e.dataTransfer.setData('text/plain', `palette:${type}${blank?':blank':''}`);
    e.dataTransfer.effectAllowed = 'copy';
    onDragPaletteStart?.(type,blank);
  };

  return <div className="studio-palette">
    <div className="studio-palette-intro">
      <span className="studio-kicker">Библиотека блоков</span>
      <h2>Соберите урок</h2>
      <p>{mode==='manual'?'Выберите блок или перетащите его на страницу.':'Выберите тип. ИИ сначала покажет вариант, а не изменит урок.'}</p>
    </div>

    <div className="lego-palette-mode" role="group" aria-label="Способ добавления блока">
      <button type="button" aria-pressed={mode==='manual'} onClick={()=>setMode('manual')}><Plus size={16}/> Вручную</button>
      <button type="button" aria-pressed={mode==='ai'} onClick={()=>setMode('ai')}><Sparkles size={16}/> Создать с ИИ</button>
    </div>
    {mode==='manual'&&<label className="lego-palette-blank"><input type="checkbox" checked={blank} onChange={e=>setBlank(e.target.checked)}/> Начинать с пустых полей</label>}
    {mode==='ai'&&<p className="lego-palette-hint">Медиа и ссылки остаются ручными. Ответы ИИ нужно проверить.</p>}
    <section className="studio-template">
      <div className="studio-template-kicker">
        <LayoutTemplate size={17} aria-hidden="true" /> Сценарии 1:1 <span>3 готовых</span>
      </div>
      <div className="studio-template-body">
        <label htmlFor={selectId}>Готовый фрагмент урока</label>
        <select id={selectId} value={templateId} onChange={event => setTemplateId(event.target.value)}>
          {LESSON_TEMPLATES.map(item => <option key={item.id} value={item.id}>{item.title} · {item.level}</option>)}
        </select>
        <p>{template.description}</p>
        <button type="button" onClick={() => onAddTemplate(templateId)}>
          <Plus size={17} aria-hidden="true" /> {template.blockCount} блока на страницу <ArrowUpRight size={14} aria-hidden="true" />
        </button>
      </div>
    </section>

    <div className="studio-search">
      <Search size={17} aria-hidden="true" />
      <input type="search" aria-label="Найти блок" placeholder="Найти блок…" value={query} onChange={event => setQuery(event.target.value)} />
      {query && <button type="button" aria-label="Очистить поиск" onClick={() => setQuery('')}><X size={15}/></button>}
    </div>
    {matchingGroups.length === 0 && <p className="studio-palette-empty" role="status">Блоки не найдены. Попробуйте другое слово.</p>}
    {matchingGroups.map(group => <section key={group.title} className="studio-tile-group" data-tone={group.tone}>
      <h3>{group.title}<span>{group.items.length}</span></h3>
      <div className="studio-tile-grid">
        {group.items.map(([type, label, detail]) => {
          const Icon = ICONS[type];
          return <button key={type} type="button" title={mode==='ai'&&!canGenerate(type)?'Только вручную':detail}
            disabled={mode==='ai'&&!canGenerate(type)} draggable={mode==='manual'}
            aria-label={mode==='ai'?`Сгенерировать: ${label}`:undefined}
            onDragStart={e => mode==='manual'&&handleDragStart(e, type)} onDragEnd={onDragPaletteEnd} onClick={() => mode==='ai'?onGenerateBlock(type):onAddBlock(type,blank)}
            className="studio-tile">
            <span className="studio-tile-icon" aria-hidden="true"><Icon size={20} strokeWidth={2}/></span>
            <span className="studio-tile-text"><strong>{label}</strong><small>{detail}</small></span>
            {mode==='ai'?<Sparkles className="studio-tile-add" size={14} aria-hidden="true"/>:<Plus className="studio-tile-add" size={14} aria-hidden="true"/>}
          </button>;
        })}
      </div>
    </section>)}
  </div>;
};
