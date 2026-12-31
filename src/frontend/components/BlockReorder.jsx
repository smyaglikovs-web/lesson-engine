import { insertSentenceTile, nudgeSentenceTile } from '../utils/paperOrder.js';
import { areAnswersEquivalent } from '../utils/grading.js';
import { lessonOrder } from '../utils/lessonOrder.js';
import React, { useState, useMemo } from 'react';
import { ArrowUpDown, CheckCircle2, RotateCcw, ChevronRight, X } from 'lucide-react';
import { playCorrectSound, playWrongSound } from '../utils/sounds.js';

export const BlockReorder = ({ block = {}, value = {}, onChange }) => {
  const instruction = block.instruction || 'Put the words in order to form correct sentences:';

  const sentences = useMemo(() => {
    if (Array.isArray(block.sentences) && block.sentences.length > 0) {
      return block.sentences.map(s => String(s).trim()).filter(Boolean);
    }
    if (block.sentence && typeof block.sentence === 'string') {
      return [block.sentence.trim()];
    }
    return ['Consistent daily practice builds conversational fluency.'];
  }, [block.id, block.sentence, JSON.stringify(block.sentences)]);

  const totalSentences = sentences.length;
  const [activeIdx, setActiveIdx] = useState(0);

  const answersMap = value?.sentenceAnswers || {};
  const isAllSubmitted = Boolean(value?.submitted);

  const currentSentence = sentences[activeIdx] || sentences[0] || '';
  const currentAnswerState = answersMap[activeIdx] || { selectedWordObjects: [], isCorrect: false, submitted: false };
  const currentSelected = currentAnswerState.selectedWordObjects || [];
  const currentIsSubmitted = Boolean(currentAnswerState.submitted);

  const chunkSentence = (sentence) => {
    const words = sentence.split(/\s+/).filter(Boolean);
    if (words.length <= 10) return words;
    const chunks = [];
    for (let i = 0; i < words.length; i += 2) {
      chunks.push(words.slice(i, i + 2).join(' '));
    }
    return chunks;
  };

  const poolWords = useMemo(() => {
    const rawChunks = chunkSentence(currentSentence);
    const list = rawChunks.map((w, i) => ({ id: `w-${activeIdx}-${i}-${w}`, text: w }));
    return lessonOrder(list, block.id + '-' + activeIdx);
  }, [block.id, activeIdx, currentSentence]);

  const usedWordIds = currentSelected.map(w => w.id);

  const [dragId, setDragId] = useState(null);
  const [overStrip, setOverStrip] = useState(false);
  const locked = currentIsSubmitted || isAllSubmitted;
  const applySelection = (updatedSelected) => {
    if (locked || !onChange) return;
    onChange({
      sentenceAnswers: { ...answersMap,[activeIdx]: { selectedWordObjects: updatedSelected, isCorrect: false, submitted: false } },
      submitted: false
    });
  };
  const handleWordClick = (wordObj) => {
    if (!usedWordIds.includes(wordObj.id)) applySelection([...currentSelected,wordObj]);
  };
  const startDrag = (e,w) => {
    if(locked)return;
    e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',w.text);setDragId(w.id);
  };
  const stopDrag = () => {setDragId(null);setOverStrip(false);};
  const dropWord = (e,beforeId=null) => {
    e.preventDefault();e.stopPropagation();
    if(!locked){
      const updated=insertSentenceTile(currentSelected,poolWords,dragId,beforeId);
      if(updated!==currentSelected)applySelection(updated);
    }
    stopDrag();
  };
  const moveOnKey = (e,id) => {
    if(locked || (e.key!=='ArrowLeft' && e.key!=='ArrowRight'))return;
    e.preventDefault();
    const updated=nudgeSentenceTile(currentSelected,id,e.key==='ArrowLeft'?-1:1);
    if(updated!==currentSelected)applySelection(updated);
  };
  const handleRemoveWord = (wordObjId) => {
    if (currentIsSubmitted || isAllSubmitted || !onChange) return;
    const updatedSelected = currentSelected.filter(w => w.id !== wordObjId);
    onChange({
      sentenceAnswers: {
        ...answersMap,
        [activeIdx]: { selectedWordObjects: updatedSelected, isCorrect: false, submitted: false }
      },
      submitted: false
    });
  };

  const handleCheckCurrentSentence = () => {
    if (currentSelected.length === 0 || !onChange) return;
    const userText = currentSelected.map(w => w.text).join(' ');
    const isCorrect = areAnswersEquivalent(userText, currentSentence);

    if (isCorrect) playCorrectSound();
    else playWrongSound();

    const updatedAnswers = {
      ...answersMap,
      [activeIdx]: { selectedWordObjects: currentSelected, isCorrect, submitted: true }
    };

    let earned = 0;
    sentences.forEach((_, idx) => {
      if (updatedAnswers[idx]?.isCorrect) earned++;
    });

    const allDone = Object.keys(updatedAnswers).length === totalSentences &&
      Object.values(updatedAnswers).every(a => a.submitted);

    onChange({
      sentenceAnswers: updatedAnswers,
      score: earned,
      maxScore: totalSentences,
      submitted: allDone
    });
  };

  const handleResetCurrent = () => {
    if (!onChange) return;
    const updatedAnswers = { ...answersMap };
    delete updatedAnswers[activeIdx];
    onChange({ sentenceAnswers: updatedAnswers, submitted: false });
  };

  const handleResetAll = () => {
    if (!onChange) return;
    setActiveIdx(0);
    onChange({ sentenceAnswers: {}, score: 0, maxScore: totalSentences, submitted: false });
  };

  let totalScore = 0;
  sentences.forEach((_, idx) => {
    if (answersMap[idx]?.isCorrect) totalScore++;
  });

  return (
    <div className="pe-task pe-reorder bg-white p-5 sm:p-7 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
      <div className="flex justify-between items-start gap-2">
        <div className="space-y-1.5">
          <span className="pe-kicker inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px] uppercase tracking-wider">
            <ArrowUpDown className="w-3 h-3" />
            <span>Sentence Unscramble</span>
          </span>
          <h4 className="font-bold text-base sm:text-[17px] text-slate-900 leading-snug">{instruction}</h4>
        </div>
        {totalSentences > 1 && (
          <span className="text-xs font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full shrink-0">
            {activeIdx + 1} / {totalSentences}
          </span>
        )}
      </div>

      {totalSentences > 1 && (
        <div className="flex gap-1.5 items-center overflow-x-auto pb-1">
          {sentences.map((_, idx) => {
            const state = answersMap[idx];
            const isCurrent = activeIdx === idx;
            let pillClass = 'w-8 h-8 rounded-xl font-bold text-xs flex items-center justify-center transition cursor-pointer border ';
            if (state?.submitted) {
              pillClass += state.isCorrect
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-rose-50 border-rose-300 text-rose-800';
            } else if (isCurrent) {
              pillClass += 'bg-indigo-600 border-indigo-600 text-white shadow-2xs';
            } else {
              pillClass += 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100';
            }

            return (
              <button key={idx} type="button" onClick={() => setActiveIdx(idx)} aria-label={'Предложение '+(idx+1)} aria-current={isCurrent ? 'step' : undefined} className={pillClass}>
                {state?.submitted ? (state.isCorrect ? '✓' : '✕') : idx + 1}
              </button>
            );
          })}
        </div>
      )}

      <p className="pe-hint">Нажимайте или перетаскивайте слова на строку. Меняйте порядок мышью или стрелками ← → на выбранном слове.</p>
      <div data-over={overStrip} onDragEnter={e=>{if(dragId&&!locked)e.preventDefault();}} onDragOver={e=>{if(dragId&&!locked){e.preventDefault();setOverStrip(true);}}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOverStrip(false);}} onDrop={e=>dropWord(e)} aria-label="Собранное предложение" className="pe-workline min-h-20 p-4 bg-slate-50/80 border-2 border-dashed border-slate-200 rounded-xl flex flex-wrap gap-2 items-center">
        {currentSelected.length === 0 ? (
          <span className="text-slate-400 text-xs font-medium">
            Нажимайте на слова ниже, чтобы собрать предложение...
          </span>
        ) : (
          currentSelected.map(wObj => (
            <button
              key={`sel-${wObj.id}`}
              type="button"
              disabled={locked} draggable={!locked} onDragStart={e=>startDrag(e,wObj)} onDragEnd={stopDrag}
              onDrop={e=>dropWord(e,wObj.id)} onKeyDown={e=>moveOnKey(e,wObj.id)}
              onClick={() => handleRemoveWord(wObj.id)} data-pe-chip="placed" title="Вернуть слово в банк"
              className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-full text-xs shadow-2xs transition cursor-pointer flex items-center gap-1"
            >
              <span>{wObj.text}</span>
              {!currentIsSubmitted && <X className="w-3 h-3 opacity-80" />}
            </button>
          ))
        )}
      </div>

      <div className="pe-banktray flex flex-wrap gap-2 min-h-10 items-center">
        {poolWords.map(wObj => {
          const isUsed = usedWordIds.includes(wObj.id);
          return (
            <button
              key={`pool-${wObj.id}`}
              type="button"
              disabled={isUsed || locked} draggable={!isUsed && !locked} onDragStart={e=>startDrag(e,wObj)} onDragEnd={stopDrag}
              onClick={() => handleWordClick(wObj)} data-pe-chip="pool"
              className={`px-3.5 py-1.5 rounded-full border text-xs font-bold transition select-none ${
                isUsed
                  ? 'bg-slate-100 text-slate-300 border-slate-200 cursor-not-allowed'
                  : 'bg-white text-slate-800 border-slate-300 hover:border-indigo-500 shadow-2xs cursor-pointer'
              }`}
            >
              {wObj.text}
            </button>
          );
        })}
      </div>

      {!currentIsSubmitted ? (
        <div className="flex gap-2">
          <button
            type="button"
            disabled={currentSelected.length === 0}
            data-pe-action="primary" onClick={handleCheckCurrentSentence}
            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs shadow-xs transition disabled:opacity-40 cursor-pointer inline-flex items-center gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Check Sentence</span>
          </button>
          {currentSelected.length > 0 && (
            <button
              type="button"
              data-pe-action="reset" onClick={handleResetCurrent}
              className="px-4 py-2.5 border border-slate-200 text-slate-600 rounded-xl text-xs font-bold hover:bg-slate-50 cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div role="status" className={`pe-feedback p-3.5 rounded-xl text-xs font-bold flex flex-col sm:flex-row justify-between sm:items-center gap-3 border ${
            currentAnswerState.isCorrect ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}>
            <span>
              {currentAnswerState.isCorrect
                ? '🎉 Perfect! Sentence ordered correctly.'
                : `Target: "${currentSentence}"`}
            </span>
            <button
              type="button"
              data-pe-action="reset" onClick={handleResetCurrent}
              className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 rounded-lg text-xs font-bold cursor-pointer shrink-0 self-start sm:self-center inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>

          <div className="flex justify-between items-center pt-1">
            <span className="text-xs font-bold text-slate-500">
              Score: <strong className="text-indigo-600">{totalScore}</strong> of {totalSentences}
            </span>
            {activeIdx < totalSentences - 1 ? (
              <button
                type="button"
                onClick={() => setActiveIdx(prev => prev + 1)}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs transition cursor-pointer inline-flex items-center gap-1"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleResetAll}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition cursor-pointer inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restart All</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
