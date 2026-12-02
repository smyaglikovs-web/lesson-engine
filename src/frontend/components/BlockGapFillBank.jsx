import React, { useState, useMemo } from 'react';
import { Puzzle, CheckCircle2, RotateCcw, X } from 'lucide-react';
import { playCorrectSound, playWrongSound } from '../utils/sounds.js';

const shuffleArray = (arr) => {
  const res = [...arr];
  for (let i = res.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [res[i], res[j]] = [res[j], res[i]];
  }
  return res;
};

export const BlockGapFillBank = ({ block = {}, value = {}, onChange }) => {
  const text = block.text || '';
  const instruction = block.instruction || 'Fill the gaps using the correct words from the bank:';
  const distractors = Array.isArray(block.distractors) ? block.distractors : [];

  const { segments, correctAnswers } = useMemo(() => {
    if (!text) return { segments: [], correctAnswers: [] };
    const parts = text.split(/\[(.*?)\]/);
    const segs = [];
    const ans = [];

    for (let i = 0; i < parts.length; i++) {
      if (i % 2 === 0) {
        segs.push(parts[i]);
      } else {
        const word = parts[i].trim();
        if (word && !/^[-_.\s]+$/.test(word)) {
          ans.push(word);
        } else {
          segs[segs.length - 1] = (segs[segs.length - 1] || '') + ' ' + word;
        }
      }
    }
    return { segments: segs, correctAnswers: ans };
  }, [text]);

  const wordBank = useMemo(() => {
    const cleanDistractors = distractors
      .map(d => String(d).trim())
      .filter(d => Boolean(d) && !/^[-_.\s]+$/.test(d));
    const allWords = [...correctAnswers, ...cleanDistractors];
    return shuffleArray(allWords.map((w, idx) => ({ id: `w-${idx}-${w}`, text: w })));
  }, [correctAnswers, JSON.stringify(distractors)]);

  const placedSlots = value?.placedSlots || {};
  const submitted = Boolean(value?.submitted);
  const [draggedWord, setDraggedWord] = useState(null);

  const usedWordIds = Object.values(placedSlots).map(w => w?.id).filter(Boolean);

  const handlePlaceWordInSlot = (gapIdx, wordObj) => {
    if (submitted || !wordObj || !onChange) return;
    const updated = { ...placedSlots };
    Object.keys(updated).forEach(sIdx => {
      if (updated[sIdx]?.id === wordObj.id) delete updated[sIdx];
    });
    updated[gapIdx] = wordObj;
    onChange({ placedSlots: updated, submitted: false });
  };

  const handleRemoveFromSlot = (gapIdx) => {
    if (submitted || !onChange) return;
    const updated = { ...placedSlots };
    delete updated[gapIdx];
    onChange({ placedSlots: updated, submitted: false });
  };

  const handleBankWordClick = (wordObj) => {
    if (submitted) return;
    for (let i = 0; i < correctAnswers.length; i++) {
      if (!placedSlots[i]) {
        handlePlaceWordInSlot(i, wordObj);
        break;
      }
    }
  };

  const handleSubmit = () => {
    if (!onChange) return;
    let correctCount = 0;
    correctAnswers.forEach((ans, idx) => {
      const userPlaced = (placedSlots[idx]?.text || '').trim().toLowerCase();
      const validOptions = ans.split('|').map(a => a.trim().toLowerCase());
      if (validOptions.includes(userPlaced)) correctCount++;
    });

    if (correctCount === correctAnswers.length && correctAnswers.length > 0) playCorrectSound();
    else playWrongSound();
    onChange({ placedSlots, submitted: true });
  };

  const handleReset = () => {
    if (onChange) onChange({ placedSlots: {}, submitted: false });
  };

  let correctCount = 0;
  correctAnswers.forEach((ans, idx) => {
    const userPlaced = (placedSlots[idx]?.text || '').trim().toLowerCase();
    const validOptions = ans.split('|').map(a => a.trim().toLowerCase());
    if (validOptions.includes(userPlaced)) correctCount++;
  });

  if (correctAnswers.length === 0) return null;

  return (
    <div className="bg-white p-5 sm:p-7 rounded-2xl border border-slate-200/80 shadow-xs space-y-4 w-full min-w-0">
      <div className="space-y-1.5">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px] uppercase tracking-wider">
          <Puzzle className="w-3 h-3" />
          <span>Word Bank</span>
        </span>
        <h4 className="font-bold text-base sm:text-[17px] text-slate-900 leading-snug">{instruction}</h4>
      </div>

      <div className="p-3.5 bg-slate-50 border border-slate-200/90 rounded-xl space-y-2">
        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
          Нажмите или перетащите слово в пропуск
        </span>
        <div className="flex flex-wrap gap-2 items-center min-h-10">
          {wordBank.map(w => {
            const isUsed = usedWordIds.includes(w.id);
            return (
              <button
                key={w.id}
                type="button"
                disabled={isUsed || submitted}
                onClick={() => handleBankWordClick(w)}
                draggable={!isUsed && !submitted}
                onDragStart={() => setDraggedWord(w)}
                className={`px-3.5 py-1.5 rounded-full border text-xs font-bold transition select-none ${
                  isUsed
                    ? 'bg-slate-100 text-slate-300 border-slate-200 cursor-not-allowed'
                    : 'bg-white border-slate-300 text-slate-800 hover:border-indigo-500 shadow-2xs cursor-grab active:cursor-grabbing'
                }`}
              >
                {w.text}
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-4 sm:p-5 bg-slate-50/50 rounded-xl border border-slate-200/80 text-sm sm:text-base leading-loose font-medium text-slate-800">
        {segments.map((seg, idx) => {
          const gapIdx = idx;
          const hasGap = idx < correctAnswers.length;
          const placedWord = placedSlots[gapIdx];
          const expectedAnswers = (correctAnswers[gapIdx] || '').split('|').map(a => a.trim().toLowerCase());
          const isSlotCorrect = placedWord && expectedAnswers.includes(placedWord.text.trim().toLowerCase());

          return (
            <React.Fragment key={idx}>
              <span>{seg}</span>
              {hasGap && (
                <button
                  type="button"
                  onDragOver={e => e.preventDefault()}
                  onDrop={e => {
                    e.preventDefault();
                    if (draggedWord) {
                      handlePlaceWordInSlot(gapIdx, draggedWord);
                      setDraggedWord(null);
                    }
                  }}
                  onClick={() => placedWord && handleRemoveFromSlot(gapIdx)}
                  className={`inline-flex items-center justify-center gap-1 min-w-24 px-3 py-0.5 mx-1 rounded-full text-xs sm:text-sm font-bold border transition cursor-pointer ${
                    submitted
                      ? isSlotCorrect
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
                        : 'bg-rose-50 border-rose-500 text-rose-900'
                      : placedWord
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white border-dashed border-slate-300 text-slate-400 hover:border-indigo-400'
                  }`}
                >
                  {placedWord ? (
                    <>
                      <span>{placedWord.text}</span>
                      {!submitted && <X className="w-3 h-3 opacity-80" />}
                    </>
                  ) : (
                    <span>___</span>
                  )}
                </button>
              )}
            </React.Fragment>
          );
        })}
      </div>

      {!submitted ? (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleSubmit}
            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs transition cursor-pointer shadow-xs inline-flex items-center gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Check Answers</span>
          </button>
          {Object.keys(placedSlots).length > 0 && (
            <button
              type="button"
              onClick={handleReset}
              className="px-4 py-2.5 border border-slate-200 text-slate-600 rounded-xl text-xs font-bold hover:bg-slate-50 cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
      ) : (
        <div className={`p-3.5 rounded-xl text-xs font-bold flex justify-between items-center border ${
          correctCount === correctAnswers.length ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'
        }`}>
          <span>
            {correctCount === correctAnswers.length
              ? '🎉 Perfect! All gaps completed correctly.'
              : `Result: ${correctCount} of ${correctAnswers.length} correct.`}
          </span>
          <button
            type="button"
            onClick={handleReset}
            className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 rounded-lg text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Try Again</span>
          </button>
        </div>
      )}
    </div>
  );
};
