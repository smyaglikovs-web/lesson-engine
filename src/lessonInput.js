export function normalizeBlockType(rawType = '') {
  const t = String(rawType || 'text').toLowerCase().trim();

  if (t === 'header' || t === 'title' || t === 'h1' || t === 'h2' || t === 'h3') return 'heading';
  if (t === 'paragraph' || t === 'reading' || t === 'article' || t === 'content' || t === 'story' || t === 'reading_comprehension' || t === 'reading comprehension') return 'text';
  if (t === 'quiz' || t === 'question' || t === 'true_false' || t === 'true-false' || t === 'true/false' || t === 'mc' || t === 'multiple-choice' || t === 'error-analysis' || t === 'error_analysis') return 'multiple_choice';
  if (t === 'vocab' || t === 'words' || t === 'flashcard' || t === 'cards' || t === 'vocabulary_building' || t === 'vocabulary building') return 'flashcards';
  if (t === 'prompt' || t === 'speaking' || t === 'discussion' || t === 'question_input' || t === 'writing') return 'open_input';
  if (t === 'rule' || t === 'grammar' || t === 'grammar-card' || t === 'grammarcard' || t === 'grammar_focus' || t === 'grammar focus') return 'grammar_card';
  if (t === 'gapfill' || t === 'gap-fill' || t === 'fill_gap' || t === 'fill-in-the-blank' || t === 'fill_in_the_blank') return 'gap_fill';
  if (t === 'gapfill_bank' || t === 'gap-fill-bank' || t === 'word_bank' || t === 'wordbank' || t === 'drag-and-drop' || t === 'drag_and_drop') return 'gap_fill_bank';
  if (t === 'reorder' || t === 'reorder_sentence' || t === 'sentence-reorder' || t === 'unscramble' || t === 'sentence-construction' || t === 'sentence_construction') return 'sentence_reorder';
  if (t === 'categories' || t === 'bucket' || t === 'sorting' || t === 'category') return 'categorization';
  if (t === 'inline' || t === 'inline_select' || t === 'dropdown_select' || t === 'select_gap' || t === 'drop_down' || t === 'inline-select') return 'inline_select';
  if (t === 'wheel' || t === 'roulette' || t === 'spinning_wheel' || t === 'speaking_wheel' || t === 'spinning-wheel') return 'spinning_wheel';
  if (t === 'notes' || t === 'teacher_notes' || t === 'teacher-notes') return 'teacher_notes';
  if (t === 'url' || t === 'link' || t === 'website' || t === 'web_link' || t === 'embed') return 'link';

  if (['gallery','photo','picture'].includes(t)) return 'image';
  if (t === 'sentence_order') return 'sentence_reorder';
  return t;
}

const types = new Set(('heading text image audio video link grammar_card teacher_notes multiple_choice ' +
  'gap_fill gap_fill_bank matching open_input sentence_reorder flashcards inline_select categorization spinning_wheel').split(' '));

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}
const hasText = s => typeof s === 'string' && !!s.trim();
const strings = v => Array.isArray(v) && v.length && v.every(hasText);
const array = v => Array.isArray(v) ? v : [];
function uniqueId(id, used) {
  const key = hasText(id) && /^[\w-]+$/.test(id) && !(id in Object.prototype) && !used.has(id)
    ? id : crypto.randomUUID();
  used.add(key);
  return key;
}

export function choiceFields(b) {
  const binary = /^true[_/-]false$/i.test(b.type);
  const raw = array(b.options ?? b.choices ?? (binary ? ['True','False'] : []));
  const options = raw.map(o => String(o?.text ?? o?.option ?? o?.value ?? (typeof o === 'object' ? '' : o)).trim().replace(/\*$/, '').trim());
  const marked = raw.flatMap((o,i) => o?.correct === true || o?.isCorrect === true || /\*$/.test(String(o?.text ?? o).trim()) ? [i] : []);
  const key = b.correct ?? b.correctIndex ?? b.answer;
  let index = /^\d+$/.test(String(key)) ? Number(key) :
    options.findIndex(opt => key != null && opt.toLowerCase() === String(key).trim().toLowerCase());
  if (marked.length) index = marked.length === 1 && (key == null || index === marked[0]) ? marked[0] : -1;
  return {question:b.question || b.statement || b.prompt || b.text, options,
    correct:index >= 0 && index < options.length ? index : null};
}

