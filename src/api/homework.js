import { parseWordBankText } from '../wordBank.js';
import { needsReview } from '../gradingMode.js';
import { ensureTables } from '../db/schema.js';
import { normalizeLessonPages } from './lessons.js';

import { areAnswersEquivalent, numericChoiceIndex, categoryExpectedIndex } from '../frontend/utils/grading.js';
export { normalizeAnswer, areAnswersEquivalent } from '../frontend/utils/grading.js';

const MAX_HOMEWORK_DATA_BYTES=1800000;
export async function submitHomework(env, payload, {assignment=null,sessionVersion=null,telegramGuard=null}={}) {
  await ensureTables(env);
  if(!payload||typeof payload!=='object'||Array.isArray(payload))return {error:'Некорректный формат работы. Ответы остались на устройстве.'};
  const { lessonId, studentId = '', studentName, answers = {} } = payload;
  if(typeof lessonId!=='string'||!lessonId.trim())return {error:'Lesson ID is required'};
  if(!answers||typeof answers!=='object'||Array.isArray(answers)||studentName!=null&&typeof studentName!=='string')return {error:'Проверьте формат ответов. Работа не была сохранена.'};
  if(new TextEncoder().encode(JSON.stringify(answers)).length>MAX_HOMEWORK_DATA_BYTES)return {error:'Работа слишком большая для сохранения. Ответы остались на устройстве.'};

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
          const studentAns = Object.hasOwn(answers,b.id)?answers[b.id]:undefined;
          let blockEarned = 0;
          let blockMax = 0;

          if (b.type === 'multiple_choice') {
            blockMax = 1;
            if (studentAns && numericChoiceIndex(studentAns.selected)!==null && numericChoiceIndex(studentAns.selected)===numericChoiceIndex(b.correct)) {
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
            const {keys}=parseWordBankText(b.text||'');
            blockMax=keys.length;
            if(studentAns?.placedSlots)for(const {answer,slotIndex} of keys){
              if(areAnswersEquivalent(studentAns.placedSlots[slotIndex]?.text||'',answer))blockEarned++;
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
            const placements = studentAns?.placements || {};
            items.forEach(it => {
              const expected=categoryExpectedIndex(it,b.categories);
              // Missing/invalid keys in legacy content are not invented or
              // used to penalize the learner.
              if(expected===null)return;
              blockMax++;
              const placed=Object.hasOwn(placements,it.id)?numericChoiceIndex(placements[it.id]):null;
              if(placed!==null&&placed===expected)blockEarned++;
            });
          }

          if (blockMax > 0) {
            totalEarnedPoints += blockEarned;
            totalMaxPoints += blockMax;
            Object.defineProperty(breakdown,b.id,{value:{earned:blockEarned,max:blockMax,isFullyCorrect:blockEarned===blockMax},enumerable:true,configurable:true,writable:true});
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
  const cleanName = ((studentName || 'Student').trim()||'Student');
  const storedAnswers=JSON.stringify({userAnswers:answers,breakdown,percentage});
  if(new TextEncoder().encode(storedAnswers).length>MAX_HOMEWORK_DATA_BYTES)return {error:'Работа слишком большая для сохранения. Ответы остались на устройстве.'};

  const values=[id,lessonId,studentId||'',cleanName,finalScore,finalTotal,storedAnswers];
  if(assignment){
    // D1 batch is transactional. The conditional INSERT and completion update
    // share one transaction: repeat clicks and concurrent submissions cannot
    // attach a guest's work or create two accepted submissions.
    const results=await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO homework_submissions (id,lesson_id,student_id,student_name,score,total_questions,answers)
        SELECT ?,?,?,?,?,?,? FROM student_assignments a
        JOIN managed_students m ON m.id=a.student_id AND m.teacher_id=a.teacher_id
        JOIN lessons l ON l.id=a.lesson_id AND (a.teacher_id='master_owner' OR l.teacher_id=a.teacher_id)
        WHERE a.id=? AND a.student_id=? AND a.lesson_id=? AND a.submission_id IS NULL AND m.archived_at IS NULL AND m.session_version=? ${telegramGuard?'AND '+telegramGuard.sql:''}
      `).bind(...values,assignment.id,studentId,lessonId,sessionVersion,...(telegramGuard?.params||[])),
      env.DB.prepare(`
        UPDATE student_assignments SET submission_id=?,submitted_at=unixepoch()
        WHERE id=? AND student_id=? AND lesson_id=? AND submission_id IS NULL
          AND EXISTS (SELECT 1 FROM homework_submissions WHERE id=? AND student_id=? AND lesson_id=?)
      `).bind(id,assignment.id,studentId,lessonId,id,studentId,lessonId)
    ]);
    if(results.some(r=>Number(r.meta?.changes??r.changes)===0))return {error:'Задание уже сдано или недоступно. Проверьте личный кабинет.',code:'assignment_conflict'};
  } else {
    const result=await env.DB.prepare(telegramGuard?
      `INSERT INTO homework_submissions (id,lesson_id,student_id,student_name,score,total_questions,answers) SELECT ?,?,?,?,?,?,? WHERE ${telegramGuard.sql}`:
      'INSERT INTO homework_submissions (id, lesson_id, student_id, student_name, score, total_questions, answers) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(...values,...(telegramGuard?.params||[])).run();
    if(telegramGuard&&Number(result.meta?.changes??result.changes)===0)return {error:'Привязка Telegram отключена. Войдите снова.',code:'auth_revoked'};
  }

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
      WHEN hs.student_id IS NOT NULL AND hs.student_id != '' THEN 'id:' || hs.student_id
      ELSE 'name:' || LOWER(TRIM(hs.student_name))
    END
    ORDER BY last_active DESC
  `);
  const { results } = await (scoped ? query.bind(teacherId) : query).all();

  return (results || []).map(r => {
    const earned = Number(r.total_earned_points) || 0;
    const possible = Number(r.total_possible_points) || 0;
    const accuracy = possible>0?Math.round((earned / possible)*100):null;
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
