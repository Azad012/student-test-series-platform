const { TestSeries, Question, Attempt, AttemptAnswer, getNextId, stripMongo } = require('../models');

/**
 * Grades an attempt against its test_series marking scheme and persists results.
 */
async function finalizeAttempt(attemptId, status = 'submitted') {
  const numId = Number(attemptId);
  const attempt = await Attempt.findOne({ id: numId }).lean();
  if (!attempt) return null;

  if (attempt.status !== 'in_progress') {
    return stripMongo(attempt);
  }

  const [test, questions, existingAnswers] = await Promise.all([
    TestSeries.findOne({ id: attempt.test_id }).lean(),
    Question.find({ test_id: attempt.test_id }).sort({ order_index: 1, id: 1 }).lean(),
    AttemptAnswer.find({ attempt_id: numId }).lean(),
  ]);

  const answerMap = new Map(existingAnswers.map((a) => [a.question_id, a]));
  const marksCorrect = Number(test?.marks_correct ?? 1);
  const negativeMarks = Number(test?.negative_marks ?? 0);

  let attemptedCount = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let unattemptedCount = 0;
  let score = 0;
  const totalQuestions = questions.length;
  const maxScore = Number((totalQuestions * marksCorrect).toFixed(2));
  const nowIso = new Date().toISOString();

  const bulkOps = [];
  for (const q of questions) {
    const ans = answerMap.get(q.id);
    const selected = ans?.selected_option || null;
    let isCorrect = null;
    let marksAwarded = 0;

    if (!selected) {
      unattemptedCount += 1;
    } else {
      attemptedCount += 1;
      if (selected === q.correct_option) {
        isCorrect = 1;
        correctCount += 1;
        marksAwarded = marksCorrect;
        score += marksCorrect;
      } else {
        isCorrect = 0;
        wrongCount += 1;
        marksAwarded = -negativeMarks;
        score -= negativeMarks;
      }
    }

    const roundedMarks = Number(marksAwarded.toFixed(2));
    if (ans) {
      bulkOps.push({
        updateOne: {
          filter: { attempt_id: numId, question_id: q.id },
          update: {
            $set: {
              is_correct: isCorrect,
              marks_awarded: roundedMarks,
              updated_at: nowIso,
            },
          },
        },
      });
    } else {
      const nextAnsId = await getNextId('attempt_answers');
      bulkOps.push({
        insertOne: {
          document: {
            id: nextAnsId,
            attempt_id: numId,
            question_id: q.id,
            selected_option: null,
            is_marked_for_review: 0,
            is_visited: 0,
            is_correct: isCorrect,
            marks_awarded: roundedMarks,
            updated_at: nowIso,
          },
        },
      });
    }
  }

  if (bulkOps.length > 0) {
    await AttemptAnswer.bulkWrite(bulkOps);
  }

  score = Number(score.toFixed(2));
  const accuracy = attemptedCount > 0 ? Number(((correctCount / attemptedCount) * 100).toFixed(1)) : 0;

  const startedMs = new Date(attempt.started_at).getTime();
  const expiresMs = new Date(attempt.expires_at).getTime();
  const endedMs = Math.min(Date.now(), expiresMs);
  const timeTakenSeconds = Math.max(0, Math.round((endedMs - startedMs) / 1000));

  const updated = await Attempt.findOneAndUpdate(
    { id: numId },
    {
      $set: {
        status,
        submitted_at: nowIso,
        total_questions: totalQuestions,
        attempted_count: attemptedCount,
        correct_count: correctCount,
        wrong_count: wrongCount,
        unattempted_count: unattemptedCount,
        score,
        max_score: maxScore,
        accuracy,
        time_taken_seconds: timeTakenSeconds,
      },
    },
    { returnDocument: 'after' }
  ).lean();

  return stripMongo(updated);
}

function isAttemptExpired(attempt) {
  if (!attempt || attempt.status !== 'in_progress') return false;
  return Date.now() >= new Date(attempt.expires_at).getTime();
}

module.exports = {
  finalizeAttempt,
  isAttemptExpired,
};
