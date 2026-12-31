import { normalizeBlockType } from '../../../lessonInput.js';

// A legacy root-level blocks array must be converted before the first draft is saved.
export function seedBuilderLesson(lesson) {
  if (Array.isArray(lesson.pages) && lesson.pages.length) return lesson;
  return { ...lesson, pages: [{ id: 'p1', title: 'Часть 1', blocks: Array.isArray(lesson.blocks) ? lesson.blocks : [] }] };
}

// Templates are ordinary editable lesson blocks: they require no new storage or AI service.
const templates = [
  {
    id: 'cafe', title: 'Заказ в кафе', level: 'A2',
    description: 'Разминка, подсказка учителю и диалог со сменой ролей.',
    blocks: [
      { type: 'inline_select', instruction: 'Before you order · Choose the words that fit.',
        text: '1. I would [like*|wanting] a cup of tea, please.\n2. How [much*|many] is a small coffee?' },
      { type: 'teacher_notes', aim: 'Ученик вежливо заказывает напиток, уточняет цену и реагирует на замену. Затем поменяйтесь ролями.',
        speech: 'Welcome! What would you like? Oh, sorry, we’re out of that today. Would you like something else?' },
      { type: 'open_input', prompt: 'At the café · You are the customer. Order a drink, ask the price and choose an alternative if it is sold out. Then swap roles.\nAfter the conversation, write one phrase you want to use again.',
        placeholder: 'One phrase I want to use again: …' }
    ]
  },
  {
    id: 'directions', title: 'Слова и маршрут', level: 'A2',
    description: 'Карточки, подсказка учителю, банк слов и объяснение маршрута.',
    blocks: [
      { type: 'flashcards', title: 'Finding your way',
        cards: [
          { front: 'go straight', back: 'идти прямо', example: 'Go straight for two blocks.' },
          { front: 'turn left', back: 'повернуть налево', example: 'Turn left at the bridge.' },
          { front: 'opposite', back: 'напротив', example: 'The museum is opposite the park.' },
          { front: 'traffic lights', back: 'светофор', example: 'Stop at the traffic lights.' }
        ] },
      { type: 'teacher_notes', aim: 'Ученик вспоминает четыре выражения, а затем самостоятельно объясняет маршрут. Сначала попросите не переворачивать карточки и дать перевод по памяти. После задания с банком слов закройте его и попросите дать инструкции без подсказок.',
        speech: 'Can you tell me how to get to the museum from your home? Now give me a different route.' },
      { type: 'gap_fill_bank', instruction: 'Use each phrase once to complete these directions.',
        text: '1. Don’t turn here: [go straight].\n2. Don’t turn right; [turn left] instead.\n3. The museum faces the library and is [opposite] it.\n4. Stop when the [traffic lights] turn red.',
        distractors: ['next to', 'turn right'] },
      { type: 'open_input', prompt: 'Give your teacher directions from a hotel to a park. Use at least three phrases from the lesson. Then ask for directions to another place.\nWrite the key instructions from your route.',
        placeholder: 'First, go straight …' }
    ]
  },
  {
    id: 'debate', title: 'Мини-дебаты', level: 'B1–B2',
    description: 'Фразы для аргументации, игровое колесо, смена позиции и итог.',
    blocks: [
      { type: 'text', text: '**Mini-debate: Should students have homework every day?**\nUseful phrases: In my opinion, … / One reason is … / I see your point, but … / For example, … / On the other hand, …' },
      { type: 'teacher_notes', aim: 'Ученик формулирует мнение, приводит пример и отвечает на контраргумент. После первого ответа попросите защитить противоположную позицию, дайте короткую обратную связь по связности и аргументации.',
        speech: 'Can you give a specific example? I see your point, but what about students who are already tired? Now try to defend the other side.' },
      { type: 'spinning_wheel', title: 'Spin and respond', instruction: 'Spin the wheel. Speak for 30 seconds, using a linking phrase.',
        items: ['Give one benefit of daily homework.', 'Give one possible problem.', 'Suggest an alternative to daily homework.', 'Imagine a classmate disagrees. How would you reply?'],
        eliminateMode: true },
      { type: 'open_input', prompt: 'What homework policy would you choose? Write your position, one reason, and one example. Acknowledge one reasonable point from the other side.',
        placeholder: 'In my opinion …' }
    ]
  }
];

export const LESSON_TEMPLATES = templates.map(({blocks, ...metadata}) => ({...metadata, blockCount: blocks.length}));

export function createLessonTemplate(templateId) {
  const template = templates.find(item => item.id === templateId);
  if (!template) throw new Error('Неизвестный шаблон урока');
  return structuredClone(template.blocks).map(block => ({ ...block, id: 'b-' + crypto.randomUUID() }));
}

export function cafeConversationBlocks() {
  return createLessonTemplate('cafe');
}

export function insertBuilderBlocks(lesson, pageIndex, position, blocks) {
  const page = lesson.pages[pageIndex];
  const current = page.blocks || [];
  const next = [...current.slice(0, position), ...blocks, ...current.slice(position)];
  return { ...lesson, pages: lesson.pages.map((p, i) => i === pageIndex ? { ...page, blocks: next } : p) };
}

export function createDefaultBlock(rawType) {
  const type = normalizeBlockType(rawType);
  const newBlock = { id: `b-${crypto.randomUUID().slice(0, 8)}`, type };

  if (rawType === 'table') {
    newBlock.type = 'gap_fill';
    newBlock.instruction = 'Complete the table.';
    newBlock.text = '| Item | Notes | Year |\n| 1 | [?] | [?] |\n| 2 | [?] | [?] |';
  } else if (rawType === 'true_false') {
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
}

// Empty editable counterparts of the teaching examples. They deliberately have
// no guessed answers. The save preflight asks teachers to complete them.
export function createEmptyBlock(rawType) {
  const b=createDefaultBlock(rawType);
  const fields={
    heading:{text:''},text:{text:''},grammar_card:{title:'',formula:'',explanation:'',examples:[]},
    teacher_notes:{aim:'',speech:''},image:{url:'',caption:'',images:[]},audio:{title:'',url:'',transcript:'',tracks:[]},
    video:{title:'',url:'',transcript:''},link:{title:'',url:'',description:''},
    flashcards:{title:'',cards:[{front:'',back:'',example:''}]},
    multiple_choice:{question:'',options:rawType==='true_false'?['True','False']:['',''],correct:null,explanation:''},
    matching:{instruction:'',pairs:[{left:'',right:''}]},inline_select:{instruction:'',text:''},
    gap_fill:{instruction:'',text:'',answers:[]},gap_fill_bank:{instruction:'',text:'',distractors:[]},
    sentence_reorder:{instruction:'',sentence:'',sentences:['']},categorization:{instruction:'',categories:['',''],items:[{id:'it-'+crypto.randomUUID(),text:'',categoryIndex:0}]},
    spinning_wheel:{title:'',instruction:'',items:[]},open_input:{prompt:'',placeholder:''}
  };
  if(rawType==='table')return {...b,instruction:'',text:'| Item | Answer |\n| 1 | [?] |',answers:[]};
  return {...b,...fields[b.type]};
}
