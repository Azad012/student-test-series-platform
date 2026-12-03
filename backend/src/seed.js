const { connectDb, disconnectDb } = require('./db');
const {
  User,
  Course,
  CourseEnrollment,
  TestSeries,
  Question,
  Attempt,
  AttemptAnswer,
  getNextId,
  getNextIds,
} = require('./models');
const { hashPassword } = require('./utils/auth');
const { finalizeAttempt } = require('./utils/grading');

function generate100MockQuestions() {
  const items = [];

  for (let i = 1; i <= 100; i += 1) {
    let subject;
    if (i <= 25) subject = 'Quantitative Aptitude';
    else if (i <= 50) subject = 'Logical Reasoning';
    else if (i <= 75) subject = 'Verbal Ability';
    else subject = 'General Science';

    if (subject === 'Quantitative Aptitude') {
      const a = (i % 15) + 4;
      const b = ((i * 3) % 12) + 2;
      const sum = a * b + (i % 7);
      const ans = ['A', 'B', 'C', 'D'][i % 4];
      const distractors = [sum - 3, sum + 4, sum + 9];
      const opts = { A: '', B: '', C: '', D: '' };
      let dIdx = 0;
      for (const key of ['A', 'B', 'C', 'D']) {
        if (key === ans) opts[key] = String(sum);
        else {
          opts[key] = String(distractors[dIdx]);
          dIdx += 1;
        }
      }
      items.push({
        subject,
        question_text: `Q${i}. Evaluate the expression: (${a} × ${b}) + ${i % 7}.`,
        option_a: opts.A,
        option_b: opts.B,
        option_c: opts.C,
        option_d: opts.D,
        correct_option: ans,
        explanation: `${a} × ${b} = ${a * b}, and adding ${i % 7} gives ${sum}.`,
      });
    } else if (subject === 'Logical Reasoning') {
      const start = (i % 9) + 2;
      const step = (i % 5) + 3;
      const nextTerm = start + step * 4;
      const ans = ['A', 'B', 'C', 'D'][i % 4];
      const distractors = [nextTerm - 2, nextTerm + 2, nextTerm + step];
      const opts = { A: '', B: '', C: '', D: '' };
      let dIdx = 0;
      for (const key of ['A', 'B', 'C', 'D']) {
        if (key === ans) opts[key] = String(nextTerm);
        else {
          opts[key] = String(distractors[dIdx]);
          dIdx += 1;
        }
      }
      items.push({
        subject,
        question_text: `Q${i}. Find the next number in the sequence: ${start}, ${start + step}, ${start + step * 2}, ${start + step * 3}, ?`,
        option_a: opts.A,
        option_b: opts.B,
        option_c: opts.C,
        option_d: opts.D,
        correct_option: ans,
        explanation: `Each term increases by ${step}. So ${start + step * 3} + ${step} = ${nextTerm}.`,
      });
    } else if (subject === 'Verbal Ability') {
      const bank = [
        {
          q: 'Choose the word closest in meaning to "Concise".',
          opts: ['Verbose', 'Brief', 'Confusing', 'Delayed'],
          ans: 'B',
          exp: '"Concise" means giving a lot of information clearly and in a few words (brief).',
        },
        {
          q: 'Choose the antonym of "Abundant".',
          opts: ['Plentiful', 'Scarce', 'Ample', 'Generous'],
          ans: 'B',
          exp: '"Scarce" means insufficient for the demand, the opposite of abundant.',
        },
        {
          q: 'Identify the correctly spelled word.',
          opts: ['Accomodate', 'Acommodate', 'Accommodate', 'Acomodate'],
          ans: 'C',
          exp: '"Accommodate" is spelled with double c and double m.',
        },
        {
          q: 'Complete the sentence: Neither the teacher nor the students ___ present.',
          opts: ['was', 'were', 'is', 'has been'],
          ans: 'B',
          exp: 'With "neither...nor", the verb agrees with the nearer plural noun "students" (were).',
        },
      ];
      const pick = bank[i % bank.length];
      items.push({
        subject,
        question_text: `Q${i}. ${pick.q}`,
        option_a: pick.opts[0],
        option_b: pick.opts[1],
        option_c: pick.opts[2],
        option_d: pick.opts[3],
        correct_option: pick.ans,
        explanation: pick.exp,
      });
    } else {
      const science = [
        {
          q: 'What is the SI unit of electric current?',
          opts: ['Volt', 'Ohm', 'Ampere', 'Watt'],
          ans: 'C',
          exp: 'Electric current is measured in Amperes (A).',
        },
        {
          q: 'Which organelle is known as the powerhouse of the cell?',
          opts: ['Ribosome', 'Mitochondria', 'Golgi apparatus', 'Lysosome'],
          ans: 'B',
          exp: 'Mitochondria generate most of the cell supply of ATP.',
        },
        {
          q: 'What is the chemical symbol for Sodium?',
          opts: ['So', 'Sd', 'Na', 'Sn'],
          ans: 'C',
          exp: 'Sodium comes from the Latin name Natrium, symbol Na.',
        },
        {
          q: 'Which planet in our solar system has the most moons confirmed?',
          opts: ['Mars', 'Venus', 'Saturn', 'Mercury'],
          ans: 'C',
          exp: 'Saturn leads with over 140 confirmed moons.',
        },
      ];
      const pick = science[i % science.length];
      items.push({
        subject,
        question_text: `Q${i}. ${pick.q}`,
        option_a: pick.opts[0],
        option_b: pick.opts[1],
        option_c: pick.opts[2],
        option_d: pick.opts[3],
        correct_option: pick.ans,
        explanation: pick.exp,
      });
    }
  }
  return items;
}

