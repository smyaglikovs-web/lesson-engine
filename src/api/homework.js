import { needsReview } from '../gradingMode.js';
import { ensureTables } from '../db/schema.js';
import { normalizeLessonPages } from './lessons.js';

import { areAnswersEquivalent } from '../frontend/utils/grading.js';
export { normalizeAnswer, areAnswersEquivalent } from '../frontend/utils/grading.js';

export async function submitHomework(env, payload) {
  await ensureTables(env);
  const { lessonId, studentId = '', studentName, answers = {} } = payload;

  if (!lessonId) return { error: 'Lesson ID is required' };

  let totalEarnedPoints = 0;
  let totalMaxPoints = 0;
  const breakdown = {};

  try {
    const row = await env.DB.prepare('SELECT data, topic FROM lessons WHERE id = ?').bind(lessonId).first();
    if (!row?.data) return { error: 'Урок не найден. Ответы остались на устройстве.' };
    {
      const rawDef = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
      // Use identical deterministic block normalization as getSingleLesson & RoomView
      const pages = normalizeLessonPages(rawDef, row.topic || 'Part 1', false);

      pages.forEach(page => {
        (page.blocks || []).forEach(b => {
          if (needsReview(b)) return;
          const studentAns = answers[b.id];
          let blockEarned = 0;
          let blockMax = 0;

          if (b.type === 'multiple_choice') {
            blockMax = 1;
            if (studentAns && studentAns.selected !== undefined && studentAns.selected !== null && Number(studentAns.selected) === Number(b.correct)) {
              blockEarned = 1;
            }
          } else if (b.type === 'gap_fill') {
            const lines = (b.text || '').split('\n').filter(line => line.trim().length > 0);
            lines.forEach((line, lineIdx) => {
              const parts = line.split(/\[(.*?)\]/);
              for (let i = 1; i < parts.length; i += 2) {
                const targetWord = parts[i].trim().replace(/\*$/, '');
                if (!/^[-_.\s]+$/.test(targetWord)) {
                  blockMax++;
                  const key = `${lineIdx}_${i}`;
                  const studentVal = studentAns?.userAnswers?.[key] || '';
                  if (areAnswersEquivalent(studentVal, targetWord)) blockEarned++;
                }
              }
            });
          } else if (b.type === 'gap_fill_bank') {
            const rawParts = (b.text || '').split(/\[(.*?)\]/);
            const correctAns = rawParts
              .filter((_, idx) => idx % 2 === 1)
              .map(w => w.trim())
              .filter(w => !/^[-_.\s]+$/.test(w));

            blockMax = correctAns.length;
            if (studentAns && studentAns.placedSlots) {
              correctAns.forEach((ans, idx) => {
                const userPlaced = studentAns.placedSlots[idx]?.text || '';
                if (areAnswersEquivalent(userPlaced, ans)) blockEarned++;
              });
            }
          } else if (b.type === 'inline_select') {
            const selections = studentAns?.selections || {};
            const lines = (b.text || '').split('\n').filter(l => l.trim().length > 0);
            lines.forEach((line, lineIdx) => {
              const parts = line.split(/\[(.*?)\]/);
              for (let i = 1; i < parts.length; i += 2) {
                blockMax++;
                const key = `${lineIdx}_${i}`;
                const rawOptions = parts[i].split('|').map(o => o.trim());
                let expected = '';
                rawOptions.forEach(opt => {
                  if (opt.endsWith('*')) expected = opt.slice(0, -1).trim();
                });
                if (areAnswersEquivalent(selections[key] || '', expected)) blockEarned++;
              }
            });
          } else if (b.type === 'matching') {
            const expectedPairs = Array.isArray(b.pairs) ? b.pairs : [];
            blockMax = expectedPairs.length;
            const submittedPairs = Array.isArray(studentAns?.matched) ? studentAns.matched : [];
            const unused = submittedPairs.slice();
            expectedPairs.forEach(exp => {
              const index = unused.findIndex(sub => areAnswersEquivalent(sub?.left, exp.left) && areAnswersEquivalent(sub?.right, exp.right));
              if (index >= 0) {
                unused.splice(index, 1);
                blockEarned++;
              }
            });
          } else if (b.type === 'sentence_reorder') {
            const sentencesList = Array.isArray(b.sentences) && b.sentences.length > 0
              ? b.sentences
              : (b.sentence ? [b.sentence] : []);

            blockMax = sentencesList.length > 0 ? sentencesList.length : 1;

            if (studentAns) {
              if (studentAns.sentenceAnswers && typeof studentAns.sentenceAnswers === 'object') {
                sentencesList.forEach((targetSent, sIdx) => {
                  const sState = studentAns.sentenceAnswers[sIdx];
                  if (Array.isArray(sState?.selectedWordObjects)) {
                    const userText = sState.selectedWordObjects.map(w => w?.text).join(' ');
                    if (areAnswersEquivalent(userText, targetSent)) blockEarned++;
                  }
                });
              } else if (Array.isArray(studentAns.selectedWordObjects)) {
                const userText = studentAns.selectedWordObjects.map(w => w?.text).join(' ');
                if (areAnswersEquivalent(userText, sentencesList[0] || b.sentence || '')) {
                  blockEarned = 1;
                }
              }
            }
          } else if (b.type === 'categorization') {
            const items = Array.isArray(b.items) ? b.items : [];
            blockMax = items.length;
            const placements = studentAns?.placements || {};
            items.forEach(it => {
              if (placements[it.id] !== undefined && Number(placements[it.id]) === Number(it.categoryIndex)) {
                blockEarned++;
              }
            });
          }

          if (blockMax > 0) {
            totalEarnedPoints += blockEarned;
            totalMaxPoints += blockMax;
            breakdown[b.id] = { earned: blockEarned, max: blockMax, isFullyCorrect: blockEarned === blockMax };
          }
        });
      });
    }
  } catch (e) {
    console.error('Grading error:', e);
    return { error: 'Не удалось проверить работу. Попробуйте ещё раз.' };
  }

  const finalScore = totalMaxPoints > 0 ? totalEarnedPoints : 0;
  const finalTotal = totalMaxPoints;
  const percentage = finalTotal ? Math.round((finalScore / finalTotal) * 100) : null;

  const id = `sub_${crypto.randomUUID().slice(0, 12)}`;
  const cleanName = (studentName || 'Student').trim();

  await env.DB.prepare(
    'INSERT INTO homework_submissions (id, lesson_id, student_id, student_name, score, total_questions, answers) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind(
    id,
    lessonId,
    studentId || '',
    cleanName,
    finalScore,
    finalTotal,
    JSON.stringify({ userAnswers: answers, breakdown, percentage })
  ).run();

  return { success: true, id, score: finalScore, total_questions: finalTotal, maxScore: finalTotal, percentage, breakdown };
}

