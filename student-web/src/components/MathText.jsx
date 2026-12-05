import React from 'react'
import katex from 'katex'

function renderKatex(tex, displayMode = false) {
  try {
    return katex.renderToString(tex, {
      displayMode,
      throwOnError: false,
      strict: false,
      output: 'htmlAndMathml',
    })
  } catch {
    return null
  }
}

const SUP_MAP = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
  '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
  '⁺': '+', '⁻': '-', 'ⁿ': 'n', 'ⁱ': 'i', 'ˣ': 'x', 'ʸ': 'y', 'ᵀ': 'T', 'ᐟ': '/',
}

const SUB_MAP = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4',
  '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
  '₋': '-', 'ᵢ': 'i', 'ⱼ': 'j', 'ₖ': 'k', 'ₑ': 'e', 'ₙ': 'n',
}

function normalizeCellToTex(cell) {
  let s = cell.trim().replace(/\u2212/g, '-')
  s = s.replace(/√\(([^()]+)\)/g, '\\sqrt{$1}').replace(/√(\d+(?:\.\d+)?)/g, '\\sqrt{$1}')
  s = s.replace(/([A-Za-z0-9])\u20d7/g, '\\vec{$1}').replace(/([ijk])\u0302/g, '\\hat{$1}')
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱˣʸᵀᐟ]+/g, (m) => `^{${[...m].map((c) => SUP_MAP[c] || c).join('')}}`)
  s = s.replace(/[₀₁₂₃₄₅₆₇₈₉₋ᵢⱼₖₑₙ]+/g, (m) => `_{${[...m].map((c) => SUB_MAP[c] || c).join('')}}`)
  s = s
    .replace(/ω/g, '\\omega ')
    .replace(/θ/g, '\\theta ')
    .replace(/α/g, '\\alpha ')
    .replace(/β/g, '\\beta ')
    .replace(/γ/g, '\\gamma ')
    .replace(/π/g, '\\pi ')
    .replace(/λ/g, '\\lambda ')
    .replace(/Δ/g, '\\Delta ')
    .replace(/∞/g, '\\infty ')
    .replace(/×/g, '\\times ')
    .replace(/÷/g, '\\div ')
    .replace(/±/g, '\\pm ')
    .replace(/·/g, '\\cdot ')
    .replace(/\b(sin|cos|tan|cot|sec|csc|log)\b/g, '\\$1 ')
  return s.trim()
}

function rowCellsToTex(rowStr) {
  const trimmed = rowStr.trim()
  const cells = trimmed.includes(',')
    ? trimmed.split(',').map(normalizeCellToTex)
    : trimmed.split(/\s+/).filter(Boolean).map(normalizeCellToTex)
  return cells.join(' & ')
}

/**
 * Converts multi-line ASCII matrices/determinants into LaTeX display blocks:
 *   | 1  2 |      [ 1  2 ]
 *   | 3  4 |  or  [ 3  4 ]
 */
function preprocessAsciiMatrices(str) {
  const lines = str.split('\n')
  const out = []
  let i = 0

  while (i < lines.length) {
    const detMatch = lines[i].match(/^[ \t]*\|([^|\n]+)\|[ \t]*$/)
    if (detMatch) {
      const group = [detMatch[1]]
      let j = i + 1
      while (j < lines.length) {
        const nextDet = lines[j].match(/^[ \t]*\|([^|\n]+)\|[ \t]*$/)
        if (!nextDet) break
        group.push(nextDet[1])
        j += 1
      }
      if (group.length >= 2) {
        const texRows = group.map(rowCellsToTex).join(' \\\\ ')
        out.push(`$$\\begin{vmatrix} ${texRows} \\end{vmatrix}$$`)
        i = j
        continue
      }
    }

    const matMatch = lines[i].match(/^[ \t]*\[([^\[\]\n]+)\][ \t]*$/)
    if (matMatch) {
      const group = [matMatch[1]]
      let j = i + 1
      while (j < lines.length) {
        const nextMat = lines[j].match(/^[ \t]*\[([^\[\]\n]+)\][ \t]*$/)
        if (!nextMat) break
        group.push(nextMat[1])
        j += 1
      }
      if (group.length >= 2) {
        const texRows = group.map(rowCellsToTex).join(' \\\\ ')
        out.push(`$$\\begin{bmatrix} ${texRows} \\end{bmatrix}$$`)
        i = j
        continue
      }
    }

    out.push(lines[i])
    i += 1
  }

  return out.join('\n')
}

