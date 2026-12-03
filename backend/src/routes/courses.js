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
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();

router.get('/', authenticate, asyncHandler(async (req, res) => {
  if (req.user.role === 'admin') {
    const rawCourses = await Course.find().sort({ id: -1 }).lean();
    const courseIds = rawCourses.map((c) => c.id);

    const [testCounts, enrollCounts] = await Promise.all([
      TestSeries.aggregate([
        { $match: { course_id: { $in: courseIds } } },
        { $group: { _id: '$course_id', count: { $sum: 1 } } },
      ]),
      CourseEnrollment.aggregate([
        { $match: { course_id: { $in: courseIds } } },
        { $group: { _id: '$course_id', count: { $sum: 1 } } },
      ]),
    ]);

    const testCountMap = new Map(testCounts.map((r) => [r._id, r.count]));
    const enrollCountMap = new Map(enrollCounts.map((r) => [r._id, r.count]));

    const courses = rawCourses.map((c) => ({
      ...stripMongo(c),
      test_count: testCountMap.get(c.id) || 0,
      enrolled_count: enrollCountMap.get(c.id) || 0,
    }));
    return res.json({ courses });
  }

  const studentId = Number(req.user.id);
  const myEnrollments = await CourseEnrollment.find({ student_id: studentId }).lean();
  const enrolledMap = new Map(myEnrollments.map((e) => [e.course_id, e]));
  const enrolledCourseIds = Array.from(enrolledMap.keys());

  const rawCourses = await Course.find({
    is_published: 1,
    $or: [{ is_self_enroll: 1 }, { id: { $in: enrolledCourseIds } }],
  }).lean();

  const courseIds = rawCourses.map((c) => c.id);
  const pubTestCounts = await TestSeries.aggregate([
    { $match: { course_id: { $in: courseIds }, is_published: 1 } },
    { $group: { _id: '$course_id', count: { $sum: 1 } } },
  ]);
  const testCountMap = new Map(pubTestCounts.map((r) => [r._id, r.count]));

  const courses = rawCourses
    .map((c) => {
      const enr = enrolledMap.get(c.id);
      return {
        ...stripMongo(c),
        test_count: testCountMap.get(c.id) || 0,
        is_enrolled: enr ? 1 : 0,
        enrolled_at: enr ? enr.enrolled_at : null,
      };
    })
    .sort((a, b) => {
      if (b.is_enrolled !== a.is_enrolled) return b.is_enrolled - a.is_enrolled;
      return b.id - a.id;
    });

  return res.json({ courses });
}));

router.post('/', authenticate, requireRole('admin'), asyncHandler(async (req, res) => {
  const {
    title,
    description = '',
    category = 'General',
    is_self_enroll = true,
    is_published = true,
  } = req.body || {};

  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) {
    return res.status(400).json({ error: 'Course title is required' });
  }

  const nowIso = new Date().toISOString();
  const courseId = await getNextId('courses');
  const created = await Course.create({
    id: courseId,
    title: cleanTitle,
    description: String(description || '').trim(),
    category: String(category || 'General').trim() || 'General',
    is_self_enroll: is_self_enroll ? 1 : 0,
    is_published: is_published ? 1 : 0,
    created_by: Number(req.user.id),
    created_at: nowIso,
  });

  return res.status(201).json({ course: stripMongo(created.toObject()) });
}));

router.put('/:id', authenticate, requireRole('admin'), asyncHandler(async (req, res) => {
  const courseId = Number(req.params.id);
  const existing = await Course.findOne({ id: courseId }).lean();
  if (!existing) {
    return res.status(404).json({ error: 'Course not found' });
  }

  const {
    title = existing.title,
    description = existing.description,
    category = existing.category,
    is_self_enroll = existing.is_self_enroll,
    is_published = existing.is_published,
  } = req.body || {};

  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) {
    return res.status(400).json({ error: 'Course title is required' });
  }

  const updated = await Course.findOneAndUpdate(
    { id: courseId },
    {
      $set: {
        title: cleanTitle,
        description: String(description || '').trim(),
        category: String(category || 'General').trim() || 'General',
        is_self_enroll: is_self_enroll ? 1 : 0,
        is_published: is_published ? 1 : 0,
      },
    },
    { returnDocument: 'after' }
  ).lean();

  return res.json({ course: stripMongo(updated) });
}));

