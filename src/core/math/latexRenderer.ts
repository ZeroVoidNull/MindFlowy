function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const SYMBOL_MAP: Record<string, string> = {
  // Greek lowercase
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  upsilon: 'υ',
  phi: 'φ',
  varphi: 'ϕ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  // Greek uppercase
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Xi: 'Ξ',
  Pi: 'Π',
  Sigma: 'Σ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
  // Big operators & relations
  sum: '∑',
  prod: '∏',
  int: '∫',
  iint: '∬',
  oint: '∮',
  lim: 'lim',
  sin: 'sin',
  cos: 'cos',
  tan: 'tan',
  log: 'log',
  ln: 'ln',
  exp: 'exp',
  max: 'max',
  min: 'min',
  pm: '±',
  mp: '∓',
  times: '×',
  div: '÷',
  cdot: '·',
  circ: '∘',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  ne: '≠',
  neq: '≠',
  approx: '≈',
  equiv: '≡',
  sim: '∼',
  propto: '∝',
  infty: '∞',
  partial: '∂',
  nabla: '∇',
  in: '∈',
  notin: '∉',
  subset: '⊂',
  subseteq: '⊆',
  cup: '∪',
  cap: '∩',
  forall: '∀',
  exists: '∃',
  to: '→',
  rightarrow: '→',
  leftarrow: '←',
  leftrightarrow: '↔',
  Rightarrow: '⇒',
  Leftarrow: '⇐',
  Leftrightarrow: '⇔',
  cdots: '⋯',
  ldots: '…',
  quad: ' ',
  qquad: '  '
};

interface ParserState {
  src: string;
  pos: number;
}

function skipSpaces(st: ParserState): void {
  while (st.pos < st.src.length && /\s/.test(st.src[st.pos])) st.pos++;
}

function readBracedGroup(st: ParserState): string {
  skipSpaces(st);
  if (st.pos >= st.src.length) return '';
  if (st.src[st.pos] === '{') {
    st.pos++;
    let depth = 1;
    const start = st.pos;
    while (st.pos < st.src.length && depth > 0) {
      const ch = st.src[st.pos];
      if (ch === '\\') {
        st.pos += 2;
        continue;
      }
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      if (depth > 0) st.pos++;
    }
    const content = st.src.slice(start, st.pos);
    if (st.src[st.pos] === '}') st.pos++;
    return content;
  }
  // Single command or single character
  if (st.src[st.pos] === '\\') {
    const start = st.pos;
    st.pos++;
    while (st.pos < st.src.length && /[a-zA-Z]/.test(st.src[st.pos])) st.pos++;
    if (st.pos === start + 1 && st.pos < st.src.length) st.pos++;
    return st.src.slice(start, st.pos);
  }
  return st.src[st.pos++];
}

function readOptionalBracket(st: ParserState): string | null {
  skipSpaces(st);
  if (st.src[st.pos] !== '[') return null;
  st.pos++;
  const start = st.pos;
  while (st.pos < st.src.length && st.src[st.pos] !== ']') st.pos++;
  const content = st.src.slice(start, st.pos);
  if (st.src[st.pos] === ']') st.pos++;
  return content;
}

function parseAtomToMathML(st: ParserState): string {
  skipSpaces(st);
  if (st.pos >= st.src.length) return '';
  const ch = st.src[st.pos];

  if (ch === '{') {
    const group = readBracedGroup(st);
    return `<mrow>${parseSequenceToMathML(group)}</mrow>`;
  }

  if (ch === '\\') {
    st.pos++;
    if (st.pos >= st.src.length) return '';
    if (!/[a-zA-Z]/.test(st.src[st.pos])) {
      const escaped = st.src[st.pos++];
      if (escaped === ',' || escaped === ';' || escaped === ' ') return '<mspace width="0.2em"/>';
      return `<mo>${escapeXml(escaped)}</mo>`;
    }
    const start = st.pos;
    while (st.pos < st.src.length && /[a-zA-Z]/.test(st.src[st.pos])) st.pos++;
    const cmd = st.src.slice(start, st.pos);

    if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
      const num = readBracedGroup(st);
      const den = readBracedGroup(st);
      return `<mfrac><mrow>${parseSequenceToMathML(num)}</mrow><mrow>${parseSequenceToMathML(den)}</mrow></mfrac>`;
    }
    if (cmd === 'sqrt') {
      const rootIdx = readOptionalBracket(st);
      const body = readBracedGroup(st);
      if (rootIdx) {
        return `<mroot><mrow>${parseSequenceToMathML(body)}</mrow><mrow>${parseSequenceToMathML(rootIdx)}</mrow></mroot>`;
      }
      return `<msqrt><mrow>${parseSequenceToMathML(body)}</mrow></msqrt>`;
    }
    if (cmd === 'text' || cmd === 'mathrm') {
      const body = readBracedGroup(st);
      return `<mtext>${escapeXml(body)}</mtext>`;
    }
    if (cmd === 'mathbf' || cmd === 'boldsymbol') {
      const body = readBracedGroup(st);
      return `<mrow mathvariant="bold">${parseSequenceToMathML(body)}</mrow>`;
    }
    if (cmd === 'mathbb') {
      const body = readBracedGroup(st);
      const bbMap: Record<string, string> = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', E: '𝔼', P: 'ℙ' };
      const mapped = body
        .split('')
        .map((c) => bbMap[c] || c)
        .join('');
      return `<mi>${escapeXml(mapped)}</mi>`;
    }
    if (cmd === 'hat' || cmd === 'bar' || cmd === 'vec' || cmd === 'overline') {
      const body = readBracedGroup(st);
      const accent = cmd === 'hat' ? '^' : cmd === 'vec' ? '→' : '¯';
      return `<mover accent="true"><mrow>${parseSequenceToMathML(body)}</mrow><mo>${accent}</mo></mover>`;
    }
    if (cmd === 'left' || cmd === 'right') {
      skipSpaces(st);
      if (st.pos < st.src.length) {
        const delim = st.src[st.pos++];
        if (delim === '.') return '';
        return `<mo stretchy="true">${escapeXml(delim)}</mo>`;
      }
      return '';
    }
    if (SYMBOL_MAP[cmd]) {
      const sym = SYMBOL_MAP[cmd];
      const isIdent = /^[α-ωΑ-Ω]$/.test(sym);
      return isIdent ? `<mi>${sym}</mi>` : `<mo>${sym}</mo>`;
    }
    return `<mi>${escapeXml(cmd)}</mi>`;
  }

  // Numbers
  if (/[0-9]/.test(ch)) {
    const start = st.pos;
    while (st.pos < st.src.length && /[0-9.]/.test(st.src[st.pos])) st.pos++;
    return `<mn>${escapeXml(st.src.slice(start, st.pos))}</mn>`;
  }

  // Letters
  if (/[a-zA-Z]/.test(ch)) {
    st.pos++;
    return `<mi>${escapeXml(ch)}</mi>`;
  }

  // Operators & punctuation
  st.pos++;
  return `<mo>${escapeXml(ch)}</mo>`;
}

