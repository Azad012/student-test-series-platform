const express = require('express');
const {
  Course,
  CourseEnrollment,
  TestSeries,
  Question,
  Attempt,
  AttemptAnswer,
  getNextId,
  getNextIds,
  stripMongo,
} = require('../models');
const { authenticate, requireRole } = require('../utils/auth');
const { normalizeQuestionRecord, parseBulkQuestions } = require('../utils/csv');
const { finalizeAttempt, isAttemptExpired } = require('../utils/grading');
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();

// List tests in a course
router.get('/course/:courseId', authenticate, asyncHandler(async (req, res) => {
  const courseId = Number(req.params.courseId);
  const course = await Course.findOne({ id: courseId }).lean();
  if (!course) {
    return res.status(404).json({ error: 'Course not found' });
  }

  if (req.user.role === 'admin') {
    const rawTests = await TestSeries.find({ course_id: courseId }).sort({ id: -1 }).lean();
    const testIds = rawTests.map((t) => t.id);

    const [qCounts, attCounts] = await Promise.all([
      Question.aggregate([
        { $match: { test_id: { $in: testIds } } },
        { $group: { _id: '$test_id', count: { $sum: 1 } } },
      ]),
      Attempt.aggregate([
        { $match: { test_id: { $in: testIds }, status: { $ne: 'in_progress' } } },
        { $group: { _id: '$test_id', count: { $sum: 1 } } },
      ]),
    ]);

    const qCountMap = new Map(qCounts.map((r) => [r._id, r.count]));
    const attCountMap = new Map(attCounts.map((r) => [r._id, r.count]));

    const tests = rawTests.map((t) => ({
      ...stripMongo(t),
      question_count: qCountMap.get(t.id) || 0,
      attempt_count: attCountMap.get(t.id) || 0,
    }));

    return res.json({ course: stripMongo(course), tests });
  }

  const studentId = Number(req.user.id);
  const enrollment = await CourseEnrollment.findOne({
    course_id: courseId,
    student_id: studentId,
  }).lean();

  if (!course.is_published || (!course.is_self_enroll && !enrollment)) {
    return res.status(403).json({ error: 'You do not have access to this course' });
  }

  const rawTests = await TestSeries.find({ course_id: courseId, is_published: 1 })
    .sort({ id: 1 })
    .lean();
  const testIds = rawTests.map((t) => t.id);

  // Auto-finalize any expired in-progress attempts for this student
  const openAttempts = await Attempt.find({ student_id: studentId, status: 'in_progress' }).lean();
  for (const att of openAttempts) {
    if (isAttemptExpired(att)) {
      await finalizeAttempt(att.id, 'auto_submitted');
    }
  }

  const [qCounts, studentAttempts] = await Promise.all([
    Question.aggregate([
      { $match: { test_id: { $in: testIds } } },
      { $group: { _id: '$test_id', count: { $sum: 1 } } },
    ]),
    Attempt.find({ test_id: { $in: testIds }, student_id: studentId })
      .sort({ id: -1 })
      .lean(),
  ]);

  const qCountMap = new Map(qCounts.map((r) => [r._id, r.count]));

  const enrichedTests = rawTests.map((t) => {
    const forTest = studentAttempts.filter((a) => a.test_id === t.id);
    const latestRaw = forTest[0] || null;
    const latestAttempt = latestRaw
      ? {
          id: latestRaw.id,
          status: latestRaw.status,
          score: latestRaw.score,
          max_score: latestRaw.max_score,
          accuracy: latestRaw.accuracy,
          correct_count: latestRaw.correct_count,
          wrong_count: latestRaw.wrong_count,
          submitted_at: latestRaw.submitted_at,
          started_at: latestRaw.started_at,
          expires_at: latestRaw.expires_at,
        }
      : null;

    const completed = forTest
      .filter((a) => a.status !== 'in_progress')
      .sort((a, b) => (b.score !== a.score ? b.score - a.score : b.id - a.id));
    const bestRaw = completed[0] || null;
    const bestAttempt = bestRaw
      ? {
          id: bestRaw.id,
          score: bestRaw.score,
          max_score: bestRaw.max_score,
          accuracy: bestRaw.accuracy,
        }
      : null;

    return {
      ...stripMongo(t),
      question_count: qCountMap.get(t.id) || 0,
      latest_attempt: latestAttempt,
      best_attempt: bestAttempt,
    };
  });

  return res.json({
    course: { ...stripMongo(course), is_enrolled: enrollment ? 1 : 0 },
    tests: enrichedTests,
  });
}));

