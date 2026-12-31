import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, LayoutGrid, List, RotateCw, Search, Trash2, Volume2, X, Zap } from 'lucide-react';
import { apiFetch } from '../utils/api.js';
import { normalizePracticeWords, MAX_VOCAB_PACK_WORDS } from '../utils/vocabPractice.js';
import { useFeedback } from './ui/FeedbackProvider.jsx';
import './vocabulary-paper.css';
import './vocab-practice-studio.css';

const text = value => typeof value === 'string' ? value.trim() : '';

export const DictionaryView = ({ onLaunchTrainer, onBack }) => {
  const { toast, confirm } = useFeedback();
  const [words, setWords] = useState([]);
  const [status, setStatus] = useState('loading');
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('recent');
  const [translatedOnly, setTranslatedOnly] = useState(false);
  const [viewMode, setViewMode] = useState('flashcards');
  const [flippedMap, setFlippedMap] = useState({});
  const [deleting, setDeleting] = useState(null);
  const [picking, setPicking] = useState(false);
  const [chosenKeys, setChosenKeys] = useState([]);
  const searchRef = useRef(null);

  useEffect(() => {
    let current = true;
    setStatus('loading');
    setWords([]);
    setFlippedMap({});
    const studentId = localStorage.getItem('ls_student_id') || '';
    apiFetch(`/api/dictionary?studentId=${encodeURIComponent(studentId)}`)
      .then(data => {
        if (!Array.isArray(data)) throw Error('Invalid dictionary');
        if (current) { setWords(data.filter(item => item && text(item.word))); setStatus('ready'); }
      })
      .catch(() => { if (current) setStatus('error'); });
    return () => { current = false; };
  }, [attempt]);

  useEffect(() => () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }, []);

  const handleDeleteWord = async item => {
    const allow = await confirm({ title: 'Удалить слово?', message: `«${text(item.word)}» исчезнет из твоего словаря.`, confirmText: 'Удалить', danger: true });
    if (!allow) return;
    setDeleting(item.id);
    try {
      const studentId = localStorage.getItem('ls_student_id') || '';
      await apiFetch(`/api/dictionary/${encodeURIComponent(item.id)}?studentId=${encodeURIComponent(studentId)}`, { method: 'DELETE' });
      setWords(prev => prev.filter(w => w.id !== item.id));
      setFlippedMap(prev => { const next = { ...prev }; delete next[item.id]; return next; });
      toast.success('Слово удалено из словаря');
    } catch { toast.error('Не удалось удалить слово. Повтори попытку.'); }
    finally { setDeleting(null); }
  };

  const speakText = word => {
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) {
      toast.info('В этом браузере нет встроенной озвучки.');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(word);
      utterance.lang = 'en-US';
      utterance.rate = 0.9;
      utterance.onerror = e => { if (!['interrupted', 'canceled'].includes(e.error)) toast.info('Не удалось воспроизвести произношение.'); };
      window.speechSynthesis.speak(utterance);
    } catch { toast.info('Не удалось воспроизвести произношение.'); }
  };

  const filteredWords = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const result = words.filter(w => (!translatedOnly || text(w.translation)) &&
      (!query || [w.word, w.translation, w.example].some(value => text(value).toLocaleLowerCase().includes(query))));
    return sort === 'alphabetical' ? result.sort((a,b) => text(a.word).localeCompare(text(b.word), 'en', { sensitivity: 'base' })) : result;
  }, [words, search, translatedOnly, sort]);

  const trainingWords = useMemo(() => normalizePracticeWords(filteredWords), [filteredWords]);
  const selectionKey = item => JSON.stringify([item.word, item.translation]);
  const chosenWords = trainingWords.filter(item => chosenKeys.includes(selectionKey(item)));
  const launch = () => { if (!onLaunchTrainer || !trainingWords.length) return; if (trainingWords.length > MAX_VOCAB_PACK_WORDS) { setPicking(true); setChosenKeys([]); } else onLaunchTrainer(trainingWords); };
  function toggleTrainingWord(item) {
    const key = selectionKey(item); const visible = chosenWords.map(selectionKey);
    setChosenKeys(visible.includes(key) ? visible.filter(value => value !== key) : visible.length < MAX_VOCAB_PACK_WORDS ? [...visible, key] : visible);
  }
  const clearFilters = () => { setSearch(''); setTranslatedOnly(false); searchRef.current?.focus(); };
  const filterActive = Boolean(search.trim() || translatedOnly);

  const wordActions = item => (
    <div className="vp-word-actions">
      <button type="button" className="vp-icon-button" aria-label={`Прослушать ${text(item.word)}`} title="Прослушать произношение"
        onClick={() => speakText(item.word)}><Volume2 size={19} aria-hidden="true"/></button>
      {item.id && <button type="button" className="vp-icon-button vp-delete" aria-label={`Удалить ${text(item.word)} из словаря`}
        title="Удалить из словаря" disabled={deleting !== null} onClick={() => handleDeleteWord(item)}><Trash2 size={18} aria-hidden="true"/></button>}
    </div>
  );

  return (
    <section className="vp-root vp-dictionary" aria-labelledby="dictionary-title">
      <header className="vp-dictionary-hero">
        <div className="vp-dictionary-copy">
          {onBack && <button type="button" className="vp-back vp-back--light" onClick={onBack}><ArrowLeft size={16}/> Назад</button>}
          <span className="vp-tape">МОЯ КОЛЛЕКЦИЯ</span>
          <h1 id="dictionary-title">Мой словарь.</h1>
          <p>Слова с уроков: переворачивай карточки и слушай произношение.</p>
          <button type="button" className="vp-primary vp-primary--sun" disabled={!trainingWords.length || status !== 'ready' || !onLaunchTrainer} onClick={launch}>
            <Zap size={19} aria-hidden="true"/> Vocab Trainer ({trainingWords.length}) <ArrowRight size={19} aria-hidden="true"/>
          </button>
          {status === 'ready' && <p className="vp-training-note">{filterActive ? 'Найденные слова.' : 'Все слова словаря.'} Раунды по 10 слов; результат личный. Слова без перевода доступны для подходящих аудиозаданий.</p>}
          {status === 'ready' && trainingWords.length > 0 && <button type="button" className="vs-dict-select" aria-expanded={picking} onClick={() => { setPicking(value => !value); setChosenKeys([]); }}>{picking ? 'Закрыть выбор' : 'Выбрать отдельные слова'}</button>}
        </div>
        <div className="vp-index-art" aria-hidden="true">
          <span className="vp-index-page"/>
          <span className="vp-index-paper">Aa<span>YOUR WORDS</span></span>
          <span className="vp-index-sticker">→</span>
        </div>
      </header>

      <div className="vp-toolbar">
        <div className="vp-toolbar-search">
          <label htmlFor="dictionary-search">Поиск по словарю</label>
          <div className="vp-search-field"><Search size={20} aria-hidden="true"/><input ref={searchRef} id="dictionary-search" value={search} onChange={e => setSearch(e.target.value)}
            type="search" placeholder="Слово, перевод или пример"/>
            {search && <button type="button" className="vp-icon-button" aria-label="Очистить поиск" onClick={() => { setSearch(''); searchRef.current?.focus(); }}><X size={18}/></button>}
          </div>
        </div>
        <div className="vp-sort">
          <label htmlFor="dictionary-sort">Порядок</label>
          <select id="dictionary-sort" value={sort} onChange={e => setSort(e.target.value)}><option value="recent">Сначала новые</option><option value="alphabetical">По алфавиту</option></select>
        </div>
        <div role="group" aria-label="Вид словаря" className="vp-segments">
          <button type="button" aria-pressed={viewMode === 'flashcards'} onClick={() => setViewMode('flashcards')}><LayoutGrid size={18}/> Карточки</button>
          <button type="button" aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')}><List size={18}/> Список</button>
        </div>
        <label className="vp-checkbox"><input type="checkbox" checked={translatedOnly} onChange={e => setTranslatedOnly(e.target.checked)}/> Только с переводом</label>
      </div>

      {picking && status === 'ready' && <section className="vs-dict-picker" aria-labelledby="dictionary-practice-selection"><h2 id="dictionary-practice-selection">Соберите свой раунд</h2><p>Выберите до {MAX_VOCAB_PACK_WORDS} слов из текущего поиска или тренируйте все {trainingWords.length} по раундам. Ничего из словаря не удаляется.</p><div className="vs-dict-actions"><button type="button" className="vp-secondary" disabled={!trainingWords.length} onClick={() => setChosenKeys(trainingWords.slice(0, MAX_VOCAB_PACK_WORDS).map(selectionKey))}>Выбрать первые {Math.min(trainingWords.length, MAX_VOCAB_PACK_WORDS)}</button><button type="button" className="vp-plain" onClick={() => setChosenKeys([])}>Снять выбор</button><span role="status">Выбрано {chosenWords.length} из {MAX_VOCAB_PACK_WORDS}</span></div><div className="vs-dict-choice-list">{trainingWords.map(item => <label key={selectionKey(item)} className="vs-dict-choice"><input type="checkbox" aria-label={`Тренировать ${item.word}${item.translation ? ` — ${item.translation}` : ''}`} checked={chosenWords.some(word => selectionKey(word) === selectionKey(item))} disabled={!chosenKeys.includes(selectionKey(item)) && chosenWords.length >= MAX_VOCAB_PACK_WORDS} onChange={() => toggleTrainingWord(item)}/><span><strong>{item.word}</strong><small>{item.translation || 'Без перевода'}</small></span></label>)}</div><div className="vs-dict-actions"><button type="button" className="vp-primary" disabled={!chosenWords.length || !onLaunchTrainer} onClick={() => onLaunchTrainer(chosenWords)}>Тренировать выбранные ({chosenWords.length}) <ArrowRight size={18}/></button><button type="button" className="vp-secondary" disabled={!trainingWords.length || !onLaunchTrainer} onClick={() => onLaunchTrainer(trainingWords)}>Тренировать все {trainingWords.length} по раундам</button></div></section>}

      {status === 'loading' ? <div role="status" className="vp-empty">Загрузка словаря…</div>
       : status === 'error' ? <div role="alert" className="vp-empty"><div><h2>Словарь не загрузился</h2><p>Не получилось получить данные. Проверь соединение и повтори.</p></div><button type="button" className="vp-secondary" onClick={() => setAttempt(n => n + 1)}>Повторить <RotateCw size={17}/></button></div>
       : <>
         <div className="vp-section-heading"><h2>Мои слова</h2><span role="status">{filterActive ? `Найдено: ${filteredWords.length} из ${words.length}` : `В коллекции: ${words.length}`}{words.length === 200 ? ' · последние 200' : ''}</span></div>
         {!filteredWords.length ? <div className="vp-empty">
           <span className="vp-empty-icon" aria-hidden="true"><BookOpen size={29}/></span>
           <div><h2>{words.length && filterActive ? 'Ничего не найдено' : 'Здесь будет первое слово'}</h2><p>{words.length && filterActive ? 'Измени запрос или сбрось фильтры.' : 'Добавляй незнакомые слова из текстов и карточек урока.'}</p></div>
           {words.length > 0 && filterActive ? <button type="button" className="vp-secondary" onClick={clearFilters}>Сбросить фильтры <X size={17}/></button> : null}
         </div>
         : <div className={viewMode === 'flashcards' ? 'vp-flash-grid' : 'vp-word-list'}>
            {filteredWords.map(item => {
              const flipped = Boolean(flippedMap[item.id]);
              const word = text(item.word), translation = text(item.translation);
              return <article key={item.id} className={viewMode === 'flashcards' ? 'vp-word-card' : 'vp-word-row'} data-flipped={flipped}>
                {viewMode === 'flashcards' ? <>
                  <div className="vp-card-meta"><span className="vp-tag">{flipped ? 'Перевод' : 'Слово'}</span>{wordActions(item)}</div>
                  <button type="button" className="vp-flip" aria-pressed={flipped} aria-label={`${word}: ${flipped ? translation || 'перевода нет' : 'показать перевод'}`}
                    onClick={() => setFlippedMap(prev => ({ ...prev, [item.id]: !prev[item.id] }))}>
                    <strong>{flipped ? translation || 'Перевода пока нет' : word}</strong>
                    <span><RotateCw size={14} aria-hidden="true"/> {flipped ? 'Показать слово' : 'Перевернуть карточку'}</span>
                  </button>
                  {text(item.example) && <p className="vp-example">{text(item.example)}</p>}
                </> : <>
                  <div className="vp-row-copy"><strong>{word}</strong><p>{translation || 'Перевода пока нет'}</p>{text(item.example) && <p className="vp-example">{text(item.example)}</p>}</div>
                  {wordActions(item)}
                </>}
              </article>;
            })}
         </div>}
       </>}
    </section>
  );
};
