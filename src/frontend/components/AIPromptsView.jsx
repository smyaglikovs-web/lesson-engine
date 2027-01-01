import { ZaiDiagnostic } from './ZaiDiagnostic.jsx';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, Check, ClipboardCopy, MessageCircle, Sparkles } from 'lucide-react';

const PROMPT_TEMPLATES = [
  {
    id: 1,
    category: 'Full PPP Lesson',
    title: '📖 Transform Textbook / PDF / Transcript into 5-Page Lesson',
    description: 'Convert any PDF page, article, or video transcript into a complete 5-page CELTA-style lesson with Lead-in, Gist, PPP Grammar, Practice, and Production.',
    prompt: `You are a world-class CELTA/DELTA ELT Methodologist.
Convert the following source material into a complete 5-Page Interactive Lesson in JSON format matching CEFR Level [A1/A2/B1/B2/C1].

STRICT METHODOLOGICAL PIPELINE:
- Page 1: Lead-in Discussion (open_input) + Vocabulary Flashcards (flashcards) + Core Reading Text/Script (text).
- Page 2: Gist Comprehension (multiple_choice) + Fact/Date Matching (matching) + 5 True/False Questions (multiple_choice).
- Page 3: Grammar Presentation Rule (grammar_card) + Collocation Matching (matching).
- Page 4: Word Bank Gap Fill (gap_fill_bank) + Transformation Gap Fill (gap_fill).
- Page 5: Speaking Discussion (open_input) + Creative Roleplay/Retelling (open_input) + Homework Practice (gap_fill).

STRICT RULES:
1. 100% Target Language Policy: All text, questions, and instructions MUST be in English (except optional Russian translations on flashcard backs).
2. Minimum 5-8 items per exercise block.
3. Return ONLY valid JSON format.

Source Text/Material:
[PASTE TEXT OR TRANSCRIPT HERE]`
  },
  {
    id: 2,
    category: 'Grammar & Vocabulary',
    title: '🎯 CEFR-Targeted Grammar & Vocabulary Drill Generator',
    description: 'Generate level-bound grammar cards and exercises based on the CEFR Grammar Matrix (A1 to C1).',
    prompt: `Create an interactive grammar & vocabulary practice unit for CEFR Level [B1] on the topic "[Target Topic, e.g. Conditionals or Business Travel]".

REQUIREMENTS:
1. Include a 'grammar_card' block with Formula, Explanation, and 3 Contextual Examples.
2. Include a 'matching' block with 8 target collocation/synonym pairs.
3. Include a 'gap_fill_bank' block with 6 sentences and 3 distractor words.
4. Include a 'gap_fill' block with 6 sentence transformations.
5. All exercises must strictly target CEFR Level [B1] grammar and vocabulary.

Return ONLY valid JSON format.`
  },
  {
    id: 3,
    category: 'Speaking & Video',
    title: '🎥 YouTube Video Transcript Exploitation Unit',
    description: 'Extract comprehension questions, key vocabulary, and debate prompts from any video transcript.',
    prompt: `Act as a TEFL Materials Writer. Exploit this video transcript for a 45-minute communicative lesson:

1. Extract 6 key B2-level idioms/phrases into 'flashcards' (word, translation, example sentence).
2. Create 5 'multiple_choice' listening comprehension questions with explanations.
3. Create 1 'gap_fill_bank' exercise using key lines from the transcript.
4. Create 3 'open_input' debate/speaking discussion questions.

Return ONLY valid JSON format.

Transcript:
[PASTE YOUTUBE TRANSCRIPT HERE]`
  }
];

const notes = [
  { title: 'Урок из материала', description: 'Преобразуйте статью, PDF или расшифровку видео в полноценный урок из пяти страниц.', icon: BookOpen, tone: 'yellow' },
  { title: 'Грамматика и словарь', description: 'Создайте упражнения на заданную тему и уровень CEFR, с пояснениями и тренировкой.', icon: Sparkles, tone: 'green' },
  { title: 'Разговорная практика по видео', description: 'Используйте расшифровку видео для вопросов на понимание, лексики и обсуждения.', icon: MessageCircle, tone: 'lavender' },
];

export const AIPromptsView = ({ onCreateLesson, isOwner = false }) => {
  const [copyState, setCopyState] = useState(null);
  const timers = useRef(null);
  const fields = useRef({});
  useEffect(() => () => clearTimeout(timers.current), []);

  const handleCopy = async (id, text) => {
    clearTimeout(timers.current);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Буфер обмена недоступен');
      await navigator.clipboard.writeText(text);
      setCopyState({ id, status: 'copied' });
      timers.current = setTimeout(()=>setCopyState(null),2500);
    } catch {
      setCopyState({ id, status: 'manual' });
      const field = fields.current[id];
      if (field) {
        field.closest('details').open = true;
        field.focus();
        field.select();
      }
    }
  };

  return <div className="paper-section">
    <header className="paper-page-heading">
      <p className="library-kicker"><span aria-hidden="true"/> Инструменты / AI</p>
      <h1>Идеи для <em>AI-уроков</em><span aria-hidden="true">.</span></h1>
      <p>Готовые запросы для языковой модели, на основе ваших материалов.</p>
    </header>
    <section className="paper-ai-workflow" aria-label="Как использовать шаблоны">
      <div>
        <span className="paper-mini-label">Сценарий работы</span>
        <h2>От идеи до урока</h2>
      </div>
      <ol><li><b>1</b> Выберите шаблон</li><li><b>2</b> Замените поля в запросе в своей AI-модели</li><li><b>3</b> Проверьте и импортируйте JSON в конструктор</li></ol>
      {onCreateLesson && <button className="paper-primary" onClick={onCreateLesson}>Открыть конструктор <ArrowUpRight size={17}/></button>}
    </section>
    {isOwner && <ZaiDiagnostic />}
    <div className="paper-prompt-stack">
      {PROMPT_TEMPLATES.map((item, index) => {
        const { title,description,icon:Icon,tone } = notes[index];
        const copied = copyState?.id===item.id && copyState.status==='copied';
        const manual = copyState?.id===item.id && copyState.status==='manual';
        return <article key={item.id} className="paper-prompt-card">
          <div className="paper-prompt-intro">
            <span className="paper-stamp-icon" data-tone={tone}><Icon size={24} aria-hidden="true"/></span>
            <div className="min-w-0"><span className="paper-category">{item.category}</span><h2>{title}</h2><p>{description}</p></div>
            <button type="button" className="paper-primary paper-copy" aria-label={'Копировать запрос: '+title} onClick={() => handleCopy(item.id,item.prompt)}>{copied ? <Check size={18}/> : <ClipboardCopy size={18}/>} {copied ? 'Скопировано' : 'Копировать'}</button>
          </div>
          <details className="paper-prompt-details">
            <summary>Текст запроса <span>English</span></summary>
            <p className="paper-prompt-hint">Замените поля в квадратных скобках своими данными.</p>
            <textarea readOnly aria-label={'Текст запроса: '+title} rows={10} value={item.prompt} ref={el => { fields.current[item.id]=el; }} spellCheck={false} />
          </details>
          <div className="paper-copy-status" role="status">{copied && 'Запрос в буфере обмена.'}{manual && 'Автоматическое копирование недоступно. Текст выделен — используйте Ctrl+C или ⌘C.'}</div>
        </article>;
      })}
    </div>
  </div>;
};
