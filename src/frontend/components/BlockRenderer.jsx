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
export { normalizeBlockType } from '../../lessonInput.js';

const tasks = new Set(['multiple_choice','gap_fill','gap_fill_bank','inline_select','matching','sentence_reorder','categorization','open_input','spinning_wheel']);
export function NumberedBlock({pages,index,position,...props}) {
  const page=pages[index];
  const isTask=b=>tasks.has(normalizeBlockType(b.type)) || hasWrittenBlanks(b);
  const number=page.blocks.slice(0,position+1).filter(isTask).length;
  const intro=pages[0]?.blocks?.some(b=>b.type==='text' && b.text?.includes('Lesson Sections:'));
  if (!isTask(props.block)) return <BlockRenderer {...props}/>;
  return <div className="min-w-0">
    <div className="mb-1 text-xs font-bold tracking-wide text-teal-700">{index+(intro && index ? 0 : 1)}.{number}</div>
    <BlockRenderer {...props}/>
  </div>;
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
