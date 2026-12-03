const express = require('express');
const {
  Course,
  CourseEnrollment,
  TestSeries,
  Question,
  Attempt,
  AttemptAnswer,
  stripMongo,
} = require('../models');
const { authenticate, requireRole } = require('../utils/auth');
const { finalizeAttempt, isAttemptExpired } = require('../utils/grading');
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();

router.get('/dashboard', authenticate, requireRole('student'), asyncHandler(async (req, res) => {
  const studentId = Number(req.user.id);

  // Auto-finalize any expired in-progress attempts before reporting analytics
  const openAttempts = await Attempt.find({ student_id: studentId, status: 'in_progress' }).lean();
  for (const att of openAttempts) {
    if (isAttemptExpired(att)) {
      await finalizeAttempt(att.id, 'auto_submitted');
    }
  }

  const rawAttempts = await Attempt.find({
    student_id: studentId,
    status: { $ne: 'in_progress' },
  })
    .sort({ submitted_at: -1, id: -1 })
    .lean();

  const testIds = [...new Set(rawAttempts.map((a) => a.test_id))];
  const tests = await TestSeries.find({ id: { $in: testIds } }).lean();
  const testMap = new Map(tests.map((t) => [t.id, t]));

  const courseIds = [...new Set(tests.map((t) => t.course_id))];
  const courses = await Course.find({ id: { $in: courseIds } }).lean();
  const courseMap = new Map(courses.map((c) => [c.id, c]));

  const attempts = rawAttempts
    .map((a) => {
      const t = testMap.get(a.test_id);
      const c = t ? courseMap.get(t.course_id) : null;
      if (!t || !c) return null;
      return {
        ...stripMongo(a),
        test_title: t.title,
        duration_minutes: t.duration_minutes,
        marks_correct: t.marks_correct,
        negative_marks: t.negative_marks,
        course_id: c.id,
        course_title: c.title,
        course_category: c.category,
      };
    })
    .filter(Boolean);

  const totalTestsTaken = attempts.length;
  let totalCorrect = 0;
  let totalWrong = 0;
  let totalAttempted = 0;
  let totalUnattempted = 0;
  let sumScorePct = 0;
  let bestScorePercent = 0;

  for (const a of attempts) {
    totalCorrect += a.correct_count;
    totalWrong += a.wrong_count;
    totalAttempted += a.attempted_count;
    totalUnattempted += a.unattempted_count;
    const pct = a.max_score > 0 ? Math.max(0, (a.score / a.max_score) * 100) : 0;
    sumScorePct += pct;
    if (pct > bestScorePercent) bestScorePercent = pct;
  }

  const averageScorePercent = totalTestsTaken > 0 ? Number((sumScorePct / totalTestsTaken).toFixed(1)) : 0;
  const averageAccuracy = totalAttempted > 0 ? Number(((totalCorrect / totalAttempted) * 100).toFixed(1)) : 0;

  // Subject breakdown across all submitted attempts
  const attemptIds = attempts.map((a) => a.id);
  const [allQuestions, allAnswers, enrolledCount] = await Promise.all([
    Question.find({ test_id: { $in: testIds } }).lean(),
    AttemptAnswer.find({ attempt_id: { $in: attemptIds } }).lean(),
    CourseEnrollment.countDocuments({ student_id: studentId }),
  ]);

  const questionsByTest = new Map();
  for (const q of allQuestions) {
    if (!questionsByTest.has(q.test_id)) questionsByTest.set(q.test_id, []);
    questionsByTest.get(q.test_id).push(q);
  }

  const ansByAttAndQ = new Map(allAnswers.map((aa) => [`${aa.attempt_id}:${aa.question_id}`, aa]));
  const subjectAgg = new Map();

  for (const a of attempts) {
    const qs = questionsByTest.get(a.test_id) || [];
    for (const q of qs) {
      const subj = q.subject || 'General';
      if (!subjectAgg.has(subj)) {
        subjectAgg.set(subj, {
          subject: subj,
          totalQuestions: 0,
          attempted: 0,
          correct: 0,
          wrong: 0,
          marksEarned: 0,
        });
      }
      const entry = subjectAgg.get(subj);
      entry.totalQuestions += 1;
      const aa = ansByAttAndQ.get(`${a.id}:${q.id}`);
      if (aa && aa.selected_option) {
        entry.attempted += 1;
        if (aa.is_correct === 1) entry.correct += 1;
        else if (aa.is_correct === 0) entry.wrong += 1;
      }
      entry.marksEarned += Number(aa?.marks_awarded || 0);
    }
  }

  const subjectBreakdown = Array.from(subjectAgg.values())
    .map((r) => ({
      ...r,
      accuracy: r.attempted > 0 ? Number(((r.correct / r.attempted) * 100).toFixed(1)) : 0,
      marksEarned: Number(r.marksEarned.toFixed(2)),
    }))
    .sort((a, b) => (b.attempted !== a.attempted ? b.attempted - a.attempted : a.subject.localeCompare(b.subject)));

  // Course breakdown
  const courseMapBreak = new Map();
  for (const a of attempts) {
    if (!courseMapBreak.has(a.course_id)) {
      courseMapBreak.set(a.course_id, {
        courseId: a.course_id,
        courseTitle: a.course_title,
        testsTaken: 0,
        sumPct: 0,
        bestPct: 0,
      });
    }
    const c = courseMapBreak.get(a.course_id);
    const pct = a.max_score > 0 ? Math.max(0, (a.score / a.max_score) * 100) : 0;
    c.testsTaken += 1;
    c.sumPct += pct;
    if (pct > c.bestPct) c.bestPct = pct;
  }

  const courseBreakdown = Array.from(courseMapBreak.values()).map((c) => ({
    courseId: c.courseId,
    courseTitle: c.courseTitle,
    testsTaken: c.testsTaken,
    averageScorePercent: Number((c.sumPct / c.testsTaken).toFixed(1)),
    bestScorePercent: Number(c.bestPct.toFixed(1)),
  }));

  const scoreTrend = attempts
    .slice(0, 10)
    .reverse()
    .map((a) => ({
      attemptId: a.id,
      label: a.test_title.length > 14 ? `${a.test_title.slice(0, 14)}…` : a.test_title,
      scorePercent: a.max_score > 0 ? Number(((a.score / a.max_score) * 100).toFixed(1)) : 0,
      accuracy: a.accuracy,
      submittedAt: a.submitted_at,
    }));

  return res.json({
    summary: {
      enrolledCourses: enrolledCount || 0,
      totalTestsTaken,
      averageScorePercent,
      averageAccuracy,
      bestScorePercent: Number(bestScorePercent.toFixed(1)),
      totalAttempted,
      totalCorrect,
      totalWrong,
      totalUnattempted,
    },
    subjectBreakdown,
    courseBreakdown,
    scoreTrend,
    recentAttempts: attempts,
  });
}));

module.exports = router;
