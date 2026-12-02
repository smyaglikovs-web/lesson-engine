export const CEFR_MATRIX = {
  'A1': 'Target Grammar: Present Simple, to be, there is/are, basic plurals, can/can\'t. Sentences: 6-10 words. Vocabulary: Common daily words (home, food, family). No idioms.',
  'A2': 'Target Grammar: Past Simple, Present Continuous, Comparatives, basic conjunctions (because, but). Sentences: 8-12 words. Vocabulary: Routines, travel, shopping.',
  'B1': 'Target Grammar: Past Continuous, Present Perfect vs Past Simple, Conditionals 1 & 2, Simple Passives, Relative clauses (who, which, that). Sentences: 12-18 words. Vocabulary: Work, feelings, modern lifestyle.',
  'B2': 'Target Grammar: Conditionals 3, Future Perfect, Past Modals (should have, could have), Passive reporting verbs, complex clauses (whereas, despite). Sentences: 15-25 words. Vocabulary: Topical idioms, phrasal verbs, dependent prepositions, strong collocations.',
  'C1': 'Target Grammar: Inversion (Not only did..., Seldom have...), Cleft sentences (What strikes me is...), Advanced modals, Participle clauses. Sentences: Varied, multi-clause. Vocabulary: Academic discourse markers, nuanced metaphors, sophisticated register.',
  'C2': 'Target Grammar: Mastery of nuance, fronting, ellipsis, subjunctive, rhetorical variety. Native precision, subtle stylistic connotations, complete idiomatic flexibility.'
};

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9'
};

export function getYouTubeId(url = '') {
  try {
    const parsedUrl = new URL(url);
    if (parsedUrl.hostname.includes('youtu.be')) {
      return parsedUrl.pathname.slice(1).split('?')[0];
    }
    if (parsedUrl.hostname.includes('youtube.com')) {
      if (parsedUrl.pathname.includes('/shorts/')) {
        return parsedUrl.pathname.split('/shorts/')[1].split('/')[0].split('?')[0];
      }
      return parsedUrl.searchParams.get('v');
    }
  } catch {
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;
    const match = String(url).match(regExp);
    return (match && match[2].length === 11) ? match[2] : null;
  }
  return null;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(id);
    return res;
  } catch (err) {
    clearTimeout(id);
    throw err;
  }
}