// Create test under a course (admin)
router.post('/course/:courseId', authenticate, requireRole('admin'), asyncHandler(async (req, res) => {
  const courseId = Number(req.params.courseId);
  const course = await Course.findOne({ id: courseId }).select('id').lean();
  if (!course) {
    return res.status(404).json({ error: 'Course not found' });
  }

  const {
    title,
    description = '',
    duration_minutes = 100,
    marks_correct = 1,
    negative_marks = 0,
    is_published = true,
    allow_multiple_attempts = true,
  } = req.body || {};

  const cleanTitle = String(title || '').trim();
  const duration = Number(duration_minutes);
  const marksCorrect = Number(marks_correct);
  const negMarks = Number(negative_marks);

  if (!cleanTitle) {
    return res.status(400).json({ error: 'Test title is required' });
  }
  if (!Number.isFinite(duration) || duration <= 0) {
    return res.status(400).json({ error: 'duration_minutes must be a positive number' });
  }
  if (!Number.isFinite(marksCorrect) || marksCorrect <= 0) {
    return res.status(400).json({ error: 'marks_correct must be a positive number' });
  }
  if (!Number.isFinite(negMarks) || negMarks < 0) {
    return res.status(400).json({ error: 'negative_marks cannot be negative' });
  }

  const nowIso = new Date().toISOString();
  const testId = await getNextId('test_series');
  const created = await TestSeries.create({
    id: testId,
    course_id: courseId,
    title: cleanTitle,
    description: String(description || '').trim(),
    duration_minutes: Math.round(duration),
    marks_correct: marksCorrect,
    negative_marks: negMarks,
    is_published: is_published ? 1 : 0,
    allow_multiple_attempts: allow_multiple_attempts ? 1 : 0,
    created_at: nowIso,
  });

  return res.status(201).json({ test: stripMongo(created.toObject()) });
}));

router.put('/:testId', authenticate, requireRole('admin'), asyncHandler(async (req, res) => {
  const testId = Number(req.params.testId);
  const existing = await TestSeries.findOne({ id: testId }).lean();
  if (!existing) {
    return res.status(404).json({ error: 'Test not found' });
  }

  const {
    title = existing.title,
    description = existing.description,
    duration_minutes = existing.duration_minutes,
    marks_correct = existing.marks_correct,
    negative_marks = existing.negative_marks,
    is_published = existing.is_published,
    allow_multiple_attempts = existing.allow_multiple_attempts,
  } = req.body || {};

  const cleanTitle = String(title || '').trim();
  const duration = Number(duration_minutes);
  const marksCorrect = Number(marks_correct);
  const negMarks = Number(negative_marks);

  if (!cleanTitle || duration <= 0 || marksCorrect <= 0 || negMarks < 0) {
    return res.status(400).json({ error: 'Invalid test settings' });
  }

  const updated = await TestSeries.findOneAndUpdate(
    { id: testId },
    {
      $set: {
        title: cleanTitle,
        description: String(description || '').trim(),
        duration_minutes: Math.round(duration),
        marks_correct: marksCorrect,
        negative_marks: negMarks,
        is_published: is_published ? 1 : 0,
        allow_multiple_attempts: allow_multiple_attempts ? 1 : 0,
      },
    },
    { returnDocument: 'after' }
  ).lean();

  return res.json({ test: stripMongo(updated) });
}));

router.delete('/:testId', authenticate, requireRole('admin'), asyncHandler(async (req, res) => {
  const testId = Number(req.params.testId);
  const delRes = await TestSeries.deleteOne({ id: testId });
  if (delRes.deletedCount === 0) {
    return res.status(404).json({ error: 'Test not found' });
  }

  const attempts = await Attempt.find({ test_id: testId }).select('id').lean();
  const attemptIds = attempts.map((a) => a.id);
  if (attemptIds.length > 0) {
    await AttemptAnswer.deleteMany({ attempt_id: { $in: attemptIds } });
  }
  await Attempt.deleteMany({ test_id: testId });
  await Question.deleteMany({ test_id: testId });

  return res.json({ deleted: true });
}));

// Admin: list questions for a test
router.get('/:testId/questions', authenticate, requireRole('admin'), asyncHandler(async (req, res) => {
  const testId = Number(req.params.testId);
  const test = await TestSeries.findOne({ id: testId }).lean();
  if (!test) {
    return res.status(404).json({ error: 'Test not found' });
  }
  const rawQuestions = await Question.find({ test_id: testId })
    .sort({ order_index: 1, id: 1 })
    .lean();
  return res.json({
    test: stripMongo(test),
    questions: rawQuestions.map(stripMongo),
  });
}));