router.delete('/:id', authenticate, requireRole('admin'), asyncHandler(async (req, res) => {
  const courseId = Number(req.params.id);
  const delRes = await Course.deleteOne({ id: courseId });
  if (delRes.deletedCount === 0) {
    return res.status(404).json({ error: 'Course not found' });
  }

  // Cascade delete enrollments, tests, questions, attempts, and attempt answers
  await CourseEnrollment.deleteMany({ course_id: courseId });
  const tests = await TestSeries.find({ course_id: courseId }).select('id').lean();
  const testIds = tests.map((t) => t.id);
  if (testIds.length > 0) {
    const attempts = await Attempt.find({ test_id: { $in: testIds } }).select('id').lean();
    const attemptIds = attempts.map((a) => a.id);
    if (attemptIds.length > 0) {
      await AttemptAnswer.deleteMany({ attempt_id: { $in: attemptIds } });
    }
    await Attempt.deleteMany({ test_id: { $in: testIds } });
    await Question.deleteMany({ test_id: { $in: testIds } });
    await TestSeries.deleteMany({ course_id: courseId });
  }

  return res.json({ deleted: true });
}));

// Student self-enrollment
router.post('/:id/enroll', authenticate, requireRole('student'), asyncHandler(async (req, res) => {
  const courseId = Number(req.params.id);
  const studentId = Number(req.user.id);

  const course = await Course.findOne({ id: courseId, is_published: 1 }).lean();
  if (!course) {
    return res.status(404).json({ error: 'Course not found' });
  }

  const existing = await CourseEnrollment.findOne({ course_id: courseId, student_id: studentId }).lean();
  if (existing) {
    return res.json({ enrolled: true, enrollment: stripMongo(existing) });
  }

  if (!course.is_self_enroll) {
    return res.status(403).json({ error: 'This course requires admin enrollment' });
  }

  const nowIso = new Date().toISOString();
  const enrId = await getNextId('course_enrollments');
  const created = await CourseEnrollment.create({
    id: enrId,
    course_id: courseId,
    student_id: studentId,
    assigned_by: null,
    enrolled_at: nowIso,
  });

  return res.status(201).json({ enrolled: true, enrollment: stripMongo(created.toObject()) });
}));

// Admin enrollment management
router.get('/:id/enrollments', authenticate, requireRole('admin'), asyncHandler(async (req, res) => {
  const courseId = Number(req.params.id);
  const course = await Course.findOne({ id: courseId }).lean();
  if (!course) {
    return res.status(404).json({ error: 'Course not found' });
  }

  const rawEnrollments = await CourseEnrollment.find({ course_id: courseId })
    .sort({ enrolled_at: -1 })
    .lean();
  const studentIds = rawEnrollments.map((e) => e.student_id);
  const users = await User.find({ id: { $in: studentIds } }).lean();
  const userMap = new Map(users.map((u) => [u.id, u]));

  const enrollments = rawEnrollments
    .filter((e) => userMap.has(e.student_id))
    .map((e) => {
      const u = userMap.get(e.student_id);
      return {
        student_id: u.id,
        name: u.name,
        email: u.email,
        phone: u.phone,
        enrolled_at: e.enrolled_at,
        assigned_by: e.assigned_by,
      };
    });

  return res.json({ course: stripMongo(course), enrollments });
}));

router.post('/:id/enrollments', authenticate, requireRole('admin'), asyncHandler(async (req, res) => {
  const courseId = Number(req.params.id);
  const { studentId, email } = req.body || {};

  const course = await Course.findOne({ id: courseId }).lean();
  if (!course) {
    return res.status(404).json({ error: 'Course not found' });
  }

  let student = null;
  if (studentId) {
    student = await User.findOne({ id: Number(studentId), role: 'student' }).select('id name email').lean();
  } else if (email) {
    student = await User.findOne({
      email: String(email).trim().toLowerCase(),
      role: 'student',
    })
      .select('id name email')
      .lean();
  }

  if (!student) {
    return res.status(404).json({ error: 'Student not found' });
  }

  const existing = await CourseEnrollment.findOne({ course_id: courseId, student_id: student.id }).lean();
  if (existing) {
    return res.json({ enrollment: stripMongo(existing), student: stripMongo(student) });
  }

  const nowIso = new Date().toISOString();
  const enrId = await getNextId('course_enrollments');
  const created = await CourseEnrollment.create({
    id: enrId,
    course_id: courseId,
    student_id: student.id,
    assigned_by: Number(req.user.id),
    enrolled_at: nowIso,
  });

  return res.status(201).json({
    enrollment: stripMongo(created.toObject()),
    student: stripMongo(student),
  });
}));

router.delete('/:id/enrollments/:studentId', authenticate, requireRole('admin'), asyncHandler(async (req, res) => {
  const courseId = Number(req.params.id);
  const studentId = Number(req.params.studentId);
  const delRes = await CourseEnrollment.deleteOne({ course_id: courseId, student_id: studentId });
  if (delRes.deletedCount === 0) {
    return res.status(404).json({ error: 'Enrollment not found' });
  }
  return res.json({ deleted: true });
}));

module.exports = router;
