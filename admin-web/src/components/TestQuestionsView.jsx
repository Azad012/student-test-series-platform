import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Plus, Trash2, Upload, BarChart2 } from 'lucide-react';
import { api } from '../api';
import BulkImportModal from './BulkImportModal';
import AttemptReviewModal from './AttemptReviewModal';
import MathText from './MathText';

const MATH_SNIPPETS = [
  { label: 'a/b', insert: '$\\frac{a}{b}$', title: 'Fraction' },
  { label: '√x', insert: '$\\sqrt{x}$', title: 'Square Root' },
  { label: 'x²', insert: '$x^2$', title: 'Square / Power' },
  { label: 'xⁿ', insert: '$x^n$', title: 'Exponent' },
  { label: '[2×2]', insert: '$$\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}$$', title: '2x2 Matrix' },
  { label: '[3×3]', insert: '$$\\begin{bmatrix} a & b & c \\\\ d & e & f \\\\ g & h & i \\end{bmatrix}$$', title: '3x3 Matrix' },
  { label: '|2×2|', insert: '$$\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix}$$', title: '2x2 Determinant' },
  { label: '|3×3|', insert: '$$\\begin{vmatrix} a & b & c \\\\ d & e & f \\\\ g & h & i \\end{vmatrix}$$', title: '3x3 Determinant' },
  { label: '×', insert: ' × ', title: 'Multiply' },
  { label: '÷', insert: ' ÷ ', title: 'Divide' },
  { label: '±', insert: ' ± ', title: 'Plus-Minus' },
  { label: '≤', insert: ' ≤ ', title: 'Less than or equal' },
  { label: '≥', insert: ' ≥ ', title: 'Greater than or equal' },
  { label: '≠', insert: ' ≠ ', title: 'Not equal' },
  { label: 'π', insert: 'π', title: 'Pi' },
  { label: 'θ', insert: 'θ', title: 'Theta' },
  { label: '°', insert: '°', title: 'Degree' },
  { label: '∠', insert: '∠', title: 'Angle' },
  { label: '△', insert: '△', title: 'Triangle' },
  { label: '→', insert: ' → ', title: 'Arrow' },
];

const emptyQuestion = {
  subject: 'General',
  question_text: '',
  option_a: '',
  option_b: '',
  option_c: '',
  option_d: '',
  correct_option: 'A',
  explanation: '',
};

