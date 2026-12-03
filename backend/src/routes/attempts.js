const express = require('express');
const {
  User,
  Course,
  CourseEnrollment,
  TestSeries,
  Question,
  Attempt,
  AttemptAnswer,
  getNextId,
  stripMongo,
} = require('../models');
const { authenticate, requireRole } = require('../utils/auth');
const { finalizeAttempt, isAttemptExpired } = require('../utils/grading');
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();

// Start or resume an attempt for a test
router.post('/tests/:testId/start', authenticate, requireRole('student'), asyncHandler(async (req, res) => {
  const testId = Number(req.params.testId);
  const studentId = Number(req.user.id);

  const test = await TestSeries.findOne({ id: testId }).lean();
  if (!test || !test.is_published) {
    return res.status(404).json({ error: 'Test series not found or unavailable' });
  }

  const course = await Course.findOne({ id: test.course_id }).lean();
  if (!course || !course.is_published) {
    return res.status(404).json({ error: 'Test series not found or unavailable' });
  }

  const enrollment = await CourseEnrollment.findOne({
    course_id: test.course_id,
    student_id: studentId,
  }).lean();

  if (!enrollment) {
    return res.status(403).json({ error: 'Please enroll in this course before taking the test' });
  }

  const questions = await Question.find({ test_id: testId })
    .select('-_id id order_index subject question_text option_a option_b option_c option_d')
    .sort({ order_index: 1, id: 1 })
    .lean();

  if (questions.length === 0) {
    return res.status(400).json({ error: 'This test does not have any questions yet' });
  }

  let attempt = await Attempt.findOne({
    test_id: testId,
    student_id: studentId,
    status: 'in_progress',
  })
    .sort({ id: -1 })
    .lean();

  if (attempt && isAttemptExpired(attempt)) {
    await finalizeAttempt(attempt.id, 'auto_submitted');
    attempt = null;
  }

  if (!attempt) {
    if (!test.allow_multiple_attempts) {
      const prior = await Attempt.findOne({
        test_id: testId,
        student_id: studentId,
        status: { $ne: 'in_progress' },
      })
        .select('id')
        .lean();
      if (prior) {
        return res.status(403).json({ error: 'Multiple attempts are not allowed for this test' });
      }
    }

    const startedMs = Date.now();
    const expiresMs = startedMs + test.duration_minutes * 60 * 1000;
    const attemptId = await getNextId('attempts');

    const created = await Attempt.create({
      id: attemptId,
      test_id: testId,
      student_id: studentId,
      status: 'in_progress',
      started_at: new Date(startedMs).toISOString(),
      expires_at: new Date(expiresMs).toISOString(),
      total_questions: questions.length,
      max_score: Number((questions.length * Number(test.marks_correct)).toFixed(2)),
    });
    attempt = created.toObject();
  }

  const savedAnswers = await AttemptAnswer.find({ attempt_id: attempt.id })
    .select('-_id question_id selected_option is_marked_for_review is_visited')
    .lean();

  const remainingSeconds = Math.max(
    0,
    Math.floor((new Date(attempt.expires_at).getTime() - Date.now()) / 1000)
  );

  return res.json({
    attempt: stripMongo(attempt),
    test: {
      id: test.id,
      course_id: test.course_id,
      title: test.title,
      description: test.description,
      duration_minutes: test.duration_minutes,
      marks_correct: test.marks_correct,
      negative_marks: test.negative_marks,
    },
    remainingSeconds,
    questions,
    savedAnswers,
  });
}));

