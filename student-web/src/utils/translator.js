// Translation utility for English <-> Hindi bilingual toggle
const memoryCache = new Map();

// Check if string already contains Hindi (Devanagari) characters
export function hasHindi(text) {
  if (!text) return false;
  return /[\u0900-\u097F]/.test(text);
}

// Skip translation for English / Verbal Ability and Hindi subjects
export function isNonTranslatableSubject(subject) {
  if (!subject || typeof subject !== 'string') return false;
  const s = subject.toLowerCase().trim();
  return (
    s.includes('english') ||
    s.includes('verbal') ||
    s.includes('hindi') ||
    s.includes('हिन्दी') ||
    s.includes('हिंदी')
  );
}

// Mask LaTeX / math formulas so MyMemory doesn't corrupt math commands
function maskMath(text) {
  const placeholders = [];
  const mathRe = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$\s*\\begin\{[a-zA-Z*]+\}[\s\S]+?\\end\{[a-zA-Z*]+\}\s*\$|\\begin\{[a-zA-Z*]+\}[\s\S]+?\\end\{[a-zA-Z*]+\}|\$(?!\s)(?:[^$\n]*?\S)?\$|\\[d]?frac\{[^{}]+\}\{[^{}]+\}|\\sqrt(?:\[[^\]]+\])?\{[^{}]+\}|\blim\s*(?:_\{[^{}]+\}|_\([^()]+\)|\([^()]+\))|\|(?:\s*\[[^\[\]]+\]\s*,)+\s*\[[^\[\]]+\]\s*\||\[\s*\[[^\[\]]+\](?:\s*,\s*\[[^\[\]]+\])+\s*\]|\[[^\[\];\n]+;[^\[\]\n]+\]|\|[^|;\n]+;[^|\n]+\|)/g;
  const masked = text.replace(mathRe, (m) => {
    const idx = placeholders.length;
    placeholders.push(m);
    return ` [[M${idx}]] `;
  });
  return { masked, placeholders };
}

function unmaskMath(text, placeholders) {
  if (!placeholders.length) return text;
  return text.replace(/\[\[\s*M(\d+)\s*\]\]/gi, (_, idxStr) => {
    const item = placeholders[Number(idxStr)];
    return item !== undefined ? item : _;
  });
}

// Detect purely mathematical expressions/options (no English prose words to translate)
const MATH_WORDS_RE = /\b(?:sin|cos|tan|cot|sec|csc|cosec|log|ln|lim|adj|det|dx|dy|dz|dt)\b/gi;
function isPureMathExpression(text) {
  const withoutMathTokens = text
    .replace(/\$\$[\s\S]+?\$\$|\$[^$\n]+\$/g, '')
    .replace(MATH_WORDS_RE, '')
    .replace(/\b[A-Za-z]\b/g, '');
  return !/[A-Za-z]{2,}/.test(withoutMathTokens);
}

// Translate a single string from English to Hindi
export async function translateText(text) {
  if (!text || typeof text !== 'string') return text;
  const trimmed = text.trim();
  if (!trimmed || hasHindi(trimmed) || isPureMathExpression(trimmed)) return trimmed;

  // Check in-memory cache
  if (memoryCache.has(trimmed)) {
    return memoryCache.get(trimmed);
  }

  // Check localStorage cache
  const cacheKey = `tr_hi_v4_${trimmed.slice(0, 40)}_${trimmed.length}`;
  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      memoryCache.set(trimmed, cached);
      return cached;
    }
  } catch {}

  const { masked, placeholders } = maskMath(trimmed);
  if (!masked.replace(/\[\[\s*M\d+\s*\]\]/g, '').trim()) {
    return trimmed;
  }

  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(masked)}&langpair=en|hi`;
    const res = await fetch(url);
    if (!res.ok) return trimmed;
    const data = await res.json();
    const rawTranslated = data?.responseData?.translatedText;
    if (rawTranslated && typeof rawTranslated === 'string' && !rawTranslated.startsWith('MYMEMORY WARNING')) {
      const translated = unmaskMath(rawTranslated, placeholders).replace(/\s{2,}/g, ' ').trim();
      memoryCache.set(trimmed, translated);
      try { localStorage.setItem(cacheKey, translated); } catch {}
      return translated;
    }
  } catch (err) {
    // Network or offline fallback
  }

  return trimmed;
}

// Translate an entire question object into Hindi
export async function translateQuestionToHindi(q) {
  if (!q) return q;
  if (isNonTranslatableSubject(q.subject)) return q;

  // If already has Hindi question text, return as is
  if (q.question_text_hi || hasHindi(q.question_text)) {
    return {
      ...q,
      question_text: q.question_text_hi || q.question_text,
      option_a: q.option_a_hi || q.option_a,
      option_b: q.option_b_hi || q.option_b,
      option_c: q.option_c_hi || q.option_c,
      option_d: q.option_d_hi || q.option_d,
      explanation: q.explanation_hi || q.explanation,
    };
  }

  const [qText, optA, optB, optC, optD, expl] = await Promise.all([
    translateText(q.question_text || q.text || q.question),
    translateText(q.option_a),
    translateText(q.option_b),
    translateText(q.option_c),
    translateText(q.option_d),
    translateText(q.explanation),
  ]);

  return {
    ...q,
    question_text: qText,
    option_a: optA,
    option_b: optB,
    option_c: optC,
    option_d: optD,
    explanation: expl,
  };
}
