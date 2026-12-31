import React, { useState, useRef } from 'react';
import { editorIndex, validIndex, editorRenderKey } from './editorIdentity.js';
import { ArrowLeft, ArrowRight, Plus, GripVertical, X } from 'lucide-react';

export const BuilderPagesBar = ({
  pages = [],
  activePageIndex = 0,
  setActivePageIndex,
  onAddPage,
  onDeletePage,
  onUpdatePageTitle,
  onReorderPages
}) => {
  const [draggedPageIdx, setDraggedPageIdx] = useState(null);
  const [dragOverPageIdx, setDragOverPageIdx] = useState(null);
  const [dragActiveHandle, setDragActiveHandle] = useState(false);
  const source=useRef(null);

  const handleDragStart = (e, idx) => {
    if(!validIndex(pages,idx))return;
    source.current=pages[idx];
    e.dataTransfer.setData('page-tab-idx', String(idx));
    e.dataTransfer.effectAllowed = 'move';
    setDraggedPageIdx(idx);
  };

  const handleDragEnd = () => {
    source.current=null;
    setDraggedPageIdx(null);
    setDragOverPageIdx(null);
    setDragActiveHandle(false);
  };

  const handleDrop = (e, targetIdx) => {
    e.preventDefault();
    setDragOverPageIdx(null);
    setDragActiveHandle(false);

    const fromIdx=editorIndex(pages,source.current);source.current=null;setDraggedPageIdx(null);
    if(validIndex(pages,fromIdx)&&validIndex(pages,targetIdx)&&fromIdx!==targetIdx)onReorderPages?.(fromIdx,targetIdx);
  };

  return (
    <div className="studio-pages">
      <div className="studio-pages-label"><span className="studio-kicker">Маршрут урока</span><strong>Страница {activePageIndex + 1} из {pages.length}</strong></div>
      
      {/* HORIZONTAL DRAGGABLE TABS STRIP */}
      <div className="studio-page-track">

        {pages.map((p, idx) => {
          const isActive = activePageIndex === idx;
          const isDragging = draggedPageIdx === idx;
          const isDragOver = dragOverPageIdx === idx && draggedPageIdx !== idx;

          if (isActive) {
            return (
              <div
                key={editorRenderKey(pages,idx)}
                draggable={dragActiveHandle}
                onDragStart={(e) => handleDragStart(e, idx)}
                onDragEnd={handleDragEnd}
                onDragEnter={e=>{if(source.current)e.preventDefault();}} onDragOver={e=>{if(source.current){e.preventDefault();setDragOverPageIdx(idx);}}}
                onDragLeave={() => { if (dragOverPageIdx === idx) setDragOverPageIdx(null); }}
                onDrop={(e) => handleDrop(e, idx)}
                className={`studio-page studio-page-active ${
                  isDragging ? 'opacity-40 scale-95' : ''
                } ${isDragOver ? 'ring-2 ring-indigo-400 ring-offset-2 scale-102' : ''}`}
              >
                {/* DEDICATED GRAB HANDLE FOR ACTIVE TAB */}
                <span
                  onPointerDown={() => setDragActiveHandle(true)}
                  onPointerUp={() => setDragActiveHandle(false)}
                  className="studio-page-handle"
                  title="Потяните для изменения порядка страниц"
                >
                  <span>{String(idx + 1).padStart(2,'0')}</span><GripVertical size={17} aria-hidden="true"/>
                </span>

                {/* INLINE TITLE INPUT */}
                <input
                  type="text"
                  value={p.title || ''}
                  onChange={(e) => onUpdatePageTitle(e.target.value)}
                  placeholder={`Часть ${idx + 1}...`}
                  className="studio-page-title-input" aria-label="Название текущей страницы"
                  title="Нажмите, чтобы изменить название страницы"
                />

                {pages.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeletePage(idx)}
                    className="studio-page-delete"
                    title="Удалить эту страницу"
                  >
                    <X size={15}/>
                  </button>
                )}
              </div>
            );
          }

          return (
            <button
              key={editorRenderKey(pages,idx)}
              type="button"
              draggable
              onDragStart={(e) => handleDragStart(e, idx)}
              onDragEnd={handleDragEnd}
              onDragEnter={e=>{if(source.current)e.preventDefault();}} onDragOver={e=>{if(source.current){e.preventDefault();setDragOverPageIdx(idx);}}}
              onDragLeave={() => { if (dragOverPageIdx === idx) setDragOverPageIdx(null); }}
              onDrop={(e) => handleDrop(e, idx)}
              onClick={() => setActivePageIndex(idx)}
              className={`studio-page studio-page-other ${
                isDragging ? 'opacity-40 scale-95' : ''
              } ${isDragOver ? 'ring-2 ring-indigo-500 ring-offset-2 scale-102 bg-indigo-50 border-indigo-300' : ''}`}
              title="Нажмите, чтобы открыть страницу, или потяните для изменения порядка"
            >
              <span className="studio-page-handle">{String(idx + 1).padStart(2,'0')}</span>
              <span className="truncate max-w-[130px]">{p.title || `Часть ${idx + 1}`}</span>
              <GripVertical size={16} aria-hidden="true"/>
            </button>
          );
        })}

        {/* ADD NEW PAGE BUTTON */}
        <button
          type="button"
          onClick={onAddPage}
          className="studio-page-add"
        >
          <Plus size={18}/><span>Добавить страницу</span>
        </button>
      </div>

      {pages.length > 1 && <div className="studio-page-reorder">
        <button type="button" className="studio-icon-action" title="Переместить текущую страницу влево" aria-label="Переместить текущую страницу влево"
          disabled={activePageIndex === 0} onClick={() => onReorderPages(activePageIndex, activePageIndex - 1)}><ArrowLeft size={17}/></button>
        <button type="button" className="studio-icon-action" title="Переместить текущую страницу вправо" aria-label="Переместить текущую страницу вправо"
          disabled={activePageIndex === pages.length - 1} onClick={() => onReorderPages(activePageIndex, activePageIndex + 1)}><ArrowRight size={17}/></button>
      </div>}
    </div>
  );
};