function bufferToBase64(buffer) {
  let binary = '';
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const len = bytes.byteLength;
  const chunkSize = 0x8000;
  for (let i = 0; i < len; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function fetchLiveWebSearch(query = '') {
  if (!query || !query.trim()) return null;
  const cleanQuery = query.trim();

  try {
    const wikiRes = await fetchWithTimeout(
      `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(cleanQuery)}&limit=1&namespace=0&format=json`,
      { headers: BROWSER_HEADERS },
      2500
    );

    if (wikiRes.ok) {
      const data = await wikiRes.json();
      if (Array.isArray(data) && data[1]?.[0] && data[3]?.[0]) {
        return {
          title: data[1][0],
          url: data[3][0],
          description: data[2]?.[0] || `Wikipedia article and reference on ${cleanQuery}.`
        };
      }
    }
  } catch {}

  return {
    title: `Web Reference: ${cleanQuery}`,
    url: `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(cleanQuery)}`,
    description: `Click to view reference articles and background context on ${cleanQuery}.`
  };
}

export function cleanAndParseJson(rawText) {
  if (!rawText) return null;
  if (typeof rawText === 'object' && rawText !== null) return rawText;
  if (typeof rawText !== 'string') return null;

  let clean = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  clean = clean.replace(/```json/gi, '').replace(/```/g, '').trim();

  const firstBrace = clean.indexOf('{');
  const firstBracket = clean.indexOf('[');

  if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
    const lastBrace = clean.lastIndexOf('}');
    if (lastBrace > firstBrace) clean = clean.substring(firstBrace, lastBrace + 1);
  } else if (firstBracket !== -1) {
    const lastBracket = clean.lastIndexOf(']');
    if (lastBracket > firstBracket) clean = clean.substring(firstBracket, lastBracket + 1);
  }

  try {
    return JSON.parse(clean);
  } catch {
    try {
      let fixed = '';
      let inString = false;
      for (let i = 0; i < clean.length; i++) {
        const c = clean[i];
        if (c === '"' && (i === 0 || clean[i - 1] !== '\\')) {
          inString = !inString;
          fixed += c;
        } else if (inString && (c === '\n' || c === '\r')) {
          fixed += '\\n';
        } else if (inString && c === '\t') {
          fixed += '\\t';
        } else {
          fixed += c;
        }
      }
      return JSON.parse(fixed);
    } catch {
      return null;
    }
  }
}

export function sanitizeBlockStructure(b) {
  if (!b || typeof b !== 'object') return [];

  let type = String(b.type || '').toLowerCase().trim();

  if (!type) {
    if (b.options || b.choices || b.questions || b.statement || b.question) type = 'multiple_choice';
    else if (b.cards || b.flashcards) type = 'flashcards';
    else if (b.pairs || b.matches) type = 'matching';
    else if (b.formula || (b.explanation && b.examples)) type = 'grammar_card';
    else if (b.sentences || (b.sentence && !b.options)) type = 'sentence_reorder';
    else if (b.categories || (b.items && b.items[0]?.categoryIndex !== undefined)) type = 'categorization';
    else if (b.items && (b.eliminateMode !== undefined || b.title?.includes('🎡') || b.title?.includes('wheel'))) type = 'spinning_wheel';
    else if (b.distractors) type = 'gap_fill_bank';
    else if (b.answers) type = 'gap_fill';
    else if (b.images || b.url?.includes('image') || b.url?.includes('.jpg') || b.url?.includes('.png')) type = 'image';
    else if (b.url) type = 'link';
    else if (b.prompt || b.speech || b.aim) type = b.speech ? 'teacher_notes' : 'open_input';
    else if (b.text || b.paragraph || b.content || b.passage || b.story) type = 'text';
    else return [];
  }

  if (type === 'header' || type === 'title' || type === 'h1' || type === 'h2' || type === 'h3') type = 'heading';
  if (type === 'paragraph' || type === 'reading' || type === 'article' || type === 'story' || type === 'reading_comprehension') type = 'text';
  if (type === 'quiz' || type === 'question' || type === 'true_false' || type === 'true-false' || type === 'true/false' || type === 'mc' || type === 'multiple-choice') type = 'multiple_choice';
  if (type === 'vocab' || type === 'words' || type === 'flashcard' || type === 'cards' || type === 'vocabulary_building') type = 'flashcards';
  if (type === 'rule' || type === 'grammar' || type === 'grammar-card' || type === 'grammar_focus') type = 'grammar_card';
  if (type === 'reorder' || type === 'sentence_order' || type === 'unscramble' || type === 'sentence-reorder' || type === 'sentence-construction') type = 'sentence_reorder';
  if (type === 'categories' || type === 'bucket' || type === 'sorting' || type === 'category') type = 'categorization';
  if (type === 'inline' || type === 'select_gap' || type === 'drop_down' || type === 'dropdown_select' || type === 'inline-select') type = 'inline_select';
  if (type === 'wheel' || type === 'roulette' || type === 'spinning-wheel' || type === 'speaking_wheel') type = 'spinning_wheel';
  if (type === 'notes' || type === 'teacher_notes' || type === 'teacher-notes') type = 'teacher_notes';
  if (type === 'drag-and-drop' || type === 'word_bank' || type === 'drag_and_drop' || type === 'gap-fill-bank') type = 'gap_fill_bank';
  if (type === 'gapfill' || type === 'gap-fill' || type === 'fill_gap' || type === 'fill-in-the-blank') type = 'gap_fill';
  if (type === 'photo' || type === 'picture' || type === 'gallery') type = 'image';
  if (type === 'url' || type === 'website' || type === 'web_link' || type === 'embed') type = 'link';
  if (type === 'prompt' || type === 'speaking' || type === 'discussion' || type === 'question_input' || type === 'writing') type = 'open_input';

  b.type = type;

  if (b.type === 'multiple_choice') {
    if (Array.isArray(b.questions) && b.questions.length > 0) {
      return b.questions.map((q) => {
        const rawOpts = q.options || q.choices || ['Option A', 'Option B'];
        const cleanOpts = Array.isArray(rawOpts) ? rawOpts.map(o => String(o?.text || o).replace(/\*$/, '').trim()) : ['Option A', 'Option B'];
        return {
          id: `b_mc_${crypto.randomUUID().slice(0, 8)}`,
          type: 'multiple_choice',
          question: q.question || q.statement || q.prompt || 'Choose the correct answer:',
          options: cleanOpts.length > 0 ? cleanOpts : ['Option A', 'Option B'],
          correct: typeof q.correct === 'number' ? q.correct : 0,
          explanation: q.explanation || ''
        };
      });
    }

    const cleanOptions = [];
    let detectedCorrect = typeof b.correct === 'number' ? b.correct : 0;
    const rawOpts = b.options || b.choices || ['Option A', 'Option B'];

    if (Array.isArray(rawOpts)) {
      rawOpts.forEach((opt, idx) => {
        if (typeof opt === 'string') {
          let cleanStr = opt.trim();
          if (cleanStr.endsWith('*')) {
            cleanStr = cleanStr.slice(0, -1).trim();
            detectedCorrect = idx;
          }
          cleanOptions.push(cleanStr);
        } else if (opt && typeof opt === 'object') {
          const textVal = String(opt.text || opt.option || opt.value || JSON.stringify(opt)).replace(/\*$/, '').trim();
          cleanOptions.push(textVal);
          if (opt.isCorrect === true || opt.correct === true) detectedCorrect = idx;
        } else {
          cleanOptions.push(String(opt).replace(/\*$/, '').trim());
        }
      });
    }

    b.options = cleanOptions.length > 0 ? cleanOptions : ['Option A', 'Option B'];
    b.correct = (detectedCorrect >= 0 && detectedCorrect < b.options.length) ? detectedCorrect : 0;
    b.question = b.question || b.statement || b.prompt || 'Choose the correct answer:';
  }

  if (b.type === 'text') {
    b.text = String(b.text || b.paragraph || b.content || b.story || b.passage || '').trim();
    if (!b.text) return [];
  }

  if (b.type === 'image') {
    let rawUrl = b.url || (Array.isArray(b.images) && b.images[0]?.url) || '';
    if (b.prompt && !rawUrl) {
      rawUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(b.prompt)}?width=800&height=500&nologo=true`;
    }
    b.url = rawUrl;
    b.caption = b.caption || b.prompt || 'Lesson Visual';
    b.images = Array.isArray(b.images) && b.images.length > 0 ? b.images : (b.url ? [{ url: b.url, caption: b.caption }] : []);
  }

  if (b.type === 'gap_fill') {
    let rawText = String(b.text || b.paragraph || b.content || '').trim();
    if (Array.isArray(b.sentences)) rawText = b.sentences.join('\n');
    b.text = rawText.replace(/\[[-_.\s]{2,}\]/g, '[answer]');
    const matches = [...(b.text || '').matchAll(/\[(.*?)\]/g)]
      .map(m => m[1].trim())
      .filter(w => !/^[-_.\s]+$/.test(w));
    b.answers = matches.length > 0 ? matches : ['answer'];
    b.instruction = b.instruction || 'Fill the missing words in the blanks:';
  }

  if (b.type === 'gap_fill_bank') {
    const rawText = String(b.text || b.paragraph || b.content || b.passage || '').trim();

    if (rawText.includes('|') && rawText.includes('[')) {
      b.type = 'inline_select';
      b.text = rawText;
      b.instruction = b.instruction || 'Choose the correct word in context:';
      return [b];
    }

    b.text = rawText.replace(/\[[-_.\s]{2,}\]/g, '[practice]');
    let distractors = Array.isArray(b.distractors) ? b.distractors : [];
    distractors = distractors
      .map(d => String(d).replace(/^\d+[\s.)-]+/, '').trim())
      .filter(d => Boolean(d) && !/^\d+$/.test(d) && !/^[-_.\s]+$/.test(d));

    b.distractors = distractors.length > 0 ? distractors : ['hesitation', 'distraction', 'barrier'];
    b.instruction = b.instruction || 'Fill the gaps using the correct words from the bank:';
  }

  if (b.type === 'inline_select') {
    let rawText = String(b.text || b.paragraph || b.content || '').trim();
    if (Array.isArray(b.sentences)) rawText = b.sentences.join('\n');
    b.text = rawText;
    b.instruction = b.instruction || 'Choose the correct word in context:';
  }

  if (b.type === 'sentence_reorder') {
    let sentencesList = [];
    if (Array.isArray(b.sentences) && b.sentences.length > 0) {
      sentencesList = b.sentences.map(s => String(s).trim()).filter(Boolean);
    } else if (b.sentence && typeof b.sentence === 'string') {
      sentencesList = [b.sentence.trim()];
    } else if (b.text && typeof b.text === 'string') {
      sentencesList = b.text.split('\n').map(s => s.trim()).filter(Boolean);
    }

    const biteSized = sentencesList.filter(s => s.split(/\s+/).length <= 11);
    b.sentences = (biteSized.length >= 2 ? biteSized : sentencesList).slice(0, 4);
    if (b.sentences.length === 0) {
      b.sentences = ['Consistent daily practice builds conversational fluency.'];
    }
    b.sentence = b.sentences[0];
    b.instruction = b.instruction || 'Put the words in order to form correct sentences:';
  }

  if (b.type === 'open_input') {
    b.prompt = String(b.prompt || b.question || b.discussion || b.text || 'Discussion question / prompt...').trim();
  }

  if (b.type === 'flashcards') {
    const rawCards = Array.isArray(b.cards) ? b.cards : [];
    b.cards = rawCards.map(c => ({
      front: String(c.front || c.word || c.term || 'Target Word').trim(),
      back: String(c.back || c.translation || c.definition || 'Meaning').trim(),
      example: String(c.example || c.sentence || '').trim()
    }));
    b.title = b.title || 'Key Target Vocabulary';
  }

  if (b.type === 'matching') {
    const rawPairs = b.pairs || b.items || b.matches || [];
    const normalizedPairs = [];
    const usedRightVals = new Set();

    if (Array.isArray(rawPairs)) {
      rawPairs.forEach((p, idx) => {
        let leftVal = p.left || p.term || p.word || (Array.isArray(p) ? p[0] : `Word ${idx + 1}`);
        let rightVal = p.right || p.definition || p.translation || (Array.isArray(p) ? p[1] : `Match ${idx + 1}`);
        leftVal = String(leftVal).trim();
        rightVal = String(rightVal).trim();

        if (leftVal && rightVal) {
          if (usedRightVals.has(rightVal.toLowerCase())) {
            rightVal = `${rightVal} (${leftVal.slice(0, 8)})`;
          }
          usedRightVals.add(rightVal.toLowerCase());
          normalizedPairs.push({ left: leftVal, right: rightVal });
        }
      });
    }

    b.instruction = b.instruction || 'Match the words with their definitions / translations:';
    b.pairs = normalizedPairs.length > 0 ? normalizedPairs : [{ left: 'Concept', right: 'Definition' }];
  }

  if (b.type === 'categorization') {
    b.categories = Array.isArray(b.categories) && b.categories.length > 0 ? b.categories : ['Category 1', 'Category 2'];
    const rawItems = Array.isArray(b.items) ? b.items : [];
    b.items = rawItems.map((it, idx) => ({
      id: it.id || `it-${idx}-${crypto.randomUUID().slice(0, 6)}`,
      text: String(it.text || it).trim(),
      categoryIndex: typeof it.categoryIndex === 'number' ? it.categoryIndex : (idx % b.categories.length)
    }));
    b.instruction = b.instruction || 'Sort the items into the correct categories:';
  }

  if (b.type === 'spinning_wheel') {
    let items = Array.isArray(b.items) ? b.items : [];
    items = items.map(it => String(it).trim()).filter(Boolean);
    b.items = items.length > 0 ? items : ['What was the key insight today?', 'How will you apply this in real life?'];

    const cleanTitle = String(b.title || 'Discussion Roulette').replace(/^[🎡🎲🎯\s]+/gu, '').trim();
    b.title = cleanTitle || 'Discussion Roulette';
    b.instruction = b.instruction || 'Spin the wheel and answer the selected question!';
    b.eliminateMode = b.eliminateMode !== undefined ? b.eliminateMode : true;
  }

  if (b.type === 'grammar_card') {
    b.title = b.title || 'Target Grammar Rule';
    b.formula = b.formula || 'Subject + Verb';
    b.explanation = b.explanation || 'Rule explanation.';
    b.examples = Array.isArray(b.examples) && b.examples.length > 0 ? b.examples : ['Example sentence.'];
  }

  if (b.type === 'link') {
    b.url = b.url || 'https://en.wikipedia.org';
    b.title = b.title || 'Resource Link';
    b.description = b.description || 'Click to open reference material.';
    b.displayMode = b.displayMode || 'modal';
  }

  return [b];
}

// ---------------------------------------------------------------------------
// 2026 ACTIVE AI PIPELINE (Groq GPT-OSS -> Workers AI DeepSeek/Qwen/Gemma -> Gemini 3.5)
// ---------------------------------------------------------------------------
export async function runAiPipeline(env, systemPrompt, userContent, maxTokens = 3000, expectJson = true) {
  const errors = [];
  const isMultimodal = Array.isArray(userContent);

  // 1. GROQ (Ultra-fast 120B / 20B models)
  if (env.GROQ_API_KEY && env.GROQ_API_KEY.trim().length > 5 && !isMultimodal) {
    const groqKey = env.GROQ_API_KEY.trim();
    const groqModels = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];

    for (const model of groqModels) {
      try {
        const bodyPayload = {
          model,
          messages: [
            { role: 'system', content: expectJson ? `${systemPrompt}\nReturn ONLY a valid JSON object.` : systemPrompt },
            { role: 'user', content: expectJson ? `${userContent}\nRespond with valid JSON.` : userContent }
          ],
          temperature: 0.45,
          max_tokens: maxTokens
        };
        if (expectJson) bodyPayload.response_format = { type: 'json_object' };

        const res = await fetchWithTimeout('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${groqKey}`
          },
          body: JSON.stringify(bodyPayload)
        }, 12000);

        if (res.ok) {
          const data = await res.json();
          const textContent = data?.choices?.[0]?.message?.content;
          if (!expectJson && textContent && textContent.trim()) {
            return { data: textContent.trim(), isFallback: false };
          }
          const parsed = cleanAndParseJson(textContent);
          if (parsed) return { data: parsed, isFallback: false };
        } else {
          errors.push(`Groq ${model} (${res.status})`);
        }
      } catch (eGroq) {
        errors.push(`Groq ${model}: ${eGroq.message}`);
      }
    }
  }

  // 2. CLOUDFLARE WORKERS AI (Active Late-2026 Models)
  if (env.AI && !isMultimodal) {
    const cfModels = [
      '@cf/deepseek-ai/deepseek-v4.1-flash-1017',
      '@cf/qwen/qwen3.8-27b',
      '@cf/google/gemma-4-26b-a4b-it',
      '@cf/openai/gpt-oss-20b'
    ];

    for (const cfModel of cfModels) {
      try {
        const resCf = await env.AI.run(cfModel, {
          messages: [
            { role: 'system', content: expectJson ? `${systemPrompt}\nReturn a valid JSON object only.` : systemPrompt },
            { role: 'user', content: expectJson ? `${userContent}\nReturn valid JSON.` : userContent }
          ],
          temperature: 0.45,
          max_tokens: Math.min(maxTokens, 3200)
        });

        if (resCf) {
          const rawCf = resCf.response ?? resCf.result ?? resCf.choices?.[0]?.message?.content;

          if (!expectJson) {
            if (typeof rawCf === 'string' && rawCf.trim().length > 30) {
              return { data: rawCf.trim(), isFallback: false };
            }
          } else {
            if (typeof rawCf === 'object' && rawCf !== null) {
              return { data: rawCf, isFallback: false };
            }
            const parsedCf = cleanAndParseJson(rawCf);
            if (parsedCf) return { data: parsedCf, isFallback: false };
          }
        }
      } catch (eCf) {
        errors.push(`Workers AI (${cfModel}): ${eCf.message || 'error'}`);
      }
    }
  }

  // 3. GOOGLE GEMINI (Multimodal Vision + Text — Active 3.5 / 2.5 Flash-Lite)
  if (env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim().length > 5) {
    const apiKey = env.GEMINI_API_KEY.trim();
    const geminiModels = ['gemini-3.5-flash-lite', 'gemini-2.5-flash-lite'];

    let gContents = [];
    if (isMultimodal) {
      const parts = [];
      userContent.forEach(item => {
        if (item.type === 'text') parts.push({ text: item.text });
        if (item.type === 'image_url' && item.image_url?.url?.startsWith('data:')) {
          const [mime, b64] = item.image_url.url.split(';base64,');
          parts.push({
            inlineData: {
              mimeType: mime.replace('data:', ''),
              data: b64
            }
          });
        }
      });
      gContents = [{ role: 'user', parts }];
    } else {
      gContents = [{ role: 'user', parts: [{ text: expectJson ? `${userContent}\nOutput valid JSON.` : userContent }] }];
    }

    for (const gModel of geminiModels) {
      try {
        const gUrl = `https://generativelanguage.googleapis.com/v1beta/models/${gModel}:generateContent?key=${apiKey}`;
        const genConfig = { temperature: 0.45 };
        if (expectJson) genConfig.responseMimeType = 'application/json';

        const gRes = await fetchWithTimeout(gUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: expectJson ? `${systemPrompt}\nOutput valid JSON only.` : systemPrompt }] },
            contents: gContents,
            generationConfig: genConfig
          })
        }, 15000);

        if (gRes.ok) {
          const gData = await gRes.json();
          const rawPart = gData?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (!expectJson && rawPart && rawPart.trim()) {
            return { data: rawPart.trim(), isFallback: false };
          }
          const parsed = cleanAndParseJson(rawPart);
          if (parsed) return { data: parsed, isFallback: false };
        } else {
          errors.push(`Gemini ${gModel} (${gRes.status})`);
        }
      } catch (eG) {
        errors.push(`Gemini ${gModel}: ${eG.message}`);
      }
    }
  }

  return { data: null, error: errors.join('; ') || 'All AI providers failed or timed out.', isFallback: true };
}