function parseSequenceToMathML(src: string): string {
  const st: ParserState = { src, pos: 0 };
  const parts: string[] = [];

  while (st.pos < st.src.length) {
    skipSpaces(st);
    if (st.pos >= st.src.length) break;
    let base = parseAtomToMathML(st);
    if (!base) continue;

    // Handle optional subscript & superscript in either order
    let sub: string | null = null;
    let sup: string | null = null;
    for (let k = 0; k < 2; k++) {
      skipSpaces(st);
      if (st.src[st.pos] === '_' && sub === null) {
        st.pos++;
        sub = parseSequenceToMathML(readBracedGroup(st));
      } else if (st.src[st.pos] === '^' && sup === null) {
        st.pos++;
        sup = parseSequenceToMathML(readBracedGroup(st));
      } else {
        break;
      }
    }

    if (sub !== null && sup !== null) {
      base = `<msubsup>${base}<mrow>${sub}</mrow><mrow>${sup}</mrow></msubsup>`;
    } else if (sub !== null) {
      base = `<msub>${base}<mrow>${sub}</mrow></msub>`;
    } else if (sup !== null) {
      base = `<msup>${base}<mrow>${sup}</mrow></msup>`;
    }

    parts.push(base);
  }

  return parts.join('');
}

/**
 * Compiles a LaTeX math string into clean native MathML markup (supported natively
 * by Chromium / Electron / Safari / Firefox with zero external font files).
 */
export function renderLatexToMathML(latex: string, displayMode = true): string {
  const clean = (latex || '').trim();
  if (!clean) return '';
  const inner = parseSequenceToMathML(clean);
  return `<math xmlns="http://www.w3.org/1998/Math/MathML" display="${
    displayMode ? 'block' : 'inline'
  }"><mrow>${inner}</mrow></math>`;
}

/**
 * Produces a readable Unicode mathematical fallback string for plain-text or SVG contexts.
 */
export function renderLatexToUnicode(latex: string): string {
  let out = (latex || '').trim();
  out = out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)');
  out = out.replace(/\\sqrt\{([^{}]+)\}/g, '√($1)');
  out = out.replace(/\\text\{([^{}]+)\}/g, '$1');
  out = out.replace(/\\(?:left|right)/g, '');
  out = out.replace(/\\([a-zA-Z]+)/g, (_, cmd) => SYMBOL_MAP[cmd] || cmd);
  out = out.replace(/[{}]/g, '');
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Estimates visual bounding box size (px) of a rendered LaTeX equation block inside a topic node.
 */
export function estimateLatexBox(latex: string, fontSize = 14): { width: number; height: number } {
  const clean = (latex || '').trim();
  if (!clean) return { width: 0, height: 0 };
  const hasFraction = /\\(d|t)?frac\b/.test(clean);
  const hasBigOp = /\\(sum|int|prod|iint|oint)\b/.test(clean);
  const plain = renderLatexToUnicode(clean);
  const charUnits = Math.max(4, plain.length * 0.62);
  const width = Math.min(280, Math.max(58, Math.ceil(charUnits * fontSize + 20)));
  const height = hasFraction ? Math.ceil(fontSize * 2.85) : hasBigOp ? Math.ceil(fontSize * 2.3) : Math.ceil(fontSize * 1.9);
  return { width, height };
}

export const EQUATION_PRESETS: Array<{ label: string; latex: string }> = [
  { label: '质能方程', latex: 'E = mc^2' },
  { label: '求根公式', latex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}' },
  { label: '欧拉公式', latex: 'e^{i\\pi} + 1 = 0' },
  { label: '求和公式', latex: '\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}' },
  { label: '高斯积分', latex: '\\int_{-\\infty}^{\\infty} e^{-x^2} dx = \\sqrt{\\pi}' },
  { label: '正态分布', latex: 'f(x) = \\frac{1}{\\sigma\\sqrt{2\\pi}} e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}' },
  { label: '余弦相似度', latex: '\\cos(\\theta) = \\frac{A \\cdot B}{\\|A\\|\\|B\\|}' },
  { label: '贝叶斯定理', latex: 'P(A|B) = \\frac{P(B|A)P(A)}{P(B)}' }
];
