import { normalizeBlockType, prepareLesson } from '../../../lessonInput.js';
import { BLOCK_GROUPS } from './blockPresentation.js';
import {legacyCounter,legacyPages,prepareBuilderSave} from './builderSave.js';

const isObject = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const isString = value => typeof value === 'string';
const safeId = value => isString(value) && /^[\w-]+$/.test(value) && !(value in Object.prototype);
const supported = new Set(BLOCK_GROUPS.flatMap(g => g.items.map(([type]) => normalizeBlockType(type))));
const stringFields = ['title', 'text', 'instruction', 'question', 'prompt', 'formula', 'explanation', 'caption', 'subtitle',
  'transcript', 'url', 'description', 'speech', 'aim', 'placeholder'];
const optionalStrings = (obj, keys) => keys.every(key => obj[key] == null || isString(obj[key]));
const optionalArray = (obj, key, predicate) => obj[key] == null ||
  (Array.isArray(obj[key]) && obj[key].every(predicate));

function editorBlock(block) {
  if (!isObject(block) || !safeId(block.id) || !isString(block.type) || !supported.has(normalizeBlockType(block.type))) return false;
  if (!optionalStrings(block, stringFields)) return false;
  for (const key of ['options', 'examples', 'distractors', 'sentences', 'categories', 'answers']) {
    if (!optionalArray(block, key, isString)) return false;
  }
  if (!optionalArray(block, 'cards', card => isObject(card) && optionalStrings(card, ['front','back','example','word','translation']))) return false;
  if (!optionalArray(block, 'pairs', pair => isObject(pair) && optionalStrings(pair,['left','right']))) return false;
  if (!optionalArray(block, 'images', image => isObject(image) && optionalStrings(image,['url','caption']))) return false;
  if (!optionalArray(block, 'tracks', track => isObject(track) && optionalStrings(track,['audioUrl','title','transcript']))) return false;
  if (!optionalArray(block, 'items', item => normalizeBlockType(block.type)==='spinning_wheel' ? isString(item) : isObject(item) && optionalStrings(item,['text']))) return false;
  return true;
}

/**
 * A local editor draft may contain a blank text, a missing image, or an empty
 * page. Unlike an external import, it must be restorable before it is complete.
 * Accept only the recognizable visual-editor shape; otherwise use strict import.
 */
export function restoreEditorDraft(text, initialId, original) {
  const raw = JSON.parse(text);
  const pages = raw?.pages;
  const blockIds = new Set(), pageIds = new Set(), prior=legacyCounter(original);
  const oldPages=legacyPages(original);
  let keptLegacy=false;
  const canonicalShape=isObject(raw)&&Array.isArray(pages)&&pages.length&&pages.every(p=>isObject(p)&&Array.isArray(p.blocks));
  const valid = canonicalShape && optionalStrings(raw, ['title','topic','level','description','folder_name']) &&
    pages.every(page => {
      const known=oldPages.some(p=>p.id===page.id);
      if ((!known&&(!safeId(page.id)||pageIds.has(page.id)))||!optionalStrings(page,['title'])) return false;
      pageIds.add(page.id);
      return page.blocks.every(block => {
        if(prior.take(block)){keptLegacy=true;blockIds.add(block.id);return true;}
        if (!editorBlock(block) || blockIds.has(block.id)) return false;
        blockIds.add(block.id);
        return true;
      });
    });
  if(valid)return {...raw,id:initialId};
  if(original&&canonicalShape&&(raw.id===initialId||keptLegacy))throw Error('Исправьте структуру изменённого блока JSON. Исходный черновик сохранён.');
  return { ...prepareLesson(raw), id: initialId };
}

export function importEditorLesson(text, initialId, original) {
  const raw=JSON.parse(text);
  const previous=legacyCounter(original);
  const existingShape=original&&Array.isArray(raw?.pages)&&raw.pages.length&&raw.pages.every(p=>Array.isArray(p?.blocks))&&
    (raw.id===initialId||raw.pages.some(p=>p.blocks.some(b=>previous.has(b))));
  // A JSON export/reimport from this editor does not revalidate or rewrite
  // untouched blocks from a saved lesson/book. New external imports are strict.
  if(existingShape)return prepareBuilderSave({...raw,id:initialId},original);
  return { ...prepareLesson(raw), id: initialId };
}
