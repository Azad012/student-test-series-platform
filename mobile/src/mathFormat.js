const SUPERSCRIPTS = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
  n: 'ⁿ', i: 'ⁱ', x: 'ˣ', y: 'ʸ',
};

const SUBSCRIPTS = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
};

function toSuper(str) {
  return [...str].map((ch) => SUPERSCRIPTS[ch] || ch).join('');
}

function toSub(str) {
  return [...str].map((ch) => SUBSCRIPTS[ch] || ch).join('');
}

/**
 * Formats LaTeX / plain-text math symbols into crisp Unicode textbook symbols for React Native.
 */
export function formatMathUnicode(text) {
  if (!text) return '';
  let s = String(text);

  // Strip $...$, $$...$$, \(...\), \[...\]
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, '$1')
       .replace(/\$(?!\s)([^$\n]+?)\$/g, '$1')
       .replace(/\\\(|\\\)|\\\[|\\\]/g, '');

  // Convert common LaTeX commands
  s = s.replace(/\\[d]?frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1/$2')
       .replace(/\\sqrt\{([^{}]+)\}/g, '√($1)')
       .replace(/\bsqrt\(([^()]+)\)/gi, '√($1)')
       .replace(/\\times/g, '×')
       .replace(/\\div/g, '÷')
       .replace(/\\pm/g, '±')
       .replace(/\\leq/g, '≤')
       .replace(/\\geq/g, '≥')
       .replace(/\\neq/g, '≠')
       .replace(/\\approx/g, '≈')
       .replace(/\\pi\b/g, 'π')
       .replace(/\\theta\b/g, 'θ')
       .replace(/\\alpha\b/g, 'α')
       .replace(/\\beta\b/g, 'β')
       .replace(/\\gamma\b/g, 'γ')
       .replace(/\\Delta\b/g, 'Δ')
       .replace(/\\infty\b/g, '∞')
       .replace(/\\degree\b|\\circ\b/g, '°')
       .replace(/\\angle\b/g, '∠')
       .replace(/\\triangle\b/g, '△')
       .replace(/\\cdot\b/g, '·')
       .replace(/\\therefore\b/g, '∴')
       .replace(/\\because\b/g, '∵');

  // Plain shorthands
  s = s.replace(/<=>/g, '⇔')
       .replace(/<=/g, '≤')
       .replace(/>=/g, '≥')
       .replace(/!=/g, '≠')
       .replace(/\+-|\+\/-/g, '±')
       .replace(/->/g, '→')
       .replace(/(\d)\s*\*\s*(\d)/g, '$1 × $2');

  // Exponents & Subscripts
  s = s.replace(/\^\{([^{}]+)\}|\^\(([^()]+)\)|\^(-?[0-9nxy]+)/g, (_, a, b, c) => toSuper(a || b || c))
       .replace(/_\{([^{}]+)\}|_([0-9]+)/g, (_, a, b) => toSub(a || b));

  return s.trim();
}