// Save answer / mark for review / visited status during exam
router.put('/:attemptId/answer', authenticate, requireRole('student'), asyncHandler(async (req, res) => {
  const attemptId = Number(req.params.attemptId);
  const studentId = Number(req.user.id);
  const { questionId, selectedOption = null, isMarkedForReview = false, isVisited = true } = req.body || {};

  const attempt = await Attempt.findOne({ id: attemptId, student_id: studentId }).lean();
  if (!attempt) {
    return res.status(404).json({ error: 'Attempt not found' });
  }
  if (attempt.status !== 'in_progress') {
    return res.status(409).json({ error: 'Attempt has already been submitted', attempt: stripMongo(attempt) });
  }
  if (isAttemptExpired(attempt)) {
    const finalized = await finalizeAttempt(attempt.id, 'auto_submitted');
    return res.status(409).json({ error: 'Time expired; attempt was auto-submitted', expired: true, attempt: finalized });
  }

  const question = await Question.findOne({
    id: Number(questionId),
    test_id: attempt.test_id,
  })
    .select('id')
    .lean();
  if (!question) {
    return res.status(400).json({ error: 'Question does not belong to this test' });
  }

  const cleanOption =
    selectedOption === null || selectedOption === undefined || selectedOption === ''
      ? null
      : String(selectedOption).toUpperCase();

  if (cleanOption !== null && !['A', 'B', 'C', 'D'].includes(cleanOption)) {
    return res.status(400).json({ error: 'selectedOption must be A, B, C, D, or null' });
  }

  const nowIso = new Date().toISOString();
  const existingAns = await AttemptAnswer.findOne({ attempt_id: attemptId, question_id: question.id }).lean();
  if (existingAns) {
    await AttemptAnswer.updateOne(
      { attempt_id: attemptId, question_id: question.id },
      {
        $set: {
          selected_option: cleanOption,
          is_marked_for_review: isMarkedForReview ? 1 : 0,
          is_visited: isVisited ? 1 : 0,
          updated_at: nowIso,
        },
      }
    );
  } else {
    const ansId = await getNextId('attempt_answers');
    await AttemptAnswer.create({
      id: ansId,
      attempt_id: attemptId,
      question_id: question.id,
      selected_option: cleanOption,
      is_marked_for_review: isMarkedForReview ? 1 : 0,
      is_visited: isVisited ? 1 : 0,
      updated_at: nowIso,
    });
  }

  const remainingSeconds = Math.max(
    0,
    Math.floor((new Date(attempt.expires_at).getTime() - Date.now()) / 1000)
  );

  return res.json({ saved: true, remainingSeconds });
}));

// Submit attempt and compute final marks
router.post('/:attemptId/submit', authenticate, requireRole('student'), asyncHandler(async (req, res) => {
  const attemptId = Number(req.params.attemptId);
  const studentId = Number(req.user.id);

  const attempt = await Attempt.findOne({ id: attemptId, student_id: studentId }).lean();
  if (!attempt) {
    return res.status(404).json({ error: 'Attempt not found' });
  }

  const answers = Array.isArray(req.body?.answers) ? req.body.answers : [];
  if (attempt.status === 'in_progress' && answers.length > 0) {
    const nowIso = new Date().toISOString();
    for (const item of answers) {
      const cleanOption =
        item.selectedOption === null || item.selectedOption === undefined || item.selectedOption === ''
          ? null
          : String(item.selectedOption).toUpperCase();
      if (cleanOption !== null && !['A', 'B', 'C', 'D'].includes(cleanOption)) continue;

      const qId = Number(item.questionId);
      const existing = await AttemptAnswer.findOne({ attempt_id: attemptId, question_id: qId }).lean();
      if (existing) {
        await AttemptAnswer.updateOne(
          { attempt_id: attemptId, question_id: qId },
          {
            $set: {
              selected_option: cleanOption,
              is_marked_for_review: item.isMarkedForReview ? 1 : 0,
              is_visited: item.isVisited ? 1 : 0,
              updated_at: nowIso,
            },
          }
        );
      } else {
        const ansId = await getNextId('attempt_answers');
        await AttemptAnswer.create({
          id: ansId,
          attempt_id: attemptId,
          question_id: qId,
          selected_option: cleanOption,
          is_marked_for_review: item.isMarkedForReview ? 1 : 0,
          is_visited: item.isVisited ? 1 : 0,
          updated_at: nowIso,
        });
      }
    }
  }

  const mode = req.body?.autoSubmitted || isAttemptExpired(attempt) ? 'auto_submitted' : 'submitted';
  const graded = await finalizeAttempt(attemptId, mode);
  return res.json({ attempt: graded });
}));

