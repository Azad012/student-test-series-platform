const mongoose = require('mongoose');

const baseOpts = { versionKey: false };

const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
}, baseOpts);

const userSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true, index: true },
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true, index: true },
  password_hash: { type: String, required: true },
  role: { type: String, enum: ['student', 'admin'], default: 'student' },
  phone: { type: String, default: '' },
  created_at: { type: String, required: true },
}, baseOpts);

const emailOtpSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  email: { type: String, required: true, lowercase: true },
  purpose: { type: String, enum: ['register', 'reset_password'], required: true },
  otp_code: { type: String, required: true },
  expires_at: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  created_at: { type: String, required: true },
}, baseOpts);
emailOtpSchema.index({ email: 1, purpose: 1 });

const courseSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true, index: true },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  category: { type: String, default: 'General' },
  is_self_enroll: { type: Number, default: 1 },
  is_published: { type: Number, default: 1 },
  created_by: { type: Number, default: null },
  created_at: { type: String, required: true },
}, baseOpts);

const courseEnrollmentSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  course_id: { type: Number, required: true, index: true },
  student_id: { type: Number, required: true, index: true },
  assigned_by: { type: Number, default: null },
  enrolled_at: { type: String, required: true },
}, baseOpts);
courseEnrollmentSchema.index({ course_id: 1, student_id: 1 }, { unique: true });

const testSeriesSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true, index: true },
  course_id: { type: Number, required: true, index: true },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  duration_minutes: { type: Number, default: 100 },
  marks_correct: { type: Number, default: 1 },
  negative_marks: { type: Number, default: 0 },
  is_published: { type: Number, default: 1 },
  allow_multiple_attempts: { type: Number, default: 1 },
  created_at: { type: String, required: true },
}, baseOpts);

const questionSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true, index: true },
  test_id: { type: Number, required: true, index: true },
  order_index: { type: Number, default: 1 },
  subject: { type: String, default: 'General' },
  question_text: { type: String, required: true },
  option_a: { type: String, required: true },
  option_b: { type: String, required: true },
  option_c: { type: String, required: true },
  option_d: { type: String, required: true },
  correct_option: { type: String, enum: ['A', 'B', 'C', 'D'], required: true },
  explanation: { type: String, default: '' },
}, baseOpts);
questionSchema.index({ test_id: 1, order_index: 1, id: 1 });

const attemptSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true, index: true },
  test_id: { type: Number, required: true, index: true },
  student_id: { type: Number, required: true, index: true },
  status: { type: String, enum: ['in_progress', 'submitted', 'auto_submitted'], default: 'in_progress' },
  started_at: { type: String, required: true },
  expires_at: { type: String, required: true },
  submitted_at: { type: String, default: null },
  total_questions: { type: Number, default: 0 },
  attempted_count: { type: Number, default: 0 },
  correct_count: { type: Number, default: 0 },
  wrong_count: { type: Number, default: 0 },
  unattempted_count: { type: Number, default: 0 },
  score: { type: Number, default: 0 },
  max_score: { type: Number, default: 0 },
  accuracy: { type: Number, default: 0 },
  time_taken_seconds: { type: Number, default: 0 },
}, baseOpts);
attemptSchema.index({ student_id: 1, test_id: 1 });

const attemptAnswerSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  attempt_id: { type: Number, required: true, index: true },
  question_id: { type: Number, required: true },
  selected_option: { type: String, enum: ['A', 'B', 'C', 'D', null], default: null },
  is_marked_for_review: { type: Number, default: 0 },
  is_visited: { type: Number, default: 0 },
  is_correct: { type: Number, default: null },
  marks_awarded: { type: Number, default: 0 },
  updated_at: { type: String, required: true },
}, baseOpts);
attemptAnswerSchema.index({ attempt_id: 1, question_id: 1 }, { unique: true });

const Counter = mongoose.models.Counter || mongoose.model('Counter', counterSchema);
const User = mongoose.models.User || mongoose.model('User', userSchema);
const EmailOtp = mongoose.models.EmailOtp || mongoose.model('EmailOtp', emailOtpSchema);
const Course = mongoose.models.Course || mongoose.model('Course', courseSchema);
const CourseEnrollment = mongoose.models.CourseEnrollment || mongoose.model('CourseEnrollment', courseEnrollmentSchema);
const TestSeries = mongoose.models.TestSeries || mongoose.model('TestSeries', testSeriesSchema);
const Question = mongoose.models.Question || mongoose.model('Question', questionSchema);
const Attempt = mongoose.models.Attempt || mongoose.model('Attempt', attemptSchema);
const AttemptAnswer = mongoose.models.AttemptAnswer || mongoose.model('AttemptAnswer', attemptAnswerSchema);

async function getNextId(name) {
  const doc = await Counter.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' }
  ).lean();
  return doc.seq;
}

async function getNextIds(name, count) {
  if (count <= 0) return [];
  const doc = await Counter.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: count } },
    { upsert: true, returnDocument: 'after' }
  ).lean();
  const start = doc.seq - count + 1;
  return Array.from({ length: count }, (_, i) => start + i);
}

function stripMongo(doc) {
  if (!doc) return doc;
  const obj = { ...doc };
  delete obj._id;
  delete obj.__v;
  return obj;
}

module.exports = {
  Counter,
  User,
  EmailOtp,
  Course,
  CourseEnrollment,
  TestSeries,
  Question,
  Attempt,
  AttemptAnswer,
  getNextId,
  getNextIds,
  stripMongo,
};
