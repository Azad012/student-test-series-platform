import React from 'react'
import katex from 'katex'

/**
 * Renders a LaTeX math string cleanly via KaTeX, falling back to plain text on parse error.
 */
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

/**
 * Normalizes plain-text math expressions (like sqrt(16), x^2, 3/4, <=, \frac{a}{b})
 * inside non-delimited text into inline segments of plain text and KaTeX formulas.
 */
function renderPlainMathSegment(text, keyPrefix) {
  if (!text) return null

  // Replace safe ASCII operator shorthands outside URLs
  let normalized = text
    .replace(/<=>/g, '⇔')
    .replace(/<=/g, '≤')
    .replace(/>=/g, '≥')
    .replace(/!=/g, '≠')
    .replace(/\+-|\+\/-/g, '±')
    .replace(/->/g, '→')
    .replace(/(\d)\s*\*\s*(\d)/g, '$1 × $2')

  // Tokenize bare LaTeX commands, sqrt(...), powers/subscripts, and standalone numeric fractions
  // Avoid dates like 12/05/2026 by checking negative lookbehind/lookahead for another slash+digit.
  const tokenRe =
    /(\\[d]?frac\{[^{}]+\}\{[^{}]+\}|\\sqrt(?:\[[^\]]+\])?\{[^{}]+\}|\\(?:times|div|pm|leq|geq|neq|approx|pi|theta|alpha|beta|gamma|delta|Delta|sigma|omega|infty|degree|circ|angle|triangle|cdot|therefore|because|sum|int)\b|\b[Ss][Qq][Rr][Tt]\(([^()]+)\)|√\(([^()]+)\)|√(\d+(?:\.\d+)?)|(?:\([^()]+\)|[A-Za-z0-9]+)\^(?:\([^()]+\)|\{[^{}]+\}|-?[A-Za-z0-9]+)|[A-Za-z0-9]+_(?:\{[^{}]+\}|[A-Za-z0-9]+)|(?<![\d/])(?:\([^()]+\)|\d+)\/(?:\([^()]+\)|\d+)(?![/\dA-Za-z]))/g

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

    if (/^sqrt\(/i.test(raw)) {
      tex = `\\sqrt{${match[2]}}`
    } else if (raw.startsWith('√(')) {
      tex = `\\sqrt{${match[3]}}`
    } else if (raw.startsWith('√')) {
      tex = `\\sqrt{${match[4]}}`
    } else if (raw === '\\degree') {
      tex = '^\\circ'
    } else if (raw.includes('/') && !raw.startsWith('\\')) {
      const slashIdx = raw.indexOf('/')
      const num = raw.slice(0, slashIdx).replace(/^\((.*)\)$/, '$1')
      const den = raw.slice(slashIdx + 1).replace(/^\((.*)\)$/, '$1')
      tex = `\\frac{${num}}{${den}}`
    } else if (raw.includes('^(')) {
      tex = raw.replace(/\^\(([^()]+)\)/g, '^{$1}')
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
 * Renders text with textbook-grade KaTeX mathematical typesetting.
 * Supports $$...$$, \[...\], $...$, \(...\), and auto-detected plain-text math.
 */
export default function MathText({ text, className = '', style }) {
  if (text === undefined || text === null || text === '') return null
  const str = String(text)

  // Split explicit LaTeX delimiters
  const delimRe = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)(?:[^$\n]*?\S)?\$)/g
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
