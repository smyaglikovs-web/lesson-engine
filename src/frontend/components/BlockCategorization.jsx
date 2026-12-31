import { numericChoiceIndex, categoryExpectedIndex, categoryPlacementIndex } from '../utils/grading.js';
import React, { useState } from 'react';
import { FolderKanban, FolderOpen, CheckCircle2, RotateCcw, X } from 'lucide-react';

export const BlockCategorization = ({ block = {}, value = {}, onChange }) => {
  const categories=Array.isArray(block.categories)?block.categories:['Category 1','Category 2'];
  const items=Array.isArray(block.items)?block.items.filter(it=>it&&typeof it==='object'):[];
  const placements=value?.placements&&typeof value.placements==='object'&&!Array.isArray(value.placements)?value.placements:{};
  const placement=it=>categoryPlacementIndex(placements,it.id,categories.length);
  const expected=it=>categoryExpectedIndex(it,block.categories);
  const scored=items.filter(it=>expected(it)!==null);
  const isComplete=items.length>0&&items.every(it=>placement(it)!==null);
  const submitted=Boolean(value?.submitted)&&isComplete;
  const [selectedItemId, setSelectedItemId] = useState(null);

  const [dragItemId, setDragItemId] = useState(null);
  const [hoverFolder, setHoverFolder] = useState(null);
  const beginDrag = (e,it) => {
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(it.text));
    setDragItemId(it.id);
  };
  const endDrag = () => { setDragItemId(null);setHoverFolder(null); };

  const handleAssignCategory = (catIdx,itemId=selectedItemId) => {
    if(submitted||itemId==null||!items.some(it=>it.id===itemId)||!onChange||numericChoiceIndex(catIdx)===null||catIdx>=categories.length)return;
    onChange({ placements: { ...placements, [itemId]: catIdx }, submitted: false });
    setSelectedItemId(null);
  };

  const handleRemoveFromCategory = (itemId) => {
    if (submitted || !onChange) return;
    const updated = { ...placements };
    delete updated[itemId];
    onChange({ placements: updated, submitted: false });
  };

  const handleSubmit = () => {
    if (onChange) onChange({ placements, submitted: true });
  };

  const handleReset = () => {
    if (onChange) onChange({ placements: {}, submitted: false });
    setSelectedItemId(null);
  };

  if (items.length === 0) return null;

  const correctCount=scored.filter(it=>placement(it)===expected(it)).length;

  return (
    <div className="pe-task pe-sort bg-white p-5 sm:p-7 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
      <div className="space-y-1.5">
        <span className="pe-kicker inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px] uppercase tracking-wider">
          <FolderKanban className="w-3 h-3" />
          <span>Categorization</span>
        </span>
        <h4 className="font-bold text-base sm:text-[17px] text-slate-900 leading-snug">
          {block.instruction || 'Sort the words into the correct boxes:'}
        </h4>
      </div>

      <p className="pe-hint">Перетащите слово в папку или нажмите сначала слово, затем название папки.</p>
      {scored.length<items.length&&<p className="pe-hint">Некоторые слова не имеют ключа. Их проверяет преподаватель; они не учитываются в автоматической оценке.</p>}
      <div className="pe-banktray flex flex-wrap gap-2 p-3.5 bg-slate-50 rounded-xl border border-slate-200/90 min-h-14 items-center">
        {items.filter(it => placement(it)===null).length === 0 ? (
          <span className="text-slate-400 text-xs italic">Все слова распределены!</span>
        ) : (
          items.map(it => {
            if (placement(it)!==null) return null;
            const isSelected = selectedItemId === it.id;
            return (
              <button
                key={it.id}
                type="button"
                disabled={submitted}
                draggable={!submitted} onDragStart={e=>beginDrag(e,it)} onDragEnd={endDrag}
                data-pe-chip="pool" aria-pressed={isSelected}
                onClick={() => setSelectedItemId(isSelected ? null : it.id)}
                className={`px-3.5 py-1.5 rounded-full border text-xs font-bold transition cursor-pointer ${
                  isSelected
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                    : 'bg-white border-slate-300 hover:border-indigo-400 text-slate-800'
                }`}
              >
                {it.text}
              </button>
            );
          })
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {categories.map((catName, catIdx) => (
          <div
            key={catIdx}
            data-pe-folder="" data-active={hoverFolder===catIdx}
            onDragEnter={e=>{if(dragItemId!=null&&!submitted)e.preventDefault();}} onDragOver={e=>{if(dragItemId!=null&&!submitted){e.preventDefault();e.dataTransfer.dropEffect='move';setHoverFolder(catIdx);}}}
            onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))setHoverFolder(null);}}
            onDrop={e=>{e.preventDefault();if(dragItemId!=null)handleAssignCategory(catIdx,dragItemId);endDrag();}}
            className={`p-4 rounded-xl border-2 transition min-h-36 flex flex-col justify-between ${
              selectedItemId != null && !submitted
                ? 'border-indigo-400 bg-indigo-50/40 hover:bg-indigo-50 cursor-pointer'
                : 'border-slate-200 bg-slate-50/40'
            }`}
          >
            <button type="button" className="pe-folder-cover" aria-label={'Поместить в папку: '+catName} onClick={()=>handleAssignCategory(catIdx)} disabled={submitted || selectedItemId == null} />
            <div className="pe-folder-heading font-bold text-slate-800 text-xs sm:text-sm mb-3 flex justify-between items-center">
              <span className="flex items-center gap-1.5">
                <FolderOpen className="w-4 h-4 text-indigo-600" />
                <span>{catName}</span>
              </span>
              {selectedItemId != null && !submitted && (
                <span className="text-[10px] bg-indigo-600 text-white px-2.5 py-0.5 rounded-full font-bold">
                  Поместить
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {items.filter(it => placement(it)===catIdx).map(it => {
                const keyKnown=expected(it)!==null, isItemCorrect=expected(it)===catIdx;
                let tagStyle = 'px-3 py-1 rounded-full text-xs font-bold border inline-flex items-center gap-1 transition ';
                if (submitted) {
                  tagStyle += !keyKnown?'bg-slate-50 border-slate-300 text-slate-700':isItemCorrect
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                    : 'bg-rose-50 border-rose-400 text-rose-900';
                } else {
                  tagStyle += 'bg-white border-slate-300 text-slate-800 hover:border-rose-300 cursor-pointer';
                }

                return (
                  <button type="button"
                    draggable={!submitted} onDragStart={e=>beginDrag(e,it)} onDragEnd={endDrag}
                    disabled={submitted} data-pe-chip="filed" data-result={submitted ? (!keyKnown?'manual':isItemCorrect?'correct':'wrong') : undefined}
                    aria-label={submitted ? it.text + (!keyKnown?' — проверит преподаватель':isItemCorrect?' — верно':' — неверно') : 'Вернуть слово: '+it.text}
                    key={it.id}
                    onClick={e => { e.stopPropagation(); handleRemoveFromCategory(it.id); }}
                    className={tagStyle}
                  >
                    <span>{it.text}</span>
                    {!submitted ? <X className="w-3 h-3 text-slate-400" /> : <span aria-hidden="true">{!keyKnown?'—':isItemCorrect?'✓':'×'}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {!submitted ? (
        <div className="flex gap-2">
          <button
            type="button"
            disabled={!isComplete}
            onClick={handleSubmit} data-pe-action="primary"
            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl disabled:opacity-40 transition cursor-pointer text-xs shadow-xs inline-flex items-center gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{scored.length?'Check':'Готово'}</span>
          </button>
          <button
            type="button"
            onClick={handleReset} data-pe-action="reset"
            className="px-4 py-2.5 border border-slate-200 text-slate-600 rounded-xl text-xs font-bold hover:bg-slate-50 cursor-pointer"
          >
            Reset
          </button>
        </div>
      ) : (
        <div role="status" className="pe-feedback flex justify-between items-center p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800">
          <span>{scored.length?<>Result: <strong className="text-indigo-600">{correctCount} of {scored.length}</strong></>:'Проверяет преподаватель'}{scored.length<items.length&&<> · Без ключей: {items.length-scored.length}</>}</span>
          <button
            type="button"
            onClick={handleReset} data-pe-action="reset"
            className="px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 rounded-lg text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Try Again</span>
          </button>
        </div>
      )}
    </div>
  );
};