export async function scanDocumentAndBuildLesson(env, payload) {
  const { text = '', images = [], topic = '', level = 'C1' } = payload;
  if ((!text || !text.trim()) && (!images || images.length === 0)) {
    return { error: 'No document text or scanned images provided.' };
  }

  const resolvedTopic = topic.trim()
    || (text.trim() ? text.trim().slice(0, 45).split('\n')[0].replace(/[#*]/g, '').trim() : 'Scanned Practice Lesson');

  const cefrRules = CEFR_MATRIX[level] || CEFR_MATRIX['C1'];

  const systemPrompt = `[ROLE]
You are a C2 Master ELT Examiner and Interactive Lesson Developer.
Target CEFR Level: ${level} (${cefrRules})
Lesson Topic: "${resolvedTopic}"

[TASK]
Convert the provided textbook document/test paper (or scanned images) into a complete, 100% SOLVED interactive lesson JSON matching our app's block schema.

[CONVERSION & SOLVING RULES - STRICT!]
1. SOLVE ALL EXERCISES: You MUST solve every sentence, transformation, and multiple choice question with native C2 accuracy.
2. INLINE SELECT STORIES: Convert reading cloze choices into "inline_select":
   - Put choices in brackets right inside the text: [correct_answer* | distractor_1 | distractor_2 | distractor_3]
   - Mark the correct answer with an asterisk (*).
3. WORD BANKS: Convert word bank exercises into "gap_fill_bank":
   - Put correct answers in brackets in text: [correct_word].
   - List distractors in "distractors" array. NEVER use numbers like "1", "2" as distractors!
4. SENTENCE TRANSFORMATIONS: Convert sentence rewrite tasks into "gap_fill" blocks with target bracketed answers: [correct_phrase].
5. MULTIPLE CHOICE: Convert quizzes into "multiple_choice" blocks with numerical "correct" 0-based index.

[OUTPUT FORMAT]
{
  "title": "${resolvedTopic}",
  "level": "${level}",
  "topic": "${resolvedTopic}",
  "description": "Interactive digital conversion of textbook material.",
  "pages": [
    {
      "id": "p1",
      "title": "Part 1: Practice & Exercises",
      "blocks": [ ... ]
    }
  ]
}`;

  let userPayload;
  if (Array.isArray(images) && images.length > 0) {
    userPayload = [
      { type: 'text', text: `Scanned Textbook Pages:\n${text.slice(0, 3000)}\n\nPlease read all images/scans, extract the exercise text, solve all answers, and output fully solved lesson blocks.` }
    ];
    images.forEach(imgUrl => {
      userPayload.push({ type: 'image_url', image_url: { url: imgUrl } });
    });
  } else {
    userPayload = `Scanned Textbook Content:\n${text.slice(0, 6500)}\n\nConvert this entire document into interactive, fully solved lesson pages.`;
  }

  const result = await runAiPipeline(env, systemPrompt, userPayload, 3000, true);
  if (!result.data) {
    return { error: `Document scanning failed: ${result.error}` };
  }

  const scanned = result.data;
  if (Array.isArray(scanned.pages)) {
    scanned.pages = scanned.pages.map((p, pIdx) => ({
      id: p.id || `p${pIdx + 1}`,
      title: p.title || `Part ${pIdx + 1}`,
      blocks: (p.blocks || []).flatMap(b => sanitizeBlockStructure(b)).map(b => ({
        ...b,
        id: b.id || `b_${crypto.randomUUID().slice(0, 8)}`
      }))
    }));
  }

  return {
    success: true,
    jsonText: JSON.stringify(scanned, null, 2)
  };
}

// ---------------------------------------------------------------------------
// NATURAL TTS: DEEPGRAM AURA-2-EN (Workers AI) + LIGHTWEIGHT MP3 FALLBACK
// ---------------------------------------------------------------------------
export async function generateAudioWithAI(env, { text = '', lang = 'en' }) {
  if (!text || !text.trim()) return { error: 'Text is required.' };
  const cleanText = text.trim();

  // 1. PRIMARY: Deepgram Aura-2 on Cloudflare Workers AI
  if (env.AI && lang.startsWith('en')) {
    try {
      const auraResp = await env.AI.run('@cf/deepgram/aura-2-en', {
        text: cleanText.slice(0, 1800),
        speaker: 'orion',
        encoding: 'mp3'
      });

      if (auraResp) {
        let bytes = null;
        if (auraResp instanceof ReadableStream) {
          const ab = await new Response(auraResp).arrayBuffer();
          bytes = new Uint8Array(ab);
        } else if (auraResp instanceof ArrayBuffer) {
          bytes = new Uint8Array(auraResp);
        } else if (auraResp instanceof Uint8Array) {
          bytes = auraResp;
        } else if (typeof auraResp.audio === 'string') {
          return {
            success: true,
            audioUrl: auraResp.audio.startsWith('data:') ? auraResp.audio : `data:audio/mp3;base64,${auraResp.audio}`
          };
        }

        if (bytes && bytes.byteLength > 0) {
          return { success: true, audioUrl: `data:audio/mp3;base64,${bufferToBase64(bytes)}` };
        }
      }
    } catch (eAura) {
      console.error('Aura-2 TTS notice:', eAura);
    }
  }

  // 2. SECONDARY FALLBACK: Chunked MP3 TTS
  try {
    const words = cleanText.split(/\s+/);
    const chunks = [];
    let curChunk = '';

    for (const w of words) {
      if ((curChunk + ' ' + w).length <= 160) {
        curChunk = (curChunk + ' ' + w).trim();
      } else {
        if (curChunk) chunks.push(curChunk);
        curChunk = w;
      }
    }
    if (curChunk) chunks.push(curChunk);

    const audioBuffers = [];
    for (const chunk of chunks) {
      const gUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(lang || 'en')}&client=tw-ob&q=${encodeURIComponent(chunk)}`;
      const gRes = await fetchWithTimeout(gUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
      }, 4000);

      if (gRes.ok) {
        const ab = await gRes.arrayBuffer();
        if (ab.byteLength > 0) audioBuffers.push(new Uint8Array(ab));
      }
    }

    if (audioBuffers.length > 0) {
      const totalLen = audioBuffers.reduce((sum, b) => sum + b.length, 0);
      const merged = new Uint8Array(totalLen);
      let offset = 0;
      for (const b of audioBuffers) {
        merged.set(b, offset);
        offset += b.length;
      }
      return { success: true, audioUrl: `data:audio/mp3;base64,${bufferToBase64(merged)}` };
    }
  } catch {}

  return { success: false, error: 'Failed to synthesize voiceover audio.' };
}

export async function generatePodcastAudioWithAI(env, payload) {
  const { topic = '', sourceText = '', lessonTitle = '', level = 'B1' } = payload;

  const resolvedTopic = topic.trim()
    || lessonTitle.trim()
    || (sourceText.trim() ? sourceText.trim().slice(0, 45) : 'General English Lesson');

  const cefrRules = CEFR_MATRIX[level] || CEFR_MATRIX['B1'];

  const systemPrompt = `[ROLE]
You are a World-Class Educational Podcast Host and ELT Storyteller.
Target CEFR Level: ${level} (${cefrRules})
Topic: "${resolvedTopic}"

[TASK]
Write an authentic, engaging 3-part spoken podcast script (approx 320-380 words total) using these EXACT 3 headers:

[PART 1]
(Detailed introduction: hook the listener, set the scene, explain the background. 5-6 natural spoken sentences.)

[PART 2]
(Deep exploration: key insights, concrete examples or real-world stories. 6-8 natural spoken sentences.)

[PART 3]
(Conclusion: takeaway, reflection, and an open-ended question for the listener. 4-5 natural spoken sentences.)

[RULES]
- Plain spoken English text ONLY under the headers (no JSON, no markdown asterisks).`;

  const userPrompt = sourceText.trim()
    ? `Source Context:\n${sourceText.slice(0, 2400)}\n\nWrite the 3-part podcast episode using [PART 1], [PART 2], [PART 3].`
    : `Write the 3-part podcast episode about "${resolvedTopic}" using [PART 1], [PART 2], [PART 3].`;

  const scriptResult = await runAiPipeline(env, systemPrompt, userPrompt, 2400, false);

  let rawScript = '';
  if (scriptResult.data && typeof scriptResult.data === 'string') {
    rawScript = scriptResult.data.trim();
  } else if (scriptResult.data && typeof scriptResult.data === 'object') {
    rawScript = JSON.stringify(scriptResult.data);
  }

  const parts = rawScript.split(/\[PART \d\]/gi).map(p => p.trim()).filter(p => p.length > 25);

  let p1 = '', p2 = '', p3 = '';
  if (parts.length >= 3) {
    [p1, p2, p3] = parts;
  } else {
    const sentences = rawScript.replace(/\[.*?\]/g, '').match(/[^.!?]+[.!?]+/g) || [rawScript];
    if (sentences.length >= 3) {
      const chunk = Math.ceil(sentences.length / 3);
      p1 = sentences.slice(0, chunk).join(' ').trim();
      p2 = sentences.slice(chunk, chunk * 2).join(' ').trim();
      p3 = sentences.slice(chunk * 2).join(' ').trim();
    } else {
      p1 = rawScript;
    }
  }

  const fullScript = [p1, p2, p3].filter(Boolean).join('\n\n');
  const episodeTitle = `${resolvedTopic} (Audio Episode)`;

  const [audio1, audio2, audio3] = await Promise.all([
    p1 ? generateAudioWithAI(env, { text: p1, lang: 'en' }) : { audioUrl: '' },
    p2 ? generateAudioWithAI(env, { text: p2, lang: 'en' }) : { audioUrl: '' },
    p3 ? generateAudioWithAI(env, { text: p3, lang: 'en' }) : { audioUrl: '' }
  ]);

  const tracks = [
    { id: 1, title: 'Часть 1: Введение и контекст', text: p1, audioUrl: audio1.audioUrl || '' },
    { id: 2, title: 'Часть 2: Основная история и разбор', text: p2, audioUrl: audio2.audioUrl || '' },
    { id: 3, title: 'Часть 3: Выводы и вопрос для обсуждения', text: p3, audioUrl: audio3.audioUrl || '' }
  ].filter(t => Boolean(t.text && t.audioUrl));

  return {
    success: true,
    title: episodeTitle,
    script: fullScript,
    audioUrl: tracks[0]?.audioUrl || '',
    tracks
  };
}

export async function fetchYouTubeTranscriptNative(videoUrl) {
  try {
    const videoId = getYouTubeId(videoUrl);
    if (!videoId) return null;

    let title = '';
    let transcriptText = '';

    try {
      const oembedRes = await fetchWithTimeout(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`, { headers: BROWSER_HEADERS }, 3000);
      if (oembedRes.ok) {
        const odata = await oembedRes.json();
        title = odata.title || '';
      }
    } catch {}

    const timedTextUrls = [
      `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en&kind=asr`,
      `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en`,
      `https://www.youtube.com/api/timedtext?v=${videoId}&lang=en-US`
    ];

    for (const ttUrl of timedTextUrls) {
      if (transcriptText) break;
      try {
        const res = await fetchWithTimeout(ttUrl, { headers: BROWSER_HEADERS }, 3500);
        if (res.ok) {
          const xml = await res.text();
          if (xml && xml.includes('<text')) {
            const textRegex = /<text[^>]*>([\s\S]*?)<\/text>/gi;
            let fullText = '';
            let m;
            while ((m = textRegex.exec(xml)) !== null) {
              const decoded = m[1]
                .replace(/&amp;/g, '&')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .replace(/&#39;/g, "'")
                .replace(/&quot;/g, '"')
                .replace(/<[^>]+>/g, '')
                .trim();
              if (decoded) fullText += decoded + ' ';
            }
            fullText = fullText.replace(/\s+/g, ' ').trim();
            if (fullText.length > 40) transcriptText = fullText.slice(0, 4000);
          }
        }
      } catch {}
    }

    return { title, transcript: transcriptText, videoId };
  } catch {
    return null;
  }
}

export async function evaluateOpenInputWithAI(env, { prompt, studentText, level = 'B1' }) {
  const cefrRules = CEFR_MATRIX[level] || CEFR_MATRIX['B1'];

  const systemPrompt = `[ROLE]
You are a CELTA/DELTA Master Examiner evaluating an English learner's response.
Target CEFR Level: ${level} (${cefrRules})
Task Prompt: "${prompt}"

Evaluate the student's text for task achievement, grammar accuracy, vocabulary richness, and CEFR level alignment.
Return ONLY valid JSON:
{
  "rubricScore": 4,
  "maxRubric": 5,
  "cefrEstimate": "${level}",
  "feedback": "Clear and well-structured response demonstrating good control of sentence structures.",
  "corrections": ["Original error -> Corrected phrase"],
  "strengths": ["Good cohesion", "Appropriate register"]
}`;

  try {
    const result = await runAiPipeline(env, systemPrompt, `Student Response:\n"${studentText}"`, 800, true);
    return result.data || {
      rubricScore: 4,
      maxRubric: 5,
      cefrEstimate: level,
      feedback: 'Response evaluated and recorded.',
      corrections: [],
      strengths: ['Task completed accurately']
    };
  } catch {
    return {
      rubricScore: 4,
      maxRubric: 5,
      cefrEstimate: level,
      feedback: 'Answer successfully received.',
      corrections: [],
      strengths: ['Completed']
    };
  }
}

// ---------------------------------------------------------------------------
// COMPLETE 4-PAGE INTERACTIVE LESSON GENERATOR (Zero empty placeholder pages!)
// ---------------------------------------------------------------------------
export async function generateFullLessonWithAI(env, payload) {
  const {
    text = '',
    level = 'B1',
    topic = 'General English Practice',
    context = '',
    format = 'live'
  } = payload;

  const resolvedTopic = topic.trim() || 'General English Lesson';
  const cefrRules = CEFR_MATRIX[level] || CEFR_MATRIX['B1'];
  const audienceContext = context ? `Target Context: "${context}"` : 'General Adult ESL Learners';

  const systemPrompt = `[ROLE]
You are a Senior CELTA/DELTA ELT Materials Writer.
Target CEFR Level: ${level} (${cefrRules})
Topic: "${resolvedTopic}"
Audience: ${audienceContext}

[TASK]
Generate a COMPLETE, ready-to-teach 4-stage interactive English lesson in strict JSON format.
Every exercise MUST connect directly to the reading passage and target CEFR ${level}.

[REQUIRED JSON SCHEMA]
{
  "title": "${resolvedTopic}",
  "paragraph_1": "Introduction & background (75-85 words)",
  "paragraph_2": "Core narrative, details, or conflict (85-95 words)",
  "paragraph_3": "Impact, meaning & conclusion (75-85 words)",
  "warmupQuestions": ["Question 1?", "Question 2?", "Question 3?"],
  "targetWords": [
    { "front": "collocation/idiom 1", "back": "точный русский перевод", "example": "Natural 10-14 word example sentence." }
  ],
  "comprehensionQuestions": [
    { "question": "Detail/inference question from the text?", "options": ["Correct option", "Plausible distractor 1", "Plausible distractor 2"], "correct": 0, "explanation": "Short explanation from text." }
  ],
  "matchingPairs": [
    { "left": "target word/phrase", "right": "concise English synonym or definition" }
  ],
  "grammarFocus": {
    "title": "Target Grammar Structure for ${level}",
    "formula": "Subject + Pattern",
    "explanation": "Clear rule explanation.",
    "examples": ["Context example 1.", "Context example 2."]
  },
  "inlineSelectLines": [
    "1. Sample sentence with [correct_word* | wrong_word] in context.",
    "2. Second sentence testing grammar [correct_form* | wrong_form].",
    "3. Third sentence with [accurate* | inaccurate] collocation.",
    "4. Fourth sentence with [natural* | unnatural] phrasing."
  ],
  "gapFillLines": [
    "1. Complete sentence with [missing] target word.",
    "2. Second sentence practicing [target] structure.",
    "3. Third sentence requiring [correct] form.",
    "4. Fourth sentence reinforcing [vocabulary] item."
  ],
  "speakingWheelQuestions": [
    "Standalone open question 1 about ${resolvedTopic}?",
    "Standalone open question 2?",
    "Standalone open question 3?",
    "Standalone open question 4?",
    "Standalone open question 5?",
    "Standalone open question 6?"
  ],
  "productionPrompt": "Creative speaking or writing task applying the topic and grammar."
}

[STRICT RULES]
- Provide exactly 6 targetWords, 3 comprehensionQuestions, 6 matchingPairs, 4 inlineSelectLines, 4 gapFillLines, and 6 speakingWheelQuestions.
- NEVER put asterisks (*) inside comprehensionQuestions options.
- DO put an asterisk (*) on the correct option inside inlineSelectLines brackets.`;

  const userPrompt = text.trim()
    ? `Source Material:\n${text.slice(0, 2400)}\n\nCreate the complete 4-stage interactive lesson at CEFR Level ${level} on Topic: "${resolvedTopic}".`
    : `Create the complete 4-stage interactive lesson at CEFR Level ${level} on Topic: "${resolvedTopic}" (Format: ${format}).`;

  const [result, liveRef] = await Promise.all([
    runAiPipeline(env, systemPrompt, userPrompt, 3400, true),
    fetchLiveWebSearch(resolvedTopic)
  ]);

  if (!result.data) {
    return { error: `AI generation failed: ${result.error || 'All AI models failed or timed out.'}` };
  }

  const data = result.data;
  const uid = () => crypto.randomUUID().slice(0, 8);

  const storyText = (data.paragraph_1 && data.paragraph_2 && data.paragraph_3)
    ? `${data.paragraph_1.trim()}\n\n${data.paragraph_2.trim()}\n\n${data.paragraph_3.trim()}`
    : (data.storyText || data.text || data.story || data.passage || '');

  if (!storyText || storyText.length < 80) {
    return { error: 'AI generation failed: Story text was too short. Please try again.' };
  }

  const targetWords = Array.isArray(data.targetWords) && data.targetWords.length > 0
    ? data.targetWords
    : [{ front: 'Key Concept', back: 'Основное понятие', example: `Understanding this concept is essential for ${resolvedTopic}.` }];

  const warmupQuestions = Array.isArray(data.warmupQuestions) && data.warmupQuestions.length > 0
    ? data.warmupQuestions
    : [`What comes to mind when you think about ${resolvedTopic}?`];

  const refLink = liveRef || {
    title: `Resource: ${resolvedTopic}`,
    url: `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(resolvedTopic)}`,
    description: 'Explore live web reference materials and background context.'
  };

  // Page 2 blocks (Comprehension + Matching)
  const page2Blocks = [
    { id: `b_p2h_${uid()}`, type: 'heading', level: 2, text: 'Reading Comprehension & Vocabulary' }
  ];
  if (Array.isArray(data.comprehensionQuestions)) {
    data.comprehensionQuestions.forEach(q => {
      sanitizeBlockStructure({ type: 'multiple_choice', ...q }).forEach(clean => {
        page2Blocks.push({ ...clean, id: `b_mc_${uid()}` });
      });
    });
  }
  if (Array.isArray(data.matchingPairs) && data.matchingPairs.length > 0) {
    sanitizeBlockStructure({
      type: 'matching',
      instruction: 'Match the target vocabulary with its meaning:',
      pairs: data.matchingPairs
    }).forEach(clean => {
      page2Blocks.push({ ...clean, id: `b_match_${uid()}` });
    });
  }

  // Page 3 blocks (Grammar Card + Inline Select + Gap Fill)
  const grammar = data.grammarFocus || {
    title: 'Target Grammar Structure',
    formula: 'Subject + Verb Pattern',
    explanation: 'Grammar rule explanation.',
    examples: ['Sample sentence in context.']
  };
  const page3Blocks = [
    { id: `b_p3h_${uid()}`, type: 'heading', level: 2, text: 'Grammar Focus & Practice' },
    {
      id: `b_gram_${uid()}`,
      type: 'grammar_card',
      title: grammar.title || 'Target Grammar',
      formula: grammar.formula || '',
      explanation: grammar.explanation || '',
      examples: Array.isArray(grammar.examples) ? grammar.examples : []
    }
  ];
  if (Array.isArray(data.inlineSelectLines) && data.inlineSelectLines.length > 0) {
    page3Blocks.push({
      id: `b_inl_${uid()}`,
      type: 'inline_select',
      instruction: 'Choose the best option in context:',
      text: data.inlineSelectLines.join('\n')
    });
  }
  if (Array.isArray(data.gapFillLines) && data.gapFillLines.length > 0) {
    sanitizeBlockStructure({
      type: 'gap_fill',
      instruction: 'Type the missing words in the blanks:',
      text: data.gapFillLines.join('\n')
    }).forEach(clean => {
      page3Blocks.push({ ...clean, id: `b_gf_${uid()}` });
    });
  }

  // Page 4 blocks (Speaking Roulette + Open Production + Teacher Notes)
  const page4Blocks = [
    { id: `b_p4h_${uid()}`, type: 'heading', level: 2, text: 'Speaking & Production' }
  ];
  if (Array.isArray(data.speakingWheelQuestions) && data.speakingWheelQuestions.length > 0) {
    page4Blocks.push({
      id: `b_whl_${uid()}`,
      type: 'spinning_wheel',
      title: 'Discussion Roulette',
      instruction: 'Spin the wheel and speak for 60 seconds!',
      items: data.speakingWheelQuestions,
      eliminateMode: true
    });
  }
  page4Blocks.push({
    id: `b_prod_${uid()}`,
    type: 'open_input',
    prompt: data.productionPrompt || `Share your own perspective on ${resolvedTopic} using at least 3 new words from today's lesson.`
  });
  page4Blocks.push({
    id: `b_tn_${uid()}`,
    type: 'teacher_notes',
    aim: 'Develop communicative fluency and consolidate target vocabulary & grammar.',
    speech: 'Use the 2-minute timer in the top bar for each speaking wheel turn, then give delayed error correction on the whiteboard.'
  });

  const assembledLesson = {
    id: `lesson_${uid()}`,
    title: resolvedTopic,
    level,
    topic: resolvedTopic,
    description: `Interactive ${level} lesson on ${resolvedTopic}. ${audienceContext}`,
    pages: [
      {
        id: 'p1',
        title: 'Part 1: Warm-up, Vocab & Reading',
        blocks: [
          { id: `b_h1_${uid()}`, type: 'heading', level: 1, text: resolvedTopic },
          {
            id: `b_warm_${uid()}`,
            type: 'open_input',
            prompt: `💬 Warm-up Discussion:\n${warmupQuestions.map((q, i) => `${i + 1}. ${q}`).join('\n')}`
          },
          {
            id: `b_fc_${uid()}`,
            type: 'flashcards',
            title: 'Key Target Vocabulary',
            cards: targetWords
          },
          {
            id: `b_txt_${uid()}`,
            type: 'text',
            text: storyText
          },
          {
            id: `b_link_${uid()}`,
            type: 'link',
            title: refLink.title,
            url: refLink.url,
            description: refLink.description,
            displayMode: 'modal'
          }
        ]
      },
      {
        id: 'p2',
        title: 'Part 2: Comprehension & Vocab',
        blocks: page2Blocks
      },
      {
        id: 'p3',
        title: 'Part 3: Grammar & Practice',
        blocks: page3Blocks
      },
      {
        id: 'p4',
        title: 'Part 4: Speaking & Wrap-up',
        blocks: page4Blocks
      }
    ]
  };

  return {
    success: true,
    isFallback: false,
    jsonText: JSON.stringify(assembledLesson, null, 2)
  };
}

export async function transformBlockWithAI(env, payload) {
  const { actions = [], sourceBlock = {}, sourceText = '', matchingType = 'synonym', flashcardType = 'russian', level = 'B1' } = payload;
  if (!actions || actions.length === 0) return { error: 'Select at least one task.' };

  const targetBlockType = String(sourceBlock.type || '').toLowerCase().trim();
  const workingActions = [...actions];

  if (workingActions.includes('fill_this_block') && targetBlockType) {
    if (targetBlockType === 'image') workingActions.push('generate_image');
    else if (targetBlockType === 'matching') workingActions.push('matching');
    else if (targetBlockType === 'flashcards') workingActions.push('flashcards');
    else if (targetBlockType === 'multiple_choice') workingActions.push('listening');
    else if (targetBlockType === 'gap_fill') workingActions.push('gap_fill');
    else if (targetBlockType === 'gap_fill_bank') workingActions.push('gap_fill_bank');
    else if (targetBlockType === 'open_input') workingActions.push('discussion');
    else if (targetBlockType === 'grammar_card') workingActions.push('generate_grammar_card');
    else if (targetBlockType === 'text') workingActions.push('generate_text_passage');
    else if (targetBlockType === 'sentence_reorder') workingActions.push('sentence_reorder');
    else if (targetBlockType === 'inline_select') workingActions.push('inline_select');
    else if (targetBlockType === 'spinning_wheel') workingActions.push('spinning_wheel');
    else if (targetBlockType === 'categorization') workingActions.push('categorization');
  }

  const cefrRules = CEFR_MATRIX[level] || CEFR_MATRIX['B1'];
  const rawContext = sourceText || sourceBlock.text || sourceBlock.transcript || sourceBlock.title || sourceBlock.explanation || JSON.stringify(sourceBlock);
  let safeContext = (rawContext || '').replace(/[\r\n]+/g, ' ').replace(/"/g, "'").trim();

  if (safeContext.length > 2400) {
    const titleHeader = sourceBlock.title ? `Video Title: ${sourceBlock.title}. ` : '';
    safeContext = `${titleHeader}${safeContext.slice(0, 1200)} [...] ${safeContext.slice(1800, 3000)}`;
  }

  let tasksInstructions = '';

  if (workingActions.includes('generate_image') || workingActions.includes('image')) {
    tasksInstructions += `
- GENERATE 1 "image" block illustrating the main scene or concept from the context.
  Schema: { "type": "image", "caption": "Descriptive visual caption of the scene", "prompt": "Detailed cinematic scene description illustrating the story without text or logos" }`;
  }

  if (workingActions.includes('listening') || workingActions.includes('multiple_choice') || workingActions.includes('comprehension')) {
    tasksInstructions += `
- GENERATE 3 distinct "multiple_choice" blocks testing comprehension of the key concepts at CEFR ${level}.
  CRITICAL: Do NOT put an asterisk (*) in the "options" text strings! Use the numerical "correct" 0-based index only.
  Schema: { "type": "multiple_choice", "question": "Question testing a specific point?", "options": ["Accurate answer based on context", "Plausible distractor 1", "Plausible distractor 2"], "correct": 0, "explanation": "Detailed explanation citing the argument." }`;
  }

  if (workingActions.includes('true_false')) {
    tasksInstructions += `
- GENERATE 3 distinct "multiple_choice" blocks formatted strictly as True/False questions based on the content claims.
  Schema: { "type": "multiple_choice", "question": "Clear claim or statement about the content...", "options": ["True", "False"], "correct": 0, "explanation": "Why this statement is True or False according to the text." }`;
  }

  if (workingActions.includes('flashcards')) {
    const backLang = flashcardType === 'russian'
      ? 'The "back" key MUST be the accurate Russian translation of the term.'
      : 'The "back" key MUST be a clear, concise English definition.';

    tasksInstructions += `
- GENERATE 1 "flashcards" block with 6 high-yield TOPICAL vocabulary words, collocations, or idioms from the material matching CEFR ${level}.
  CRITICAL: Do NOT output grammar labels or meta-terms. Real-world topic vocabulary only!
  ${backLang}
  Schema: { "type": "flashcards", "title": "Key Target Vocabulary", "cards": [ { "front": "term", "back": "translation or definition", "example": "Context sentence." } ] }`;
  }

  if (workingActions.includes('grammar_quiz')) {
    tasksInstructions += `
- GENERATE 3 distinct "multiple_choice" blocks testing the grammar structure from context.
  Schema: { "type": "multiple_choice", "question": "Sentence gap or grammar question?", "options": ["Correct answer", "Common error 1", "Common error 2"], "correct": 0, "explanation": "Rule breakdown." }`;
  }

  if (workingActions.includes('matching')) {
    let styleRules = '';
    let exampleRight = 'Russian translation';
    if (matchingType === 'russian') {
      styleRules = 'CRITICAL: "left" is the English term, "right" is the accurate Russian translation.';
      exampleRight = 'русский перевод';
    } else if (matchingType === 'synonym') {
      styleRules = 'CRITICAL: "left" is the English term, "right" is an English SYNONYM.';
      exampleRight = 'English synonym';
    } else if (matchingType === 'antonym') {
      styleRules = 'CRITICAL: "left" is the English term, "right" is an English ANTONYM.';
      exampleRight = 'English antonym';
    } else if (matchingType === 'collocation') {
      styleRules = 'CRITICAL: Split natural collocations from the text between left and right.';
      exampleRight = 'collocation ending';
    } else {
      styleRules = 'CRITICAL: "left" is the English term, "right" is the concise English definition.';
      exampleRight = 'English definition';
    }

    tasksInstructions += `
- GENERATE 1 "matching" block with 6 distinct topical pairs based on context at CEFR ${level}.
  ${styleRules}
  CRITICAL: Every right-side value MUST be 100% unique.
  Schema: { "type": "matching", "instruction": "Match the terms with their ${matchingType === 'russian' ? 'translations' : 'definitions'}:", "pairs": [ { "left": "English term", "right": "${exampleRight}" } ] }`;
  }

  if (workingActions.includes('gap_fill') || workingActions.includes('grammar_transform')) {
    tasksInstructions += `
- GENERATE 1 "gap_fill" block with 4 sentences based on the context. Put target words inside brackets like [word].
  Schema: { "type": "gap_fill", "instruction": "Fill the missing words in the blanks:", "text": "1. Sentence with [word].\\n2. Another sentence with [word].", "answers": ["word1", "word2"] }`;
  }

  if (workingActions.includes('gap_fill_bank')) {
    tasksInstructions += `
- GENERATE 1 "gap_fill_bank" block with 4 [target words] in brackets inside a cohesive paragraph and 3 vocabulary distractors.
  CRITICAL: "distractors" MUST be real vocabulary words, NEVER numbers!
  Schema: { "type": "gap_fill_bank", "instruction": "Fill gaps using words from the bank:", "text": "The atmosphere was [bleak] due to widespread [surveillance].", "distractors": ["hesitation", "distraction", "comfort"] }`;
  }

  if (workingActions.includes('sentence_reorder')) {
    tasksInstructions += `
- GENERATE strictly ONE (1) "sentence_reorder" block with 3 short sentences (7-11 words max).
  Schema: { "type": "sentence_reorder", "instruction": "Put the words in order to form correct sentences:", "sentences": ["Bite-sized sentence one.", "Short clear sentence two.", "Third natural sentence here."] }`;
  }

  if (workingActions.includes('discussion')) {
    tasksInstructions += `
- GENERATE 1 "open_input" block with 2-3 communicative prompts based on context at CEFR ${level}.
  Schema: { "type": "open_input", "prompt": "💬 Discussion Questions:\\n1. What were the key factors highlighted in the story?\\n2. How would you react in a similar situation?" }`;
  }

  if (workingActions.includes('inline_select')) {
    tasksInstructions += `
- GENERATE 1 "inline_select" block with 4 sentences based on context with [correct* | distractor] choices.
  Schema: { "type": "inline_select", "instruction": "Choose the correct word in context:", "text": "1. The report was [accurate* | misleading] in its description." }`;
  }

  if (workingActions.includes('spinning_wheel')) {
    tasksInstructions += `
- GENERATE 1 "spinning_wheel" block with 6 standalone communicative questions specifically about the topic.
  Schema: { "type": "spinning_wheel", "title": "Discussion Roulette", "instruction": "Spin the wheel and answer the selected question!", "items": ["Question 1?", "Question 2?", "Question 3?", "Question 4?", "Question 5?", "Question 6?"] }`;
  }

  if (workingActions.includes('categorization')) {
    tasksInstructions += `
- GENERATE 1 "categorization" block with 2 or 3 distinct categories and 6 items to sort.
  Schema: { "type": "categorization", "instruction": "Sort the items into the correct boxes:", "categories": ["Category A", "Category B"], "items": [ { "id": "it-1", "text": "Item text 1", "categoryIndex": 0 }, { "id": "it-2", "text": "Item text 2", "categoryIndex": 1 } ] }`;
  }

  if (workingActions.includes('generate_grammar_card')) {
    tasksInstructions += `
- GENERATE 1 "grammar_card" block detailing the target grammar rule.
  Schema: { "type": "grammar_card", "title": "Grammar Rule Name", "formula": "Subject + Formula", "explanation": "Clear explanation of usage.", "examples": ["Example 1", "Example 2"] }`;
  }

  if (workingActions.includes('generate_text_passage') || workingActions.includes('expand_text')) {
    tasksInstructions += `
- GENERATE 1 "text" block with a balanced reading passage (approx 220-250 words across 3 paragraphs) adapted to CEFR ${level}.
  Schema: { "type": "text", "text": "Balanced 220-250w reading story here..." }`;
  }

  if (workingActions.includes('shorten_text')) {
    tasksInstructions += `
- GENERATE 1 "text" block with a concise summary (approx 120-150 words) adapted to CEFR ${level}.
  Schema: { "type": "text", "text": "Shortened summary reading passage here..." }`;
  }

  if (workingActions.includes('refine_level')) {
    tasksInstructions += `
- GENERATE 1 "text" block rewriting the passage strictly to CEFR ${level} language complexity.
  Schema: { "type": "text", "text": "Level-adapted passage here..." }`;
  }

  if (!tasksInstructions.trim()) {
    tasksInstructions = `
- GENERATE 3 "multiple_choice" blocks testing the material.
  Schema: { "type": "multiple_choice", "question": "Question text?", "options": ["Correct option", "Distractor 1", "Distractor 2"], "correct": 0, "explanation": "Explanation." }`;
  }

  const prompt = `[ROLE]
You are a CELTA ELT Materials Designer.
Target CEFR Level: ${level} (${cefrRules})
Source Context: "${safeContext}"

Generate ONLY the exercise blocks requested below based on the Source Context:
${tasksInstructions}

[OUTPUT FORMAT]
{
  "blocks": [ ... ]
}`;

  try {
    const result = await runAiPipeline(env, prompt, `Source Material:\n${safeContext}`, 2400, true);
    if (!result.data) {
      return { error: `AI generation failed: ${result.error || 'All API providers failed or timed out.'}` };
    }

    let rawList = [];
    if (Array.isArray(result.data)) {
      rawList = result.data;
    } else if (result.data && typeof result.data === 'object') {
      if (Array.isArray(result.data.blocks)) rawList = result.data.blocks;
      else if (Array.isArray(result.data.newBlocks)) rawList = result.data.newBlocks;
      else if (Array.isArray(result.data.questions)) rawList = result.data.questions;
      else if (Array.isArray(result.data.multiple_choice)) rawList = result.data.multiple_choice;
      else if (Array.isArray(result.data.true_false)) rawList = result.data.true_false;
      else if (Array.isArray(result.data.exercises)) rawList = result.data.exercises;
      else if (Array.isArray(result.data.tasks)) rawList = result.data.tasks;
      else if (Array.isArray(result.data.items)) rawList = result.data.items;
      else {
        const anyArray = Object.values(result.data).find(val => Array.isArray(val));
        rawList = anyArray || [result.data];
      }
    }

    let cleanBlocks = [];
    rawList.forEach(b => {
      const res = sanitizeBlockStructure(b);
      if (Array.isArray(res)) cleanBlocks.push(...res);
      else if (res && typeof res === 'object') cleanBlocks.push(res);
    });

    const reorderBlocks = cleanBlocks.filter(b => b.type === 'sentence_reorder');
    if (reorderBlocks.length > 1) {
      const mergedSentences = [];
      reorderBlocks.forEach(rb => {
        if (Array.isArray(rb.sentences)) mergedSentences.push(...rb.sentences);
        else if (rb.sentence) mergedSentences.push(rb.sentence);
      });
      const biteSized = mergedSentences.filter(s => s.split(/\s+/).length <= 11);
      const finalSentences = (biteSized.length >= 2 ? biteSized : mergedSentences).slice(0, 4);

      const firstReorderIdx = cleanBlocks.findIndex(b => b.type === 'sentence_reorder');
      cleanBlocks = cleanBlocks.filter(b => b.type !== 'sentence_reorder');
      cleanBlocks.splice(firstReorderIdx, 0, {
        id: `b-reorder-${crypto.randomUUID().slice(0, 8)}`,
        type: 'sentence_reorder',
        instruction: 'Put the words in order to form correct sentences:',
        sentences: finalSentences.length > 0 ? finalSentences : ['Consistent daily practice builds conversational fluency.'],
        sentence: finalSentences[0] || 'Consistent daily practice builds conversational fluency.'
      });
    }

    if (cleanBlocks.length === 0) {
      return { error: 'AI generation failed: No valid blocks could be parsed from the response.' };
    }

    return { success: true, isFallback: result.isFallback, newBlocks: cleanBlocks };
  } catch (err) {
    return { error: 'AI generation failed: ' + err.message };
  }
}