async function insertQuestionsBulk(testId, list) {
  const ids = await getNextIds('questions', list.length);
  const docs = list.map((q, idx) => ({
    id: ids[idx],
    test_id: testId,
    order_index: idx + 1,
    subject: q.subject,
    question_text: q.question_text,
    option_a: q.option_a,
    option_b: q.option_b,
    option_c: q.option_c,
    option_d: q.option_d,
    correct_option: q.correct_option,
    explanation: q.explanation || '',
  }));
  await Question.insertMany(docs);
  return docs;
}

async function ensureSeedData() {
  const userCount = await User.countDocuments();
  if (userCount > 0) return false;

  const nowIso = new Date().toISOString();
  const [adminId, studentId] = await getNextIds('users', 2);

  await User.insertMany([
    {
      id: adminId,
      name: 'Dr. Meera Admin',
      email: 'admin@testseries.app',
      password_hash: hashPassword('Admin@123'),
      role: 'admin',
      phone: '9990001111',
      created_at: nowIso,
    },
    {
      id: studentId,
      name: 'Aarav Student',
      email: 'student@testseries.app',
      password_hash: hashPassword('Student@123'),
      role: 'student',
      phone: '9876543210',
      created_at: nowIso,
    },
  ]);

  const [course1Id, course2Id] = await getNextIds('courses', 2);
  await Course.insertMany([
    {
      id: course1Id,
      title: 'All-India Aptitude & Reasoning Test Series',
      description: 'Full-length timed CBT mock tests (100 Qs / 100 Min) plus quick subject drills with negative marking.',
      category: 'Competitive Exams',
      is_self_enroll: 1,
      is_published: 1,
      created_by: adminId,
      created_at: nowIso,
    },
    {
      id: course2Id,
      title: 'STEM Foundation Batch (Admin Assigned)',
      description: 'Curated Physics, Chemistry & Math test series assigned to enrolled batch students.',
      category: 'Science & Tech',
      is_self_enroll: 0,
      is_published: 1,
      created_by: adminId,
      created_at: nowIso,
    },
  ]);

  const [enr1Id, enr2Id] = await getNextIds('course_enrollments', 2);
  await CourseEnrollment.insertMany([
    { id: enr1Id, course_id: course1Id, student_id: studentId, assigned_by: adminId, enrolled_at: nowIso },
    { id: enr2Id, course_id: course2Id, student_id: studentId, assigned_by: adminId, enrolled_at: nowIso },
  ]);

  const [test100Id, testQuickId, testStemId] = await getNextIds('test_series', 3);
  await TestSeries.insertMany([
    {
      id: test100Id,
      course_id: course1Id,
      title: 'Full Mock Test #1 (100 Qs · 100 Min)',
      description: 'Standard 100-minute timed CBT simulation across Quant, Reasoning, Verbal & Science (+4 / -1).',
      duration_minutes: 100,
      marks_correct: 4,
      negative_marks: 1,
      is_published: 1,
      allow_multiple_attempts: 1,
      created_at: nowIso,
    },
    {
      id: testQuickId,
      course_id: course1Id,
      title: 'Quick Diagnostic Sprint (5 Qs · 5 Min)',
      description: 'Short 5-question warm-up test to verify timer, review palette, and instant score analytics.',
      duration_minutes: 5,
      marks_correct: 2,
      negative_marks: 0.5,
      is_published: 1,
      allow_multiple_attempts: 1,
      created_at: nowIso,
    },
    {
      id: testStemId,
      course_id: course2Id,
      title: 'Physics & Chemistry Checkpoint #1',
      description: 'Core mechanics, electricity, and periodic properties test (+4 / -1).',
      duration_minutes: 30,
      marks_correct: 4,
      negative_marks: 1,
      is_published: 1,
      allow_multiple_attempts: 1,
      created_at: nowIso,
    },
  ]);

  await insertQuestionsBulk(test100Id, generate100MockQuestions());

  const quickDocs = await insertQuestionsBulk(testQuickId, [
    {
      subject: 'Quantitative Aptitude',
      question_text: 'If a train travels 180 km in 3 hours, what is its average speed?',
      option_a: '50 km/h',
      option_b: '60 km/h',
      option_c: '70 km/h',
      option_d: '45 km/h',
      correct_option: 'B',
      explanation: 'Speed = Distance / Time = 180 / 3 = 60 km/h.',
    },
    {
      subject: 'Logical Reasoning',
      question_text: 'If ALL roses are flowers and SOME flowers fade quickly, which statement is definitely true?',
      option_a: 'All roses fade quickly',
      option_b: 'No roses fade quickly',
      option_c: 'All roses are flowers',
      option_d: 'Some flowers are not roses',
      correct_option: 'C',
      explanation: 'The first premise directly guarantees all roses are flowers.',
    },
    {
      subject: 'General Science',
      question_text: 'Which gas makes up approximately 78% of Earth’s atmosphere?',
      option_a: 'Oxygen',
      option_b: 'Carbon Dioxide',
      option_c: 'Argon',
      option_d: 'Nitrogen',
      correct_option: 'D',
      explanation: 'Earth’s atmosphere is about 78% Nitrogen and 21% Oxygen.',
    },
    {
      subject: 'Verbal Ability',
      question_text: 'Select the correct passive form: "The admin published the test."',
      option_a: 'The test was published by the admin.',
      option_b: 'The test is published by the admin.',
      option_c: 'The test has published by the admin.',
      option_d: 'The admin was published the test.',
      correct_option: 'A',
      explanation: 'Simple past active converts to "was + past participle".',
    },
    {
      subject: 'Quantitative Aptitude',
      question_text: 'What is 15% of 200?',
      option_a: '25',
      option_b: '30',
      option_c: '35',
      option_d: '40',
      correct_option: 'B',
      explanation: '15/100 × 200 = 30.',
    },
  ]);

  await insertQuestionsBulk(testStemId, [
    {
      subject: 'Physics',
      question_text: 'Newton’s Second Law of Motion states that Force equals:',
      option_a: 'Mass × Velocity',
      option_b: 'Mass × Acceleration',
      option_c: 'Mass / Acceleration',
      option_d: 'Velocity / Time',
      correct_option: 'B',
      explanation: 'F = m × a.',
    },
    {
      subject: 'Chemistry',
      question_text: 'What is the pH value of pure neutral water at 25°C?',
      option_a: '0',
      option_b: '5',
      option_c: '7',
      option_d: '14',
      correct_option: 'C',
      explanation: 'Pure neutral water has a pH of 7.',
    },
    {
      subject: 'Mathematics',
      question_text: 'What is the derivative of x² with respect to x?',
      option_a: 'x',
      option_b: '2x',
      option_c: 'x²',
      option_d: '2',
      correct_option: 'B',
      explanation: 'Using power rule d/dx(x^n) = n·x^(n-1), so 2x.',
    },
    {
      subject: 'Physics',
      question_text: 'Ohm’s Law is expressed as:',
      option_a: 'V = I × R',
      option_b: 'V = I / R',
      option_c: 'P = V / I',
      option_d: 'R = V × I',
      correct_option: 'A',
      explanation: 'Voltage V equals current I multiplied by resistance R.',
    },
  ]);

  // Seed one completed attempt for Quick Sprint
  const startedMs = Date.now() - 4 * 60 * 1000;
  const expiresMs = startedMs + 5 * 60 * 1000;
  const attemptId = await getNextId('attempts');
  await Attempt.create({
    id: attemptId,
    test_id: testQuickId,
    student_id: studentId,
    status: 'in_progress',
    started_at: new Date(startedMs).toISOString(),
    expires_at: new Date(expiresMs).toISOString(),
    total_questions: 5,
    max_score: 10,
  });

  const ansIds = await getNextIds('attempt_answers', quickDocs.length);
  await AttemptAnswer.insertMany(
    quickDocs.map((qr, idx) => {
      let sel = null;
      if (idx < 3) sel = qr.correct_option;
      else if (idx === 3) sel = qr.correct_option === 'A' ? 'B' : 'A';
      return {
        id: ansIds[idx],
        attempt_id: attemptId,
        question_id: qr.id,
        selected_option: sel,
        is_marked_for_review: 0,
        is_visited: 1,
        updated_at: nowIso,
      };
    })
  );

  await finalizeAttempt(attemptId, 'submitted');
  return true;
}

if (require.main === module) {
  connectDb()
    .then(async () => {
      const seeded = await ensureSeedData();
      console.log(seeded ? 'MongoDB seeded successfully.' : 'MongoDB already contains data.');
      await disconnectDb();
    })
    .catch((err) => {
      console.error('Seed error:', err.message);
      process.exit(1);
    });
}

module.exports = { ensureSeedData };
