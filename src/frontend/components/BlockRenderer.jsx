import {hasWrittenBlanks} from '../../gradingMode.js';
import React from 'react';
import { 
  BlockHeading, 
  BlockText, 
  BlockImage, 
  BlockVideo, 
  BlockAudio, 
  BlockGrammarCard 
} from './BlockMedia.jsx';
import { BlockMultipleChoice } from './BlockMultipleChoice.jsx';
import { BlockMatching } from './BlockMatching.jsx';
import { BlockGapFill } from './BlockGapFill.jsx';
import { BlockGapFillBank } from './BlockGapFillBank.jsx';
import { BlockOpenInput } from './BlockOpenInput.jsx';
import { BlockFlashcards } from './BlockFlashcards.jsx';
import { BlockReorder } from './BlockReorder.jsx';
import { BlockCategorization } from './BlockCategorization.jsx';
import { BlockInlineSelect } from './BlockInlineSelect.jsx';
import { BlockTeacherNotes } from './BlockTeacherNotes.jsx';
import { BlockSpinningWheel } from './BlockSpinningWheel.jsx';
import { BlockLink } from './BlockLink.jsx';

import { normalizeBlockType } from '../../lessonInput.js';
import { blockPresentation } from './builder/blockPresentation.js';
import './builder/builder-design.css';
import './paper-exercises.css';
import './paper-wheel.css';
export { normalizeBlockType } from '../../lessonInput.js';

const tasks = new Set(['multiple_choice','gap_fill','gap_fill_bank','inline_select','matching','sentence_reorder','categorization','open_input','spinning_wheel']);
export function NumberedBlock({pages,index,position,...props}) {
  const page=pages[index];
  const isTask=b=>tasks.has(normalizeBlockType(b.type)) || hasWrittenBlanks(b);
  const number=page.blocks.slice(0,position+1).filter(isTask).length;
  const intro=pages[0]?.blocks?.some(b=>b.type==='text' && b.text?.includes('Lesson Sections:'));
  const task = isTask(props.block);
  const type = hasWrittenBlanks(props.block) ? 'gap_fill' : normalizeBlockType(props.block.type);
  if (!task && type !== 'flashcards') return <BlockRenderer {...props}/>;
  const presentation = blockPresentation(type);
  return <section className="lesson-exercise min-w-0" data-tone={presentation.tone}>
    <div className="lesson-exercise-meta">
      {task && <span className="lesson-exercise-number">{index+(intro && index ? 0 : 1)}.{number}</span>}
      <span className="lesson-exercise-label">{presentation.detail}</span>
    </div>
    <div className="lesson-exercise-body"><BlockRenderer {...props}/></div>
  </section>;
}

export const BlockRenderer = ({ block, value, onChange, isTeacher, onEditMedia }) => {
  if (!block || typeof block !== 'object') return null;

  const normalizedType = normalizeBlockType(block.type);
  const normalizedBlock = { ...block, type: normalizedType };

  switch (normalizedType) {
    case 'heading': 
      return <BlockHeading block={normalizedBlock} />;
    case 'text': 
      if (hasWrittenBlanks(normalizedBlock)) return <BlockGapFill block={normalizedBlock} value={value} onChange={onChange}/>;
      return <BlockText block={normalizedBlock} />;
    case 'image': 
      return <BlockImage block={normalizedBlock} onEditMedia={onEditMedia} />;
    case 'video': 
      return <BlockVideo block={normalizedBlock} onEditMedia={onEditMedia} />;
    case 'audio': 
      return <BlockAudio block={normalizedBlock} onEditMedia={onEditMedia} />;
    case 'link':
      return <BlockLink block={normalizedBlock} />;
    case 'grammar_card': 
      return <BlockGrammarCard block={normalizedBlock} />;
    case 'flashcards': 
      return <BlockFlashcards block={normalizedBlock} />;
    case 'multiple_choice': 
      return <BlockMultipleChoice block={normalizedBlock} value={value} onChange={onChange} />;
    case 'gap_fill': 
      return <BlockGapFill block={normalizedBlock} value={value} onChange={onChange} />;
    case 'gap_fill_bank': 
      return <BlockGapFillBank block={normalizedBlock} value={value} onChange={onChange} />;
    case 'inline_select':
      return <BlockInlineSelect block={normalizedBlock} value={value} onChange={onChange} />;
    case 'matching': 
      return <BlockMatching block={normalizedBlock} value={value} onChange={onChange} />;
    case 'sentence_reorder': 
      return <BlockReorder block={normalizedBlock} value={value} onChange={onChange} />;
    case 'categorization': 
      return <BlockCategorization block={normalizedBlock} value={value} onChange={onChange} />;
    case 'spinning_wheel':
      return <BlockSpinningWheel block={normalizedBlock} value={value} onChange={onChange} />;
    case 'teacher_notes':
      return <BlockTeacherNotes block={normalizedBlock} isTeacher={isTeacher} />;
    case 'open_input': 
      return <BlockOpenInput block={normalizedBlock} value={value} onChange={onChange} />;
    default: 
      return <BlockText block={{ ...normalizedBlock, text: block.text || block.content || block.title || block.prompt || JSON.stringify(block) }} />;
  }
};