/**
 * Normalizes plain-text math, BSEB Class 12 calculus/vectors/matrices/determinants,
 * and bare LaTeX commands outside explicit $...$ delimiters.
 */
function renderPlainMathSegment(text, keyPrefix) {
  if (!text) return null

  const normalized = text
    .replace(/<=>/g, '⇔')
    .replace(/<=/g, '≤')
    .replace(/>=/g, '≥')
    .replace(/!=/g, '≠')
    .replace(/\+-|\+\/-/g, '±')
    .replace(/->/g, '→')
    .replace(/(\d)\s*\*\s*(\d)/g, '$1 × $2')

  const tokenRe =
    /(\\begin\{(bmatrix|pmatrix|vmatrix|Vmatrix|matrix|smallmatrix|Bmatrix|array|cases)\}[\s\S]+?\\end\{\2\}|\|(?:\s*\[[^\[\]]+\]\s*,)+\s*\[[^\[\]]+\]\s*\||\[\s*\[[^\[\]]+\](?:\s*,\s*\[[^\[\]]+\])+\s*\]|\[[^\[\];\n]+;[^\[\]\n]+\]|\|[^|;\n]+;[^|\n]+\||\\[d]?frac\{[^{}]+\}\{[^{}]+\}|\\sqrt(?:\[[^\]]+\])?\{[^{}]+\}|\\(?:times|div|pm|leq|geq|neq|approx|pi|theta|alpha|beta|gamma|delta|Delta|sigma|omega|infty|degree|circ|angle|triangle|cdot|therefore|because|sum|int)\b|\blim\s*(?:_\{[^{}]+\}|_\([^()]+\)|\([^()]+\))|∫[₀₁₂₃₄₅₆₇₈₉₋]+(?:\^\([^()]+\)|\^[A-Za-z0-9√π]+|[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+)?|∫|(?<![\d/A-Za-z])(?:\([^()]+\)|e\^\([^()]+\)|e[ˣ⁻ˣʸ]+|√\([^()]+\)|√\d+|[a-zA-Z][₀₁₂₃₄₅₆₇₈₉]+|\d*[πθωe]|x[²³ⁿ]?|\d+)\s*\/\s*(?:\([^()]+\)|√\([^()]+\)|√\d+|[a-zA-Z][₀₁₂₃₄₅₆₇₈₉]+|\d*[πθωe]|x[²³ⁿ]?|\d+)(?![/\dA-Za-z])|\(\s*(?:sin|cos|tan|cot|sec|csc|log)\s+[^()/]+\s*\/\s*[^()]+\s*\)|\b[Ss][Qq][Rr][Tt]\(([^()]+)\)|√\(([^()]+)\)|√\d+(?:\.\d+)?|\bd[²³]?[xy]\/d[xy][²³]?|(?:\([^()]+\)|[A-Za-z0-9]+)\^(?:\([^()]+\)|\{[^{}]+\}|-?[A-Za-z0-9]+)|\^\([^()]+\)|[A-Za-z0-9]+_(?:\{[^{}]+\}|[A-Za-z0-9]+)|[A-Za-z0]\u20d7|[ijk]\u0302|[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱˣʸᵀᐟ]+|[₀₁₂₃₄₅₆₇₈₉₋ᵢⱼₖₑₙ]+)/g

  const parts = []
  let lastIndex = 0
  let match

  while ((match = tokenRe.exec(normalized)) !== null) {
    if (match.index > lastIndex) {
      parts.push(
        <React.Fragment key={`${keyPrefix}-t-${lastIndex}`}>
          {normalized.slice(lastIndex, match.index)}
        </React.Fragment>
      )
    }

    const raw = match[0]
    let tex = raw

    if (raw.startsWith('\\begin{')) {
      tex = raw
    } else if (/^\|\s*\[/.test(raw)) {
      const rowMatches = [...raw.slice(1, -1).matchAll(/\[([^\[\]]+)\]/g)]
      const texRows = rowMatches.map((rm) => rowCellsToTex(rm[1])).join(' \\\\ ')
      tex = `\\begin{vmatrix} ${texRows} \\end{vmatrix}`
    } else if (/^\[\s*\[/.test(raw)) {
      const rowMatches = [...raw.slice(1, -1).matchAll(/\[([^\[\]]+)\]/g)]
      const texRows = rowMatches.map((rm) => rowCellsToTex(rm[1])).join(' \\\\ ')
      tex = `\\begin{bmatrix} ${texRows} \\end{bmatrix}`
    } else if (raw.startsWith('[') && raw.includes(';')) {
      const texRows = raw
        .slice(1, -1)
        .split(';')
        .map(rowCellsToTex)
        .join(' \\\\ ')
      tex = `\\begin{bmatrix} ${texRows} \\end{bmatrix}`
    } else if (raw.startsWith('|') && raw.includes(';')) {
      const texRows = raw
        .slice(1, -1)
        .split(';')
        .map(rowCellsToTex)
        .join(' \\\\ ')
      tex = `\\begin{vmatrix} ${texRows} \\end{vmatrix}`
    } else if (/^lim\b/i.test(raw)) {
      const sub = raw.replace(/^lim\s*_?/i, '').replace(/^[\(\{]|[\)\}]$/g, '')
      const subTex = normalizeCellToTex(sub).replace(/→|->/g, ' \\to ')
      tex = `\\lim\\limits_{${subTex}}`
    } else if (/^\(\s*(?:sin|cos|tan|cot|sec|csc|log)\s+/i.test(raw)) {
      const inner = raw.slice(1, -1)
      const slashIdx = inner.indexOf('/')
      const num = normalizeCellToTex(inner.slice(0, slashIdx))
      const den = normalizeCellToTex(inner.slice(slashIdx + 1))
      tex = `\\frac{${num}}{${den}}`
    } else if (raw.startsWith('∫')) {
      const intM = raw.match(/^∫([₀₁₂₃₄₅₆₇₈₉₋]+)?(?:\^\(([^()]+)\)|\^([A-Za-z0-9√π]+)|([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+))?$/)
      const lower = intM?.[1] ? [...intM[1]].map((c) => SUB_MAP[c] || c).join('') : ''
      const upperRaw = intM?.[2] || intM?.[3] || (intM?.[4] ? [...intM[4]].map((c) => SUP_MAP[c] || c).join('') : '')
      const upper = upperRaw ? normalizeCellToTex(upperRaw) : ''
      tex = `\\int${lower ? `_{${lower}}` : ''}${upper ? `^{${upper}}` : ''}`
    } else if (/^sqrt\(/i.test(raw)) {
      tex = `\\sqrt{${normalizeCellToTex(match[3])}}`
    } else if (raw.startsWith('√(')) {
      tex = `\\sqrt{${normalizeCellToTex(match[4])}}`
    } else if (raw.startsWith('√')) {
      tex = `\\sqrt{${raw.slice(1)}}`
    } else if (/^d[²³]?[xy]\/d[xy][²³]?$/.test(raw)) {
      const [num, den] = raw.split('/')
      tex = `\\frac{${normalizeCellToTex(num)}}{${normalizeCellToTex(den)}}`
    } else if (/^\^\([^()]+\)$/.test(raw)) {
      tex = `^{${normalizeCellToTex(raw.slice(2, -1))}}`
    } else if (/^[A-Za-z0]\u20d7$/.test(raw)) {
      tex = `\\vec{${raw[0]}}`
    } else if (/^[ijk]\u0302$/.test(raw)) {
      tex = `\\hat{${raw[0]}}`
    } else if (/^[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱˣʸᵀᐟ]+$/.test(raw)) {
      tex = `^{${[...raw].map((c) => SUP_MAP[c] || c).join('')}}`
    } else if (/^[₀₁₂₃₄₅₆₇₈₉₋ᵢⱼₖₑₙ]+$/.test(raw)) {
      tex = `_{${[...raw].map((c) => SUB_MAP[c] || c).join('')}}`
    } else if (raw === '\\degree') {
      tex = '^\\circ'
    } else if (raw.includes('/') && !raw.startsWith('\\')) {
      const slashIdx = raw.indexOf('/')
      const num = normalizeCellToTex(raw.slice(0, slashIdx).replace(/^\((.*)\)$/, '$1'))
      const den = normalizeCellToTex(raw.slice(slashIdx + 1).replace(/^\((.*)\)$/, '$1'))
      tex = `\\frac{${num}}{${den}}`
    } else if (raw.includes('^(')) {
      tex = raw.replace(/\^\(([^()]+)\)/g, (_, inner) => `^{${normalizeCellToTex(inner)}}`)
    } else if (/\^-[A-Za-z0-9]+$/.test(raw)) {
      tex = raw.replace(/\^(-[A-Za-z0-9]+)$/, '^{$1}')
    }

    const html = renderKatex(tex, false)
    if (html) {
      parts.push(
        <span
          key={`${keyPrefix}-k-${match.index}`}
          className="math-inline"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )
    } else {
      parts.push(<React.Fragment key={`${keyPrefix}-r-${match.index}`}>{raw}</React.Fragment>)
    }

    lastIndex = tokenRe.lastIndex
  }

  if (lastIndex < normalized.length) {
    parts.push(
      <React.Fragment key={`${keyPrefix}-end`}>
        {normalized.slice(lastIndex)}
      </React.Fragment>
    )
  }

  return parts
}

/**
 * Renders text with textbook-grade KaTeX mathematical typesetting,
 * including Matrices, Determinants, Integrals, Fractions, Roots, and Vectors.
 */
export default function MathText({ text, className = '', style }) {
  if (text === undefined || text === null || text === '') return null
  const str = preprocessAsciiMatrices(String(text))

  const delimRe =
    /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$\s*\\begin\{[a-zA-Z*]+\}[\s\S]+?\\end\{[a-zA-Z*]+\}\s*\$|\$(?!\s)(?:[^$\n]*?\S)?\$)/g

  const nodes = []
  let lastIdx = 0
  let m
  let segCount = 0

  while ((m = delimRe.exec(str)) !== null) {
    if (m.index > lastIdx) {
      nodes.push(...(renderPlainMathSegment(str.slice(lastIdx, m.index), `p${segCount++}`) || []))
    }

    const token = m[0]
    let displayMode = false
    let inner = token

    if (token.startsWith('$$') && token.endsWith('$$')) {
      displayMode = true
      inner = token.slice(2, -2).trim()
    } else if (token.startsWith('\\[') && token.endsWith('\\]')) {
      displayMode = true
      inner = token.slice(2, -2).trim()
    } else if (token.startsWith('\\(') && token.endsWith('\\)')) {
      inner = token.slice(2, -2).trim()
    } else if (token.startsWith('$') && token.endsWith('$')) {
      inner = token.slice(1, -1).trim()
    }

    const html = renderKatex(inner, displayMode)
    if (html) {
      nodes.push(
        <span
          key={`d-${m.index}`}
          className={displayMode ? 'math-display' : 'math-inline'}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )
    } else {
      nodes.push(<React.Fragment key={`df-${m.index}`}>{token}</React.Fragment>)
    }

    lastIdx = delimRe.lastIndex
  }

  if (lastIdx < str.length) {
    nodes.push(...(renderPlainMathSegment(str.slice(lastIdx), `p${segCount++}`) || []))
  }

  return (
    <span className={`math-text ${className}`.trim()} style={style}>
      {nodes}
    </span>
  )
}