export function prepareBlock(input) {
  requireValue(input && typeof input === 'object', 'Нужен объект задания');
  if (String(input.type).toLowerCase() === 'table') {
    const headers=input.headers || input.columns;
    requireValue(Array.isArray(headers) && headers.length>=2 && array(input.rows).length,'Нужны заголовки и строки таблицы');
    const text=[headers,...input.rows].map(row=>{
      requireValue(Array.isArray(row) && row.length===headers.length,'Проверьте число ячеек');
      const cells=row.map(cell=>{
        requireValue(cell===null || ['string','number'].includes(typeof cell),'Проверьте содержимое ячейки');
        const value=String(cell ?? '[?]');
        requireValue(!value.includes('|'),'Знак | разделяет ячейки');
        return value.replace(/\r?\n/g,'<br>');
      });
      return '| '+cells.join(' | ')+' |';
    }).join('\n');
    return prepareBlock({type:/\[.*?\]|_{3,}/.test(text)?'gap_fill':'text',text,
      instruction:input.instruction,answers:input.answers});
  }
  const type = normalizeBlockType(input.type);
  requireValue(types.has(type), 'Неизвестный тип «' + type + '»');
  const b = {...input,type};
  for (const field of ['title','instruction','text','prompt','question','formula','explanation','caption','transcript','url','description','speech','aim']) {
    requireValue(b[field] == null || typeof b[field] === 'string', 'Нужно текстовое поле ' + field);
  }
  if (type === 'multiple_choice') {
    Object.assign(b,choiceFields(input));
    requireValue(hasText(b.question) && strings(b.options) && b.options.length >= 2, 'Проверьте вопрос и варианты');
  } else if (['text','heading','gap_fill','gap_fill_bank','inline_select'].includes(type)) {
    b.text ||= b.content || b.paragraph || array(b.sentences).join('\n');
    requireValue(hasText(b.text),'Отсутствует текст');
    if (type === 'heading') b.level = [1,2,3].includes(Number(b.level)) ? Number(b.level) : 2;
    if (type==='gap_fill' && /_{3,}/.test(b.text)) {
      // A printed exercise may use [word / cue] as a hint next to ___.
      b.text=b.text.replace(/\[([^\]\n]+)\]/g,(token,hint)=>hint.includes(' / ') ? '［'+hint+'］' : token);
    }
    if (type.startsWith('gap_') || type === 'inline_select') {
      let i = 0;
      const keys = array(b.answers);
      const positions = b.text.match(/\[[^\]\n]*\]|_{3,}/g) || [];
      const blanks = positions.filter(s=>/^\[?[?_.\s-]*\]?$/.test(s)).length;
      let blank = 0;
      b.text = b.text.replace(/\[[^\]\n]*\]|_{3,}/g, token => {
        const pos = i++;
        if (!/^\[?[?_.\s-]*\]?$/.test(token)) return token;
        const key = keys.length === positions.length ? keys[pos] : keys.length === blanks ? keys[blank++] : null;
        return hasText(key) && !/[\[\]\n]/.test(key) && !/^[?_.\s-]+$/.test(key) ? '['+key+']' : '[?]';
      });
      requireValue(i > 0,'Обозначьте пропуски через [?] или [ответ]');
      if (type === 'gap_fill_bank' && b.text.includes('[?]')) b.type='gap_fill';
      if (b.type === 'gap_fill') b.answers = [...b.text.matchAll(/\[(.*?)\]/g)].map(m=>m[1]);
      if (type === 'inline_select') requireValue([...b.text.matchAll(/\[(.*?)\]/g)].every(m=>m[1].includes('|') && m[1].split('|').every(hasText)), 'Нужны варианты [one*|two]');
      if (b.distractors != null) requireValue(array(b.distractors) === b.distractors && b.distractors.every(hasText),'Проверьте банк слов');
    }
  } else if (type === 'open_input') {
    b.prompt ||= b.question || b.text;
    requireValue(hasText(b.prompt),'Нет вопроса');
  } else if (type === 'grammar_card') {
    if (typeof b.examples === 'string') b.examples=b.examples.split('\n').filter(hasText);
    requireValue([b.title,b.formula,b.explanation].some(hasText) && (!b.examples || (Array.isArray(b.examples) && b.examples.every(v=>typeof v==='string'))),'Проверьте правило и примеры');
  } else if (type === 'matching') {
    b.pairs=array(b.pairs || b.matches).map(p=>({left:p?.left ?? p?.[0] ?? p?.term,right:p?.right ?? p?.[1] ?? p?.definition}));
    requireValue(b.pairs.length && b.pairs.every(p=>hasText(p.left) && hasText(p.right)),
      'Заполните обе стороны каждой пары');
  } else if (type === 'flashcards') {
    b.cards=array(b.cards || b.flashcards).map(c=>({...c,front:c?.front || c?.word || c?.term,back:c?.back || c?.translation || c?.definition || ''}));
    requireValue(b.cards.length && b.cards.every(c=>hasText(c.front)&&typeof c.back==='string'&&(!c.example||hasText(c.example))),'Проверьте текст карточек');
  } else if (type === 'sentence_reorder') {
    if (!b.sentences?.length && b.sentence) b.sentences=[b.sentence];
    requireValue(strings(b.sentences),'Нужны предложения для сборки');
  } else if (type === 'categorization') {
    requireValue(strings(b.categories) && b.categories.length>1 && array(b.items).length,'Нужны категории и элементы');
    const used=new Set();
    b.items=b.items.map(it=>{
      const index=Number(it?.categoryIndex);
      requireValue(hasText(it?.text) && /^\d+$/.test(String(it.categoryIndex)) && index<b.categories.length,'Укажите категорию каждого элемента');
      return {...it,id:uniqueId(it.id,used),categoryIndex:index};
    });
  } else if (type === 'spinning_wheel') requireValue(strings(b.items),'Нет вариантов для колеса');
  else if (['image','audio','video','link'].includes(type)) {
    const urls=[b.url,...array(b.images).map(i=>i?.url || i),...array(b.tracks).map(i=>i?.audioUrl)].filter(Boolean);
    // Explicit, text-backed device voice is a valid audio option without
    // a fabricated URL. Ordinary/legacy audio still uses the old URL check.
    if(type==='audio'&&b.mode==='device_voice'&&!urls.length)requireValue(hasText(b.transcript),'Введите текст для локального голоса');
    else requireValue(urls.length && urls.every(u=>hasText(u) && /^(https?:\/\/|\/api\/|data:(image|audio)\/)/i.test(u)), 'Проверьте ссылку на материал');
  }
  return b;
}