export async function getHomeworkSubmissions(env, lessonId) {
  await ensureTables(env);
  const { results } = await env.DB.prepare(
    'SELECT id, student_id, student_name, score, total_questions, answers, created_at FROM homework_submissions WHERE lesson_id = ? ORDER BY created_at DESC'
  ).bind(lessonId).all();

  return results || [];
}

export async function getStudentsDirectory(env, teacherId = null) {
  await ensureTables(env);
  const scoped = teacherId !== null;
  const query = env.DB.prepare(`
    SELECT
      MAX(TRIM(hs.student_name)) AS display_name,
      COUNT(hs.id) AS total_homeworks,
      SUM(hs.score) AS total_earned_points,
      SUM(hs.total_questions) AS total_possible_points,
      MAX(hs.created_at) AS last_active
    FROM homework_submissions hs
    ${scoped ? 'WHERE hs.lesson_id IN (SELECT id FROM lessons WHERE teacher_id = ?)' : ''}
    GROUP BY CASE
      WHEN hs.student_id IS NOT NULL AND hs.student_id != '' THEN hs.student_id
      ELSE LOWER(TRIM(hs.student_name))
    END
    ORDER BY last_active DESC
  `);
  const { results } = await (scoped ? query.bind(teacherId) : query).all();

  return (results || []).map(r => {
    const earned = Number(r.total_earned_points) || 0;
    const possible = Number(r.total_possible_points) || 1;
    const accuracy = Math.round((earned / possible) * 100);
    return {
      name: r.display_name || 'Student',
      totalSubmissions: r.total_homeworks,
      earnedPoints: earned,
      possiblePoints: possible,
      accuracyPercentage: accuracy,
      lastActive: r.last_active
    };
  });
}
