import { Table2, Heading, AlignLeft, BookOpen, Image, Headphones, Video, Link, StickyNote, Layers, CheckCheck, ListChecks, GitMerge, ListFilter, PenLine, Puzzle, WholeWord, Boxes, Disc, MessageSquare } from 'lucide-react';
import React from 'react';

export const BuilderPalette = ({ onAddBlock }) => {
  const handleDragStart = (e, type) => {
    e.dataTransfer.setData('new-block-type', `palette:${type}`);
    e.dataTransfer.setData('text/plain', `palette:${type}`);
    e.dataTransfer.effectAllowed = 'copy';
  };


  const group = (title, items) => (
    <section>
      <h3 className="text-sm font-semibold text-slate-800 mb-2">{title}</h3>
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-1.5">
        {items.map(([type, Icon, label]) => (
          <button key={type} type="button" draggable
            onDragStart={e => handleDragStart(e, type)} onClick={() => onAddBlock(type)}
            className="flex items-center gap-2 text-left text-xs font-medium text-slate-700 bg-slate-50 hover:bg-indigo-50 hover:text-indigo-800 rounded-lg p-2 min-h-11 cursor-grab active:cursor-grabbing">
            <Icon size={16} className="shrink-0 text-indigo-600"/>{label}
          </button>
        ))}
      </div>
    </section>
  );
  return <div className="space-y-5">
    {group('Материалы', [
      ['heading', Heading, 'Заголовок'],
      ['text', AlignLeft, 'Текст'],
      ['table', Table2, 'Таблица'],
      ['grammar_card', BookOpen, 'Грамматика'],
      ['image', Image, 'Картинка'],
      ['audio', Headphones, 'Аудио'],
      ['video', Video, 'Видео'],
      ['link', Link, 'Ссылка'],
      ['teacher_notes', StickyNote, 'Заметки'],
    ])}
    {group('Упражнения', [
      ['flashcards', Layers, 'Карточки'],
      ['true_false', CheckCheck, 'Да или нет'],
      ['multiple_choice', ListChecks, 'Тест'],
      ['matching', GitMerge, 'Пары'],
      ['inline_select', ListFilter, 'Выбор в тексте'],
      ['gap_fill', PenLine, 'Пропуски'],
      ['gap_fill_bank', Puzzle, 'Банк слов'],
      ['sentence_reorder', WholeWord, 'Порядок слов'],
      ['categorization', Boxes, 'Сортировка'],
      ['spinning_wheel', Disc, 'Колесо'],
      ['open_input', MessageSquare, 'Вопрос'],
    ])}
  </div>;
};
