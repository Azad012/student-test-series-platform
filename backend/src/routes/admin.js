const express = require('express');
const {
  User,
  Course,
  CourseEnrollment,
  TestSeries,
  Question,
  Attempt,
  stripMongo,
} = require('../models');
const { authenticate, requireRole } = require('../utils/auth');
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();

router.use(authenticate, requireRole('admin'));

router.get('/overview', asyncHandler(async (req, res) => {
  const [students, courses, tests, questions, submittedAttempts, rawRecent] = await Promise.all([
    User.countDocuments({ role: 'student' }),
    Course.countDocuments(),
    TestSeries.countDocuments(),
    Question.countDocuments(),
    Attempt.countDocuments({ status: { $ne: 'in_progress' } }),
    Attempt.find({ status: { $ne: 'in_progress' } })
      .sort({ submitted_at: -1, id: -1 })
      .limit(15)
      .lean(),
  ]);

  const studentIds = [...new Set(rawRecent.map((a) => a.student_id))];
  const testIds = [...new Set(rawRecent.map((a) => a.test_id))];

  const [usersList, testsList] = await Promise.all([
    User.find({ id: { $in: studentIds } }).lean(),
    TestSeries.find({ id: { $in: testIds } }).lean(),
  ]);

  const userMap = new Map(usersList.map((u) => [u.id, u]));
  const testMap = new Map(testsList.map((t) => [t.id, t]));
  const courseIds = [...new Set(testsList.map((t) => t.course_id))];
  const coursesList = await Course.find({ id: { $in: courseIds } }).lean();
  const courseMap = new Map(coursesList.map((c) => [c.id, c]));

  const recentAttempts = rawRecent
    .map((a) => {
      const u = userMap.get(a.student_id);
      const t = testMap.get(a.test_id);
      const c = t ? courseMap.get(t.course_id) : null;
      if (!u || !t || !c) return null;
      return {
        id: a.id,
        score: a.score,
        max_score: a.max_score,
        accuracy: a.accuracy,
        correct_count: a.correct_count,
        wrong_count: a.wrong_count,
        submitted_at: a.submitted_at,
        status: a.status,
        student_name: u.name,
        student_email: u.email,
        test_title: t.title,
        course_title: c.title,
      };
    })
    .filter(Boolean);

  return res.json({
    counts: {
      students,
      courses,
      tests,
      questions,
      submittedAttempts,
    },
    recentAttempts,
  });
}));

router.get('/students', asyncHandler(async (req, res) => {
  const rawStudents = await User.find({ role: 'student' }).sort({ id: -1 }).lean();
  const studentIds = rawStudents.map((s) => s.id);

  const [enrCounts, attCounts] = await Promise.all([
    CourseEnrollment.aggregate([
      { $match: { student_id: { $in: studentIds } } },
      { $group: { _id: '$student_id', count: { $sum: 1 } } },
    ]),
    Attempt.aggregate([
      { $match: { student_id: { $in: studentIds }, status: { $ne: 'in_progress' } } },
      { $group: { _id: '$student_id', count: { $sum: 1 } } },
    ]),
  ]);

  const enrMap = new Map(enrCounts.map((r) => [r._id, r.count]));
  const attMap = new Map(attCounts.map((r) => [r._id, r.count]));

  const students = rawStudents.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    created_at: u.created_at,
    enrolled_courses: enrMap.get(u.id) || 0,
    tests_taken: attMap.get(u.id) || 0,
  }));

  return res.json({ students });
}));

router.get('/tests/:testId/attempts', asyncHandler(async (req, res) => {
  const testId = Number(req.params.testId);
  const test = await TestSeries.findOne({ id: testId }).lean();
  if (!test) {
    return res.status(404).json({ error: 'Test not found' });
  }

  const rawAttempts = await Attempt.find({
    test_id: testId,
    status: { $ne: 'in_progress' },
  })
    .sort({ score: -1, time_taken_seconds: 1 })
    .lean();

  const studentIds = [...new Set(rawAttempts.map((a) => a.student_id))];
  const usersList = await User.find({ id: { $in: studentIds } }).lean();
  const userMap = new Map(usersList.map((u) => [u.id, u]));

  const attempts = rawAttempts
    .map((a) => {
      const u = userMap.get(a.student_id);
      if (!u) return null;
      return {
        ...stripMongo(a),
        student_name: u.name,
        student_email: u.email,
      };
    })
    .filter(Boolean);

  return res.json({ test: stripMongo(test), attempts });
}));

module.exports = router;
