import test from 'node:test';
import assert from 'node:assert/strict';
import { needsReview } from './src/gradingMode.js';
import { prepareBlock, prepareLesson } from './src/lessonInput.js';
import { cafeConversationBlocks, createLessonTemplate, LESSON_TEMPLATES, createDefaultBlock, insertBuilderBlocks, seedBuilderLesson } from './src/frontend/components/builder/lessonBuilder.js';

test('opening a legacy draft keeps its blocks on first render; modern pages take precedence', () => {
  const block = { id: 'existing', type: 'text', text: 'Keep my lesson.' };
  const draft = { id: 'draft', blocks: [block], title: 'Family' };
  const seeded = seedBuilderLesson(draft);
  assert.equal(draft.pages, undefined);
  assert.deepEqual(seeded.pages[0].blocks, [block]);
  assert.equal(seeded.id, draft.id);
  assert.equal(seedBuilderLesson(seeded), seeded);
  assert.deepEqual(seedBuilderLesson({pages: []}).pages[0].blocks, []);
});

test('one-to-one conversation is inserted into one page without replacing material or sharing answer IDs', () => {
  const first = cafeConversationBlocks(), second = cafeConversationBlocks();
  const old = [{ id: 'before', type: 'text', text: 'Before' }, { id: 'after', type: 'text', text: 'After' }];
  const lesson = { pages: [{ id: 'one', blocks: old }, { id: 'two', blocks: [] }] };
  const next = insertBuilderBlocks(lesson, 0, 1, first);
  assert.equal(next.pages[1], lesson.pages[1]);
  assert.deepEqual(lesson.pages[0].blocks, old);
  assert.deepEqual(next.pages[0].blocks, [old[0], ...first, old[1]]);
  assert.equal(new Set([...first, ...second].map(b => b.id)).size, 6);
  const blocks = prepareLesson(next).pages[0].blocks.slice(1, 4);
  assert.deepEqual(blocks.map(b => b.type), ['inline_select', 'teacher_notes', 'open_input']);
  assert.equal(needsReview(blocks[0]), false);
  assert.deepEqual([...blocks[0].text.matchAll(/\[([^\]]+)\]/g)].map(m => m[1].split('|').find(s => s.endsWith('*'))), ['like*', 'much*']);
});

test('all twenty visual palette entry points create native lesson blocks and round-trip through import', () => {
  const types = 'heading text table grammar_card image audio video link teacher_notes flashcards true_false multiple_choice matching inline_select gap_fill gap_fill_bank sentence_reorder categorization spinning_wheel open_input'.split(' ');
  const blocks = types.map(type => {
    const draft = createDefaultBlock(type);
    // Media intentionally start as an empty file slot until the teacher attaches something.
    if (['image','audio','video'].includes(type)) draft.url = 'https://example.test/lesson-media';
    assert.doesNotThrow(() => prepareBlock(draft), type);
    return draft;
  });
  assert.equal(new Set(blocks.map(b => b.id)).size, types.length);
  assert.equal(new Set(blocks.map(b => b.type)).size, 18);
  assert.deepEqual(prepareLesson({blocks}).pages[0].blocks.map(b => b.id), blocks.map(b => b.id));
});

test('each 1:1 template appends a copy to the active page and leaves other pages untouched', () => {
  const lesson = { pages: [{ id: 'existing', blocks: [{ id: 'old', type: 'text', text: 'Do not change.' }] }, { id: 'active', blocks: [] }] };
  let next = lesson;
  const ids = [];
  assert.deepEqual(LESSON_TEMPLATES.map(t => [t.id, t.blockCount]), [['cafe', 3], ['directions', 4], ['debate', 4]]);
  for (const template of LESSON_TEMPLATES) {
    for (let i = 0; i < 2; i++) {
      const blocks = createLessonTemplate(template.id);
      assert.equal(blocks.length, template.blockCount);
      const prepared = blocks.map(prepareBlock);
      assert.ok(prepared.every((b, idx) => b.type === blocks[idx].type));
      assert.equal(prepared.filter(b => b.type === 'teacher_notes').length, 1);
      assert.equal(prepared.at(-1).type, 'open_input');
      ids.push(...blocks.map(b => b.id));
      next = insertBuilderBlocks(next, 1, next.pages[1].blocks.length, blocks);
    }
  }
  assert.equal(next.pages[0], lesson.pages[0]);
  assert.equal(next.pages[1].blocks.length, 22);
  assert.deepEqual(lesson.pages[1].blocks, []);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(prepareLesson(next).pages[1].blocks.map(b => b.id), ids);
  assert.throws(() => createLessonTemplate('unknown'));
});

