import { normalizeBlockType } from '../../../lessonInput.js';

// Shared metadata keeps the teacher's tile palette and the lesson canvas visually aligned.
export const BLOCK_GROUPS = [
  { title: 'Материал и объяснение', tone: 'violet', items: [
    ['heading', 'Заголовок', 'Раздел урока'],
    ['text', 'Текст', 'Чтение'],
    ['table', 'Таблица', 'Структура и пропуски'],
    ['grammar_card', 'Грамматика', 'Правило и примеры'],
    ['teacher_notes', 'Заметки', 'Только учителю']
  ] },
  { title: 'Смотреть и слушать', tone: 'peach', items: [
    ['image', 'Картинка', 'Визуальный контекст'],
    ['audio', 'Аудио', 'Аудирование'],
    ['video', 'Видео', 'Видеоразбор'],
    ['link', 'Ссылка', 'Внешний ресурс']
  ] },
  { title: 'Активная практика', tone: 'lime', items: [
    ['flashcards', 'Карточки', 'Словарь'],
    ['true_false', 'Да или нет', 'Согласие и проверка'],
    ['multiple_choice', 'Тест', 'Выбор ответа'],
    ['matching', 'Пары', 'Найти соответствия'],
    ['inline_select', 'Выбор в тексте', 'Понимание контекста'],
    ['gap_fill', 'Пропуски', 'Вспомнить слово'],
    ['gap_fill_bank', 'Банк слов', 'Слова в контексте'],
    ['sentence_reorder', 'Порядок слов', 'Построить фразу'],
    ['categorization', 'Сортировка', 'Разложить по группам']
  ] },
  { title: 'Разговор и творчество', tone: 'coral', items: [
    ['spinning_wheel', 'Колесо', 'Игровой разговор'],
    ['open_input', 'Вопрос', 'Свободный ответ']
  ] }
];
const presentations = new Map(BLOCK_GROUPS.flatMap(group => group.items.map(([kind, label, detail]) =>
  [kind, { label, detail, tone: group.tone }])));

export function blockPresentation(type) {
  return presentations.get(type) || presentations.get(normalizeBlockType(type)) ||
    { label: String(type || 'Блок').replace(/_/g, ' '), detail: 'Материал урока', tone: 'violet' };
}