export default function TestQuestionsView({ test, course, onBack }) {
  const [questions, setQuestions] = useState([]);
  const [attempts, setAttempts] = useState([]);
  const [tab, setTab] = useState('questions');
  const [form, setForm] = useState(emptyQuestion);
  const [showImport, setShowImport] = useState(false);
  const [reviewAttemptId, setReviewAttemptId] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const qInputRef = useRef(null);

  function insertMathSnippet(snippet) {
    const el = qInputRef.current;
    const val = form.question_text || '';
    if (!el) {
      setForm({ ...form, question_text: val + snippet });
      return;
    }
    const start = el.selectionStart ?? val.length;
    const end = el.selectionEnd ?? val.length;
    const next = val.slice(0, start) + snippet + val.slice(end);
    setForm({ ...form, question_text: next });
    setTimeout(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    }, 0);
  }

  async function load() {
    setError('');
    try {
      const [qRes, aRes] = await Promise.all([api.questions(test.id), api.testAttempts(test.id)]);
      setQuestions(qRes.questions || []);
      setAttempts(aRes.attempts || []);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    load();
  }, [test.id]);

  async function handleAddQuestion(e) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.addQuestion(test.id, form);
      setForm(emptyQuestion);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteQuestion(id) {
    try {
      await api.deleteQuestion(id);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <button className="btn btn-secondary btn-sm" onClick={onBack} style={{ marginBottom: 8 }}>
            <ArrowLeft size={14} /> Back to {course.title}
          </button>
          <h1 className="page-title">{test.title}</h1>
          <p className="page-subtitle">
            {test.duration_minutes} mins · +{test.marks_correct} / -{test.negative_marks} marking ·{' '}
            {questions.length} questions
          </p>
        </div>
        <div className="flex-gap">
          <button
            className={`btn btn-sm ${tab === 'questions' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTab('questions')}
          >
            Questions ({questions.length})
          </button>
          <button
            className={`btn btn-sm ${tab === 'results' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTab('results')}
          >
            <BarChart2 size={14} /> Student Results ({attempts.length})
          </button>
          <button className="btn btn-primary btn-sm" onClick={() => setShowImport(true)}>
            <Upload size={14} /> Bulk CSV / JSON Import
          </button>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {tab === 'questions' ? (
        <>
          <form onSubmit={handleAddQuestion} className="card" style={{ marginBottom: 20 }}>
            <h3 style={{ marginTop: 0, marginBottom: 14 }}>Add Single Question</h3>
            <div className="row-2">
              <div className="field">
                <label>Subject / Topic</label>
                <input
                  className="input"
                  value={form.subject}
                  onChange={(e) => setForm({ ...form, subject: e.target.value })}
                  required
                />
              </div>
              <div className="field">
                <label>Correct Option</label>
                <select
                  className="select"
                  value={form.correct_option}
                  onChange={(e) => setForm({ ...form, correct_option: e.target.value })}
                >
                  <option value="A">Option A</option>
                  <option value="B">Option B</option>
                  <option value="C">Option C</option>
                  <option value="D">Option D</option>
                </select>
              </div>
            </div>
            <div className="field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
                <label style={{ marginBottom: 0 }}>Question Text (supports math symbols &amp; LaTeX like $\frac&#123;3&#125;&#123;4&#125;$ or $\sqrt&#123;16&#125;$)</label>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 8 }}>
                {MATH_SNIPPETS.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    title={s.title}
                    className="btn btn-secondary btn-sm"
                    style={{ padding: '3px 9px', fontSize: 12.5, fontFamily: 'Georgia, serif' }}
                    onClick={() => insertMathSnippet(s.insert)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <textarea
                ref={qInputRef}
                className="textarea"
                style={{ minHeight: 74 }}
                value={form.question_text}
                onChange={(e) => setForm({ ...form, question_text: e.target.value })}
                placeholder="Example: Solve $\frac{3}{4} + \sqrt{16} \times x^2 = 0$"
                required
              />
              {form.question_text.trim() && (
                <div style={{ marginTop: 8, padding: '10px 14px', background: '#FFFDF8', border: '1px solid #E5DFD3', borderLeft: '4px solid #4F46E5', borderRadius: 8, fontFamily: "Georgia, 'Cambria', serif", fontSize: 15.5, lineHeight: 1.7 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', fontFamily: 'sans-serif', marginBottom: 3 }}>
                    📖 BOOK PREVIEW:
                  </div>
                  <MathText text={form.question_text} />
                </div>
              )}
            </div>
            <div className="row-2">
              <div className="field">
                <label>Option A</label>
                <input
                  className="input"
                  value={form.option_a}
                  onChange={(e) => setForm({ ...form, option_a: e.target.value })}
                  required
                />
              </div>
              <div className="field">
                <label>Option B</label>
                <input
                  className="input"
                  value={form.option_b}
                  onChange={(e) => setForm({ ...form, option_b: e.target.value })}
                  required
                />
              </div>
              <div className="field">
                <label>Option C</label>
                <input
                  className="input"
                  value={form.option_c}
                  onChange={(e) => setForm({ ...form, option_c: e.target.value })}
                  required
                />
              </div>
              <div className="field">
                <label>Option D</label>
                <input
                  className="input"
                  value={form.option_d}
                  onChange={(e) => setForm({ ...form, option_d: e.target.value })}
                  required
                />
              </div>
            </div>
            <div className="field">
              <label>Solution Explanation (shown to student after submitting)</label>
              <input
                className="input"
                value={form.explanation}
                onChange={(e) => setForm({ ...form, explanation: e.target.value })}
              />
            </div>
            <button className="btn btn-primary" type="submit" disabled={saving}>
              <Plus size={15} /> {saving ? 'Adding...' : 'Add Question'}
            </button>
          </form>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {questions.map((q, idx) => (
              <div key={q.id} className="card">
                <div className="flex-gap" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                  <div className="flex-gap">
                    <span className="badge badge-indigo">Q{idx + 1}</span>
                    <span className="badge badge-amber">{q.subject}</span>
                    <span className="badge badge-green">Ans: {q.correct_option}</span>
                  </div>
                  <button
                    className="btn btn-danger btn-sm"
                    onClick={() => handleDeleteQuestion(q.id)}
                  >
                    <Trash2 size={13} /> Delete
                  </button>
                </div>
                <div style={{ fontWeight: 600, marginBottom: 10, fontFamily: "Georgia, 'Cambria', serif", fontSize: 16, lineHeight: 1.7, background: '#FFFDF8', padding: '10px 12px', borderRadius: 8, border: '1px solid #E5DFD3' }}>
                  <MathText text={q.question_text} />
                </div>
                <div className="row-2" style={{ fontSize: 13.5, color: '#334155', fontFamily: "Georgia, 'Cambria', serif" }}>
                  <div>A) <MathText text={q.option_a} /></div>
                  <div>B) <MathText text={q.option_b} /></div>
                  <div>C) <MathText text={q.option_c} /></div>
                  <div>D) <MathText text={q.option_d} /></div>
                </div>
                {q.explanation && (
                  <div style={{ marginTop: 8, fontSize: 13, color: 'var(--muted)', fontFamily: "Georgia, 'Cambria', serif" }}>
                    <strong>Explanation:</strong> <MathText text={q.explanation} />
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="card table-wrap">
          {attempts.length === 0 ? (
            <p className="page-subtitle">No student submissions for this test yet.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Score</th>
                  <th>Accuracy</th>
                  <th>Correct / Wrong</th>
                  <th>Submitted</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {attempts.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <strong>{a.student_name}</strong>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>{a.student_email}</div>
                    </td>
                    <td>
                      <strong>{a.score}</strong> / {a.max_score}
                    </td>
                    <td>{a.accuracy}%</td>
                    <td>
                      {a.correct_count} / {a.wrong_count}
                    </td>
                    <td>{new Date(a.submitted_at).toLocaleString()}</td>
                    <td>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => setReviewAttemptId(a.id)}
                      >
                        Inspect Q&A
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {showImport && (
        <BulkImportModal
          test={test}
          onClose={() => setShowImport(false)}
          onImported={load}
        />
      )}

      {reviewAttemptId && (
        <AttemptReviewModal
          attemptId={reviewAttemptId}
          onClose={() => setReviewAttemptId(null)}
        />
      )}
    </div>
  );
}