// Admin: add single question
router.post('/:testId/questions', authenticate, requireRole('admin'), asyncHandler(async (req, res) => {
  const testId = Number(req.params.testId);
  const test = await TestSeries.findOne({ id: testId }).select('id').lean();
  if (!test) {
    return res.status(404).json({ error: 'Test not found' });
  }

  const normalized = normalizeQuestionRecord(req.body || {}, 0);
  if (normalized.error) {
    return res.status(400).json({ error: normalized.error });
  }

  const maxRow = await Question.findOne({ test_id: testId }).sort({ order_index: -1 }).select('order_index').lean();
  const nextIndex = (maxRow?.order_index || 0) + 1;

  const r = normalized.record;
  const qId = await getNextId('questions');
  const created = await Question.create({
    id: qId,
    test_id: testId,
    order_index: nextIndex,
    subject: r.subject,
    question_text: r.question_text,
    option_a: r.option_a,
    option_b: r.option_b,
    option_c: r.option_c,
    option_d: r.option_d,
    correct_option: r.correct_option,
    explanation: r.explanation,
  });

  return res.status(201).json({ question: stripMongo(created.toObject()) });
}));

// Admin: bulk import questions (CSV or JSON)
router.post('/:testId/questions/import', authenticate, requireRole('admin'), asyncHandler(async (req, res) => {
  const testId = Number(req.params.testId);
  const test = await TestSeries.findOne({ id: testId }).select('id').lean();
  if (!test) {
    return res.status(404).json({ error: 'Test not found' });
  }

  const { format = 'json', data } = req.body || {};
  const { valid, errors } = parseBulkQuestions(String(format).toLowerCase(), data);

  if (valid.length === 0) {
    return res.status(400).json({ error: 'No valid questions found to import', errors });
  }

  const maxRow = await Question.findOne({ test_id: testId }).sort({ order_index: -1 }).select('order_index').lean();
  let nextIndex = (maxRow?.order_index || 0) + 1;

  const ids = await getNextIds('questions', valid.length);
  const docs = valid.map((r, i) => ({
    id: ids[i],
    test_id: testId,
    order_index: nextIndex + i,
    subject: r.subject,
    question_text: r.question_text,
    option_a: r.option_a,
    option_b: r.option_b,
    option_c: r.option_c,
    option_d: r.option_d,
    correct_option: r.correct_option,
    explanation: r.explanation,
  }));

  await Question.insertMany(docs);

  return res.status(201).json({
    importedCount: valid.length,
    errorCount: errors.length,
    errors,
  });
}));

// Admin: update or delete a specific question
router.put('/questions/:questionId', authenticate, requireRole('admin'), asyncHandler(async (req, res) => {
  const questionId = Number(req.params.questionId);
  const existing = await Question.findOne({ id: questionId }).lean();
  if (!existing) {
    return res.status(404).json({ error: 'Question not found' });
  }

  const merged = {
    subject: req.body?.subject ?? existing.subject,
    question_text: req.body?.question_text ?? existing.question_text,
    option_a: req.body?.option_a ?? existing.option_a,
    option_b: req.body?.option_b ?? existing.option_b,
    option_c: req.body?.option_c ?? existing.option_c,
    option_d: req.body?.option_d ?? existing.option_d,
    correct_option: req.body?.correct_option ?? existing.correct_option,
    explanation: req.body?.explanation ?? existing.explanation,
  };

  const normalized = normalizeQuestionRecord(merged, 0);
  if (normalized.error) {
    return res.status(400).json({ error: normalized.error });
  }

  const r = normalized.record;
  const updated = await Question.findOneAndUpdate(
    { id: questionId },
    {
      $set: {
        subject: r.subject,
        question_text: r.question_text,
        option_a: r.option_a,
        option_b: r.option_b,
        option_c: r.option_c,
        option_d: r.option_d,
        correct_option: r.correct_option,
        explanation: r.explanation,
      },
    },
    { returnDocument: 'after' }
  ).lean();

  return res.json({ question: stripMongo(updated) });
}));

router.delete('/questions/:questionId', authenticate, requireRole('admin'), asyncHandler(async (req, res) => {
  const questionId = Number(req.params.questionId);
  const delRes = await Question.deleteOne({ id: questionId });
  if (delRes.deletedCount === 0) {
    return res.status(404).json({ error: 'Question not found' });
  }
  await AttemptAnswer.deleteMany({ question_id: questionId });
  return res.json({ deleted: true });
}));

module.exports = router;