export function prepareLesson(raw) {
  const source = raw?.lesson ?? raw;
  const pages = Array.isArray(source) ? source : source?.pages?.length ? source.pages :
    source?.slides || [{blocks:source?.blocks || source?.exercises}];
  requireValue(Array.isArray(pages) && pages.length,'Нет страниц');
  const pageIds=new Set(), blockIds=new Set();
  const normalized=(pages.every(p=>p?.type) ? [{blocks:pages}] : pages).map((page,n)=>{
    const rows=page?.blocks || page?.items || page?.exercises;
    requireValue(Array.isArray(rows),'Страница '+(n+1)+' без списка заданий');
    const blocks=rows.flatMap((entry,k)=>{
      try {
        const list=array(entry?.questions).length && normalizeBlockType(entry.type)==='multiple_choice'
          ? entry.questions.map(q=>({...q,type:entry.type})) : [entry];
        return list.map(item=>({...prepareBlock(item),id:uniqueId(item.id,blockIds)}));
      } catch(e) { throw Error('Страница '+(n+1)+', блок '+(k+1)+'. '+e.message); }
    });
    return {id:uniqueId(page.id,pageIds),title:String(page.title || 'Part '+(n+1)),blocks};
  });
  requireValue(blockIds.size,'В файле нет заданий');
  const result={pages:normalized};
  for (const key of ['title','level','description','topic','folder_name']) {
    if (hasText(source[key])) result[key]=source[key];
  }
  return result;
}
