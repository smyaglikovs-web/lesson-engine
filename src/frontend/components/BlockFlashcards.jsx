import React, { useState } from 'react';
import { Layers, Grid2X2, RotateCw, Star, Volume2, ChevronLeft, ChevronRight } from 'lucide-react';
import { apiFetch } from '../utils/api.js';
import { useFeedback } from './ui/FeedbackProvider.jsx';

export const BlockFlashcards = ({ block = {} }) => {
  const { toast } = useFeedback();
  const [flippedMap, setFlippedMap] = useState({});
  const [savedWords, setSavedWords] = useState({});
  const [deckMode, setDeckMode] = useState(false);
  const [cursor, setCursor] = useState(0);
  const cards = Array.isArray(block.cards) ? block.cards : [];

  const handleCardToggle = (idx) => {
    setFlippedMap(prev => ({
      ...prev,
      [idx]: !prev[idx]
    }));
  };

  const handleSaveWord = async (e, card) => {
    e.stopPropagation();
    const frontText = card.front || card.word || 'Word';
    const backText = card.back || card.translation || '';
    const exampleText = card.example || card.sentence || '';

    if (savedWords[frontText]) {
      toast.info(`«${frontText}» уже сохранено в словаре`);
      return;
    }

    setSavedWords(prev => ({ ...prev, [frontText]: true }));

    try {
      const studentId = localStorage.getItem('ls_student_id') || 'guest';
      await apiFetch('/api/dictionary/add', {
        method: 'POST',
        body: JSON.stringify({
          studentId,
          word: frontText,
          translation: backText,
          example: exampleText
        })
      });
      toast.success(`«${frontText}» сохранено в словарь!`);
    } catch {
      setSavedWords(prev => ({ ...prev, [frontText]: false }));
      toast.error('Ошибка сохранения в словарь');
    }
  };

  const speakText = (text, lang = 'en-US') => {
    if ('speechSynthesis' in window && text) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang;
      utterance.rate = 0.9;
      window.speechSynthesis.speak(utterance);
    }
  };

  if (cards.length === 0) return null;

  const at = Math.min(cursor,cards.length-1);
  function step(next) {
    setCursor(next);setFlippedMap(prev=>({...prev,[next]:false}));
  }
  return <div className="pe-task pe-deck">
    <div className="pe-deck-head"><div>
      <span className="pe-kicker"><Layers size={14} aria-hidden="true"/> Vocabulary cards</span>
      <h4>{block.title || 'Словарная колода'}</h4>
    </div><div className="pe-mode" aria-label="Вид колоды">
      <button type="button" aria-pressed={!deckMode} onClick={()=>setDeckMode(false)}><Grid2X2 size={15}/>Все</button>
      <button type="button" aria-pressed={deckMode} onClick={()=>setDeckMode(true)}><Layers size={15}/>По одной</button>
    </div></div>
    <p className="pe-hint">Вспомните значение, затем переверните карточку. Звезда добавит слово в словарь.</p>
    <div className={'pe-cardgrid'+(deckMode?' pe-cardgrid-solo':'')}>
      {cards.map((card,idx)=>{
        if(deckMode && idx!==at)return null;
        const flipped=Boolean(flippedMap[idx]);
        const front=String(card.front||card.word||'Word'),back=String(card.back||card.translation||'Обсудите значение с преподавателем');
        const example=card.example||card.sentence||'';
        return <article className="pe-vocab-card" key={idx} data-variant={idx%4} data-flipped={flipped}>
          <div className="pe-cardtools"><span className="pe-cardno">{String(idx+1).padStart(2,'0')} / {String(cards.length).padStart(2,'0')}</span>
            <button type="button" className="pe-tool" title={savedWords[front]?'Сохранено в словарь':'Сохранить в словарь'} aria-label={'Сохранить в словарь: '+front} aria-pressed={Boolean(savedWords[front])} onClick={e=>handleSaveWord(e,card)}><Star size={16} fill={savedWords[front]?'currentColor':'none'}/></button>
            <button type="button" className="pe-tool" title="Прослушать произношение" aria-label={'Прослушать произношение: '+front} onClick={()=>speakText(front,block.lang||'en-US')}><Volume2 size={16}/></button>
          </div>
          <button type="button" className="pe-flip" aria-pressed={flipped} aria-label={`Flashcard ${idx+1}: ${flipped?back:front}`} onClick={()=>handleCardToggle(idx)}>
            <span className="pe-side">{flipped?'Перевод':'Слово / фраза'}</span>
            <strong>{flipped?back:front}</strong>
            {example && <span className="pe-example">{example}</span>}
            <span className="pe-flipcue"><RotateCw size={13}/>Перевернуть</span>
          </button>
        </article>;
      })}
    </div>
    {deckMode && <div className="pe-deck-nav">
      <button type="button" data-pe-action="reset" disabled={at===0} onClick={()=>step(at-1)} aria-label="Предыдущая карточка"><ChevronLeft size={17}/></button>
      <span aria-live="polite">Карточка {at+1} из {cards.length}</span>
      <button type="button" data-pe-action="primary" disabled={at===cards.length-1} onClick={()=>step(at+1)} aria-label="Следующая карточка"><ChevronRight size={17}/></button>
    </div>}
  </div>;
};