// Get full detailed result and Q&A review for an attempt
router.get('/:attemptId/result', authenticate, asyncHandler(async (req, res) => {
  const attemptId = Number(req.params.attemptId);

  let attempt = await Attempt.findOne({ id: attemptId }).lean();
  if (!attempt) {
    return res.status(404).json({ error: 'Attempt not found' });
  }
  if (req.user.role !== 'admin' && attempt.student_id !== Number(req.user.id)) {
    return res.status(403).json({ error: 'Access denied' });
  }

  if (attempt.status === 'in_progress') {
    if (isAttemptExpired(attempt)) {
      attempt = await finalizeAttempt(attempt.id, 'auto_submitted');
    } else {
      return res.status(400).json({ error: 'Attempt is still in progress. Submit it first to view answers.' });
    }
  }

  const [rawTest, rawStudent, rawQuestions, rawAnswers] = await Promise.all([
    TestSeries.findOne({ id: attempt.test_id }).lean(),
    User.findOne({ id: attempt.student_id }).select('-_id id name email').lean(),
    Question.find({ test_id: attempt.test_id }).sort({ order_index: 1, id: 1 }).lean(),
    AttemptAnswer.find({ attempt_id: attemptId }).lean(),
  ]);

  const course = rawTest ? await Course.findOne({ id: rawTest.course_id }).lean() : null;
  const test = rawTest
    ? {
        ...stripMongo(rawTest),
        course_title: course?.title || '',
        course_category: course?.category || '',
      }
    : null;

  const ansMap = new Map(rawAnswers.map((a) => [a.question_id, a]));
  const reviewRows = rawQuestions.map((q) => {
    const aa = ansMap.get(q.id);
    return {
      id: q.id,
      order_index: q.order_index,
      subject: q.subject,
      question_text: q.question_text,
      option_a: q.option_a,
      option_b: q.option_b,
      option_c: q.option_c,
      option_d: q.option_d,
      correct_option: q.correct_option,
      explanation: q.explanation,
      selected_option: aa?.selected_option ?? null,
      is_marked_for_review: aa?.is_marked_for_review ?? 0,
      is_visited: aa?.is_visited ?? 0,
      is_correct: aa?.is_correct ?? null,
      marks_awarded: Number(aa?.marks_awarded || 0),
    };
  });

  // Subject-wise breakdown
  const subjectMap = new Map();
  const marksCorrectVal = Number(test?.marks_correct ?? 1);
  for (const row of reviewRows) {
    const subj = row.subject || 'General';
    if (!subjectMap.has(subj)) {
      subjectMap.set(subj, {
        subject: subj,
        total: 0,
        attempted: 0,
        correct: 0,
        wrong: 0,
        unattempted: 0,
        marks: 0,
        maxMarks: 0,
      });
    }
    const entry = subjectMap.get(subj);
    entry.total += 1;
    entry.maxMarks = Number((entry.maxMarks + marksCorrectVal).toFixed(2));
    if (!row.selected_option) {
      entry.unattempted += 1;
    } else {
      entry.attempted += 1;
      if (row.is_correct === 1) entry.correct += 1;
      else entry.wrong += 1;
    }
    entry.marks = Number((entry.marks + Number(row.marks_awarded || 0)).toFixed(2));
  }

  const subjectBreakdown = Array.from(subjectMap.values()).map((s) => ({
    ...s,
    accuracy: s.attempted > 0 ? Number(((s.correct / s.attempted) * 100).toFixed(1)) : 0,
  }));

  return res.json({
    attempt: stripMongo(attempt),
    test,
    student: rawStudent,
    subjectBreakdown,
    questions: reviewRows,
  });
}));

module.exports = router;