test('vocabulary bank uses one unambiguous answer per gap; templates are independent deep copies', () => {
  const vocabulary = createLessonTemplate('directions');
  const bank = vocabulary.find(b => b.type === 'gap_fill_bank');
  const keys = [...bank.text.matchAll(/\[([^\]]+)\]/g)].map(m => m[1]);
  assert.deepEqual(keys, ['go straight', 'turn left', 'opposite', 'traffic lights']);
  assert.ok(keys.every(word => !bank.distractors.includes(word)));
  vocabulary.find(b => b.type === 'flashcards').cards[0].front = 'edited';
  assert.equal(createLessonTemplate('directions')[0].cards[0].front, 'go straight');
  const debate = createLessonTemplate('debate');
  const wheel = debate.find(b => b.type === 'spinning_wheel');
  assert.equal(new Set(wheel.items).size, 4);
  assert.equal(wheel.eliminateMode, true);
  wheel.items.splice(0, 1);
  assert.equal(createLessonTemplate('debate').find(b => b.type === 'spinning_wheel').items.length, 4);
});

test('visual block catalog accounts for every supported palette entry and maps legacy types', async () => {
  const { BLOCK_GROUPS, blockPresentation } = await import('./src/frontend/components/builder/blockPresentation.js');
  const kinds = BLOCK_GROUPS.flatMap(g => g.items.map(i => i[0]));
  assert.equal(kinds.length, 20);
  assert.equal(new Set(kinds).size, kinds.length);
  assert.equal(new Set(BLOCK_GROUPS.map(g => g.tone)).size, 4);
  for (const kind of kinds) assert.ok(blockPresentation(kind).label && blockPresentation(kind).tone);
  assert.equal(blockPresentation('quiz').tone, 'lime');
  assert.equal(blockPresentation('teacher-notes').tone, 'violet');
  assert.equal(blockPresentation('speaking').tone, 'coral');
});

test('incomplete local visual drafts keep every page, block and media slot during recovery', async () => {
  const {restoreEditorDraft,importEditorLesson} = await import('./src/frontend/components/builder/lessonDraft.js');
  const draft={id:'foreign',title:'Draft',level:'A2',description:'',custom:'kept',pages:[
    {id:'p1',title:'Empty stage',blocks:[]},
    {id:'p2',title:'In progress',blocks:[{id:'b1',type:'text',text:''},{id:'b2',type:'image',images:[]},{id:'b3',type:'multiple_choice',question:'',options:['',''],correct:null}]}
  ]};
  assert.deepEqual(restoreEditorDraft(JSON.stringify(draft),'original'),{...draft,id:'original'});
  assert.throws(()=>importEditorLesson(JSON.stringify(draft),'original'));
  assert.throws(()=>restoreEditorDraft('{','original'));
});

test('legacy JSON import validates the shape and keeps the editor-selected lesson identity', async () => {
  const {restoreEditorDraft,importEditorLesson} = await import('./src/frontend/components/builder/lessonDraft.js');
  const text=JSON.stringify({id:'foreign',title:'Travel',blocks:[{id:'b1',type:'reading',content:'Read this.'}]});
  const result=importEditorLesson(text,'original');
  assert.equal(result.id,'original');
  assert.equal(result.pages[0].blocks[0].type,'text');
  assert.equal(restoreEditorDraft(text,'original').pages[0].blocks[0].text,'Read this.');
  const broken=JSON.stringify({pages:[{id:'p',blocks:[{id:'b',type:'multiple_choice',question:'Q',options:{bad:true}}]}]});
  assert.throws(()=>restoreEditorDraft(broken,'original'));
});
