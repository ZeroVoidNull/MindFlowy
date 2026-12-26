function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const MAX_PARSE_DEPTH = 32;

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
  vartheta: 'ϑ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  varpi: 'ϖ',
  rho: 'ρ',
  varrho: 'ϱ',
  sigma: 'σ',
  varsigma: 'ς',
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
  Upsilon: 'Υ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
  // Big operators & functions
  sum: '∑',
  prod: '∏',
  coprod: '∐',
  int: '∫',
  iint: '∬',
  iiint: '∭',
  oint: '∮',
  bigcup: '⋃',
  bigcap: '⋂',
  bigoplus: '⨁',
  bigotimes: '⨂',
  lim: 'lim',
  limsup: 'lim sup',
  liminf: 'lim inf',
  sin: 'sin',
  cos: 'cos',
  tan: 'tan',
  cot: 'cot',
  sec: 'sec',
  csc: 'csc',
  arcsin: 'arcsin',
  arccos: 'arccos',
  arctan: 'arctan',
  sinh: 'sinh',
  cosh: 'cosh',
  tanh: 'tanh',
  log: 'log',
  ln: 'ln',
  exp: 'exp',
  max: 'max',
  min: 'min',
  sup: 'sup',
  inf: 'inf',
  det: 'det',
  dim: 'dim',
  ker: 'ker',
  arg: 'arg',
  gcd: 'gcd',
  lcm: 'lcm',
  Pr: 'Pr',
  mod: 'mod',
  bmod: 'mod',
  // Binary & arithmetic operators
  pm: '±',
  mp: '∓',
  times: '×',
  div: '÷',
  cdot: '·',
  circ: '∘',
  ast: '∗',
  star: '⋆',
  bullet: '•',
  oplus: '⊕',
  otimes: '⊗',
  setminus: '∖',
  dagger: '†',
  ddagger: '‡',
  // Relations
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  ne: '≠',
  neq: '≠',
  ll: '≪',
  gg: '≫',
  approx: '≈',
  equiv: '≡',
  sim: '∼',
  simeq: '≃',
  cong: '≅',
  propto: '∝',
  perp: '⊥',
  parallel: '∥',
  mid: '∣',
  // Set & logic
  in: '∈',
  notin: '∉',
  ni: '∋',
  subset: '⊂',
  subseteq: '⊆',
  subsetneq: '⊊',
  supset: '⊃',
  supseteq: '⊇',
  supsetneq: '⊋',
  cup: '∪',
  cap: '∩',
  emptyset: '∅',
  varnothing: '∅',
  forall: '∀',
  exists: '∃',
  nexists: '∄',
  land: '∧',
  wedge: '∧',
  lor: '∨',
  vee: '∨',
  lnot: '¬',
  neg: '¬',
  therefore: '∴',
  because: '∵',
  top: '⊤',
  bot: '⊥',
  // Arrows
  to: '→',
  rightarrow: '→',
  leftarrow: '←',
  leftrightarrow: '↔',
  uparrow: '↑',
  downarrow: '↓',
  Rightarrow: '⇒',
  Leftarrow: '⇐',
  Leftrightarrow: '⇔',
  implies: '⟹',
  iff: '⟺',
  mapsto: '↦',
  // Geometry, physics & misc symbols
  infty: '∞',
  partial: '∂',
  nabla: '∇',
  triangle: '△',
  angle: '∠',
  hbar: 'ℏ',
  ell: 'ℓ',
  aleph: 'ℵ',
  Re: 'ℜ',
  Im: 'ℑ',
  wp: '℘',
  prime: '′',
  deg: '°',
  // Ellipsis & spacing
  dots: '…',
  ldots: '…',
  cdots: '⋯',
  vdots: '⋮',
  ddots: '⋱',
  quad: ' ',
  qquad: '  ',
  // Delimiters (standalone usage)
  lfloor: '⌊',
  rfloor: '⌋',
  lceil: '⌈',
  rceil: '⌉',
  langle: '⟨',
  rangle: '⟩',
  lbrace: '{',
  rbrace: '}',
  lvert: '|',
  rvert: '|',
  lVert: '‖',
  rVert: '‖',
  backslash: '\\'
};

const BLACKBOARD_MAP: Record<string, string> = {
  A: '𝔸',
  B: '𝔹',
  C: 'ℂ',
  D: '𝔻',
  E: '𝔼',
  F: '𝔽',
  G: '𝔾',
  H: 'ℍ',
  I: '𝕀',
  J: '𝕁',
  K: '𝕂',
  L: '𝕃',
  M: '𝕄',
  N: 'ℕ',
  O: '𝕆',
  P: 'ℙ',
  Q: 'ℚ',
  R: 'ℝ',
  S: '𝕊',
  T: '𝕋',
  U: '𝕌',
  V: '𝕍',
  W: '𝕎',
  X: '𝕏',
  Y: '𝕐',
  Z: 'ℤ'
};

const CALLIGRAPHIC_MAP: Record<string, string> = {
  A: '𝒜',
  B: 'ℬ',
  C: '𝒞',
  D: '𝒟',
  E: 'ℰ',
  F: 'ℱ',
  G: '𝒢',
  H: 'ℋ',
  I: 'ℐ',
  J: '𝒥',
  K: '𝒦',
  L: 'ℒ',
  M: 'ℳ',
  N: '𝒩',
  O: '𝒪',
  P: '𝒫',
  Q: '𝒬',
  R: 'ℛ',
  S: '𝒮',
  T: '𝒯',
  U: '𝒰',
  V: '𝒱',
  W: '𝒲',
  X: '𝒳',
  Y: '𝒴',
  Z: '𝒵'
};

const DELIMITER_CMD_MAP: Record<string, string> = {
  '{': '{',
  '}': '}',
  '|': '‖',
  '\\': '\\',
  lfloor: '⌊',
  rfloor: '⌋',
  lceil: '⌈',
  rceil: '⌉',
  langle: '⟨',
  rangle: '⟩',
  lbrace: '{',
  rbrace: '}',
  lvert: '|',
  rvert: '|',
  lVert: '‖',
  rVert: '‖',
  backslash: '\\'
};

const ALLOWED_CSS_COLORS = new Set([
  'black',
  'white',
  'red',
  'green',
  'blue',
  'yellow',
  'orange',
  'purple',
  'violet',
  'pink',
  'cyan',
  'teal',
  'indigo',
  'magenta',
  'lime',
  'gray',
  'grey',
  'brown',
  'navy',
  'maroon',
  'olive',
  'silver',
  'gold',
  'crimson',
  'coral',
  'aqua',
  'fuchsia',
  'darkred',
  'darkgreen',
  'darkblue',
  'darkgray',
  'darkgrey',
  'lightgray',
  'lightgrey',
  'royalblue',
  'steelblue',
  'forestgreen',
  'goldenrod',
  'currentcolor'
]);

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function sanitizeCssColor(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (HEX_COLOR_RE.test(trimmed)) return trimmed.toLowerCase();
  const lower = trimmed.toLowerCase();
  if (ALLOWED_CSS_COLORS.has(lower)) return lower;
  return null;
}

const MATRIX_ENV_DELIMITERS: Record<string, [string | null, string | null]> = {
  matrix: [null, null],
  pmatrix: ['(', ')'],
  bmatrix: ['[', ']'],
  Bmatrix: ['{', '}'],
  vmatrix: ['|', '|'],
  Vmatrix: ['‖', '‖'],
  cases: ['{', null],
  aligned: [null, null],
  align: [null, null],
  'align*': [null, null],
  gather: [null, null],
  'gather*': [null, null]
};

interface ParserState {
  src: string;
  pos: number;
  depth: number;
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
        st.pos += st.pos + 1 < st.src.length ? 2 : 1;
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
  let depth = 0;
  while (st.pos < st.src.length) {
    const ch = st.src[st.pos];
    if (ch === '\\') {
      st.pos += st.pos + 1 < st.src.length ? 2 : 1;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') depth = Math.max(0, depth - 1);
    else if (ch === ']' && depth === 0) break;
    st.pos++;
  }
  const content = st.src.slice(start, st.pos);
  if (st.src[st.pos] === ']') st.pos++;
  return content;
}

/**
 * Reads a delimiter token after `\left` or `\right`.
 * Returns `''` for invisible `.` delimiter, or the resolved Unicode delimiter character.
 */
function readDelimiter(st: ParserState): string | null {
  skipSpaces(st);
  if (st.pos >= st.src.length) return null;
  const ch = st.src[st.pos];
  if (ch === '.') {
    st.pos++;
    return '';
  }
  if (ch === '\\') {
    st.pos++;
    if (st.pos >= st.src.length) return null;
    if (!/[a-zA-Z]/.test(st.src[st.pos])) {
      const sym = st.src[st.pos++];
      return DELIMITER_CMD_MAP[sym] ?? sym;
    }
    const start = st.pos;
    while (st.pos < st.src.length && /[a-zA-Z]/.test(st.src[st.pos])) st.pos++;
    const cmd = st.src.slice(start, st.pos);
    return DELIMITER_CMD_MAP[cmd] ?? SYMBOL_MAP[cmd] ?? cmd;
  }
  st.pos++;
  return ch;
}

/**
 * Scans forward from current position to find the matching `\end{envName}`,
 * respecting nested `\begin{...}` / `\end{...}` blocks.
 */
function readEnvironmentBody(st: ParserState, envName: string): string {
  const start = st.pos;
  let nesting = 1;
  while (st.pos < st.src.length && nesting > 0) {
    if (st.src[st.pos] === '\\') {
      const cmdStart = st.pos;
      let p = st.pos + 1;
      while (p < st.src.length && /[a-zA-Z]/.test(st.src[p])) p++;
      const cmd = st.src.slice(st.pos + 1, p);
      if (cmd === 'begin' || cmd === 'end') {
        const probe: ParserState = { src: st.src, pos: p, depth: st.depth };
        const name = readBracedGroup(probe).trim();
        if (cmd === 'begin' && name === envName) {
          nesting++;
          st.pos = probe.pos;
          continue;
        }
        if (cmd === 'end' && name === envName) {
          nesting--;
          if (nesting === 0) {
            const body = st.src.slice(start, cmdStart);
            st.pos = probe.pos;
            return body;
          }
          st.pos = probe.pos;
          continue;
        }
      }
      st.pos = p > st.pos + 1 ? p : Math.min(st.src.length, st.pos + 2);
      continue;
    }
    st.pos++;
  }
  return st.src.slice(start, st.pos);
}

/**
 * Splits an environment body into rows (`\\`) and cells (`&`) at top-level brace & env depth.
 */
function splitMatrixRows(body: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let cellStart = 0;
  let braceDepth = 0;
  let envDepth = 0;
  let i = 0;

  while (i < body.length) {
    const ch = body[i];
    if (ch === '\\') {
      if (i + 1 < body.length && body[i + 1] === '\\' && braceDepth === 0 && envDepth === 0) {
        currentRow.push(body.slice(cellStart, i).trim());
        rows.push(currentRow);
        currentRow = [];
        i += 2;
        // Skip optional spacing argument like \\[4pt]
        let j = i;
        while (j < body.length && /\s/.test(body[j])) j++;
        if (body[j] === '[') {
          const closeIdx = body.indexOf(']', j + 1);
          if (closeIdx !== -1) i = closeIdx + 1;
        }
        cellStart = i;
        continue;
      }
      // Track nested \begin / \end
      let p = i + 1;
      while (p < body.length && /[a-zA-Z]/.test(body[p])) p++;
      const cmd = body.slice(i + 1, p);
      if (cmd === 'begin') envDepth++;
      else if (cmd === 'end' && envDepth > 0) envDepth--;
      i = p > i + 1 ? p : Math.min(body.length, i + 2);
      continue;
    }
    if (ch === '{') braceDepth++;
    else if (ch === '}' && braceDepth > 0) braceDepth--;
    else if (ch === '&' && braceDepth === 0 && envDepth === 0) {
      currentRow.push(body.slice(cellStart, i).trim());
      cellStart = i + 1;
    }
    i++;
  }

  const tail = body.slice(cellStart).trim();
  if (tail.length > 0 || currentRow.length > 0) {
    currentRow.push(tail);
    rows.push(currentRow);
  }
  return rows;
}

function renderEnvironmentToMathML(envName: string, body: string, depth: number): string {
  const delims = MATRIX_ENV_DELIMITERS[envName];
  if (!delims) {
    return `<mrow>${parseSequenceToMathML(body, depth + 1)}</mrow>`;
  }

  const rows = splitMatrixRows(body);
  const isCases = envName === 'cases';
  const isAligned = envName === 'aligned' || envName === 'align' || envName === 'align*';

  const mtrMarkup = rows
    .map((cells) => {
      const mtdMarkup = cells
        .map((cell, colIdx) => {
          const alignAttr = isCases
            ? ' columnalign="left"'
            : isAligned
              ? ` columnalign="${colIdx % 2 === 0 ? 'right' : 'left'}"`
              : '';
          const parsedCell = cell ? parseSequenceToMathML(cell, depth + 1) : '';
          return `<mtd${alignAttr}><mrow>${parsedCell}</mrow></mtd>`;
        })
        .join('');
      return `<mtr>${mtdMarkup}</mtr>`;
    })
    .join('');

  const table = `<mtable>${mtrMarkup}</mtable>`;
  const [openDelim, closeDelim] = delims;
  const openMo = openDelim ? `<mo stretchy="true">${escapeXml(openDelim)}</mo>` : '';
  const closeMo = closeDelim ? `<mo stretchy="true">${escapeXml(closeDelim)}</mo>` : '';
  return openMo || closeMo ? `<mrow>${openMo}${table}${closeMo}</mrow>` : table;
}

/**
 * Checks whether the current parser position is positioned at a `\right` command
 * (used to terminate a `\left ... \right` group).
 */
function peekIsRightCommand(st: ParserState): boolean {
  let p = st.pos;
  while (p < st.src.length && /\s/.test(st.src[p])) p++;
  if (st.src[p] !== '\\') return false;
  p++;
  const start = p;
  while (p < st.src.length && /[a-zA-Z]/.test(st.src[p])) p++;
  return st.src.slice(start, p) === 'right';
}

function consumeRightDelimiter(st: ParserState): string {
  skipSpaces(st);
  if (st.src[st.pos] === '\\') {
    const start = st.pos + 1;
    let p = start;
    while (p < st.src.length && /[a-zA-Z]/.test(st.src[p])) p++;
    if (st.src.slice(start, p) === 'right') {
      st.pos = p;
      const delim = readDelimiter(st);
      if (delim && delim.length > 0) {
        return `<mo stretchy="true">${escapeXml(delim)}</mo>`;
      }
    }
  }
  return '';
}

function parseAtomToMathML(st: ParserState): string {
  if (st.depth > MAX_PARSE_DEPTH) {
    const rest = st.src.slice(st.pos);
    st.pos = st.src.length;
    return `<mtext>${escapeXml(rest)}</mtext>`;
  }

  skipSpaces(st);
  if (st.pos >= st.src.length) return '';
  const ch = st.src[st.pos];

  if (ch === '{') {
    const group = readBracedGroup(st);
    return `<mrow>${parseSequenceToMathML(group, st.depth + 1)}</mrow>`;
  }

  if (ch === '\\') {
    st.pos++;
    if (st.pos >= st.src.length) return '';
    if (!/[a-zA-Z]/.test(st.src[st.pos])) {
      const escaped = st.src[st.pos++];
      if (escaped === ',' || escaped === ';' || escaped === ' ' || escaped === ':') {
        return '<mspace width="0.2em"/>';
      }
      if (escaped === '!') return '<mspace width="-0.1em"/>';
      if (escaped === '|') return '<mo>‖</mo>';
      if (escaped === '\\') return '<mspace linebreak="newline"/>';
      return `<mo>${escapeXml(escaped)}</mo>`;
    }
    const start = st.pos;
    while (st.pos < st.src.length && /[a-zA-Z]/.test(st.src[st.pos])) st.pos++;
    const cmd = st.src.slice(start, st.pos);

    // Environments: \begin{...} ... \end{...}
    if (cmd === 'begin') {
      const envName = readBracedGroup(st).trim();
      const body = readEnvironmentBody(st, envName);
      return renderEnvironmentToMathML(envName, body, st.depth + 1);
    }
    if (cmd === 'end') {
      // Stray \end{...} without matching \begin: safely consume group and ignore
      readBracedGroup(st);
      return '';
    }

    // Flexible paired delimiters: \left ... \right
    if (cmd === 'left') {
      const openDelim = readDelimiter(st);
      const openMo =
        openDelim && openDelim.length > 0
          ? `<mo stretchy="true">${escapeXml(openDelim)}</mo>`
          : '';
      const innerParts: string[] = [];
      while (st.pos < st.src.length) {
        if (peekIsRightCommand(st)) {
          break;
        }
        const before = st.pos;
        const part = parseNextScriptedAtom(st);
        if (part) innerParts.push(part);
        if (st.pos === before) break;
      }
      const closeMo = peekIsRightCommand(st) ? consumeRightDelimiter(st) : '';
      return `<mrow>${openMo}${innerParts.join('')}${closeMo}</mrow>`;
    }
    if (cmd === 'right') {
      const delim = readDelimiter(st);
      if (!delim) return '';
      return `<mo stretchy="true">${escapeXml(delim)}</mo>`;
    }

    // Fractions & Binomials
    if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
      const num = readBracedGroup(st);
      const den = readBracedGroup(st);
      return `<mfrac><mrow>${parseSequenceToMathML(num, st.depth + 1)}</mrow><mrow>${parseSequenceToMathML(den, st.depth + 1)}</mrow></mfrac>`;
    }
    if (cmd === 'binom' || cmd === 'dbinom' || cmd === 'tbinom') {
      const top = readBracedGroup(st);
      const bot = readBracedGroup(st);
      return `<mrow><mo stretchy="true">(</mo><mfrac linethickness="0"><mrow>${parseSequenceToMathML(top, st.depth + 1)}</mrow><mrow>${parseSequenceToMathML(bot, st.depth + 1)}</mrow></mfrac><mo stretchy="true">)</mo></mrow>`;
    }

    // Roots
    if (cmd === 'sqrt') {
      const rootIdx = readOptionalBracket(st);
      const body = readBracedGroup(st);
      if (rootIdx) {
        return `<mroot><mrow>${parseSequenceToMathML(body, st.depth + 1)}</mrow><mrow>${parseSequenceToMathML(rootIdx, st.depth + 1)}</mrow></mroot>`;
      }
      return `<msqrt><mrow>${parseSequenceToMathML(body, st.depth + 1)}</mrow></msqrt>`;
    }

    // Typography, Blackboard Bold & Calligraphic
    if (cmd === 'text') {
      const body = readBracedGroup(st);
      return `<mtext>${escapeXml(body)}</mtext>`;
    }
    if (cmd === 'mathrm') {
      const body = readBracedGroup(st);
      if (/^[a-zA-Z0-9\s]+$/.test(body)) {
        return `<mi mathvariant="normal">${escapeXml(body)}</mi>`;
      }
      return `<mrow mathvariant="normal">${parseSequenceToMathML(body, st.depth + 1)}</mrow>`;
    }
    if (cmd === 'mathbf' || cmd === 'boldsymbol') {
      const body = readBracedGroup(st);
      return `<mrow mathvariant="bold">${parseSequenceToMathML(body, st.depth + 1)}</mrow>`;
    }
    if (cmd === 'mathit') {
      const body = readBracedGroup(st);
      return `<mrow mathvariant="italic">${parseSequenceToMathML(body, st.depth + 1)}</mrow>`;
    }
    if (cmd === 'mathcal') {
      const body = readBracedGroup(st);
      const mapped = body
        .split('')
        .map((c) => CALLIGRAPHIC_MAP[c] || c)
        .join('');
      return `<mi>${escapeXml(mapped)}</mi>`;
    }
    if (cmd === 'operatorname') {
      const body = readBracedGroup(st);
      return `<mo lspace="0.1667em" rspace="0.1667em">${escapeXml(body)}</mo>`;
    }
    if (cmd === 'mathbb') {
      const body = readBracedGroup(st);
      const mapped = body
        .split('')
        .map((c) => BLACKBOARD_MAP[c] || c)
        .join('');
      return `<mi>${escapeXml(mapped)}</mi>`;
    }

    // Safe color command (\color{color}{content} and \textcolor{color}{content})
    if (cmd === 'color' || cmd === 'textcolor') {
      const rawColor = readBracedGroup(st);
      const body = readBracedGroup(st);
      const safeColor = sanitizeCssColor(rawColor);
      const inner = parseSequenceToMathML(body, st.depth + 1);
      if (safeColor) {
        return `<mstyle mathcolor="${safeColor}" style="color:${safeColor}"><mrow>${inner}</mrow></mstyle>`;
      }
      return `<mrow>${inner}</mrow>`;
    }

    // Accents & Decorations
    if (
      cmd === 'hat' ||
      cmd === 'bar' ||
      cmd === 'vec' ||
      cmd === 'tilde' ||
      cmd === 'dot' ||
      cmd === 'ddot'
    ) {
      const body = readBracedGroup(st);
      const accentMap: Record<string, string> = {
        hat: '^',
        bar: '¯',
        vec: '→',
        tilde: '~',
        dot: '˙',
        ddot: '¨'
      };
      return `<mover accent="true"><mrow>${parseSequenceToMathML(body, st.depth + 1)}</mrow><mo>${accentMap[cmd]}</mo></mover>`;
    }
    if (cmd === 'overline') {
      const body = readBracedGroup(st);
      return `<mover accent="false"><mrow>${parseSequenceToMathML(body, st.depth + 1)}</mrow><mo stretchy="true">¯</mo></mover>`;
    }
    if (cmd === 'underline') {
      const body = readBracedGroup(st);
      return `<munder accentunder="false"><mrow>${parseSequenceToMathML(body, st.depth + 1)}</mrow><mo stretchy="true">_</mo></munder>`;
    }
    if (cmd === 'overbrace') {
      const body = readBracedGroup(st);
      const braced = `<mover><mrow>${parseSequenceToMathML(body, st.depth + 1)}</mrow><mo stretchy="true">⏞</mo></mover>`;
      skipSpaces(st);
      if (st.src[st.pos] === '^') {
        st.pos++;
        const label = readBracedGroup(st);
        return `<mover>${braced}<mrow>${parseSequenceToMathML(label, st.depth + 1)}</mrow></mover>`;
      }
      return braced;
    }
    if (cmd === 'underbrace') {
      const body = readBracedGroup(st);
      const braced = `<munder><mrow>${parseSequenceToMathML(body, st.depth + 1)}</mrow><mo stretchy="true">⏟</mo></munder>`;
      skipSpaces(st);
      if (st.src[st.pos] === '_') {
        st.pos++;
        const label = readBracedGroup(st);
        return `<munder>${braced}<mrow>${parseSequenceToMathML(label, st.depth + 1)}</mrow></munder>`;
      }
      return braced;
    }
    if (cmd === 'xrightarrow' || cmd === 'xleftarrow') {
      const below = readOptionalBracket(st);
      const above = readBracedGroup(st);
      const arrow = cmd === 'xrightarrow' ? '→' : '←';
      if (below !== null) {
        return `<munderover><mo stretchy="true">${arrow}</mo><mrow>${parseSequenceToMathML(below, st.depth + 1)}</mrow><mrow>${parseSequenceToMathML(above, st.depth + 1)}</mrow></munderover>`;
      }
      return `<mover><mo stretchy="true">${arrow}</mo><mrow>${parseSequenceToMathML(above, st.depth + 1)}</mrow></mover>`;
    }
    if (cmd === 'stackrel') {
      const top = readBracedGroup(st);
      const base = readBracedGroup(st);
      return `<mover><mrow>${parseSequenceToMathML(base, st.depth + 1)}</mrow><mrow>${parseSequenceToMathML(top, st.depth + 1)}</mrow></mover>`;
    }

    if (SYMBOL_MAP[cmd]) {
      const sym = SYMBOL_MAP[cmd];
      const isIdent = /^[α-ωΑ-Ωϑϖϱςℏℓℵℜℑ℘]$/.test(sym);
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

  // Prime shorthand (')
  if (ch === "'") {
    st.pos++;
    return '<mo>′</mo>';
  }

  // Operators & punctuation
  st.pos++;
  return `<mo>${escapeXml(ch)}</mo>`;
}

function parseNextScriptedAtom(st: ParserState): string {
  skipSpaces(st);
  if (st.pos >= st.src.length) return '';
  let base = parseAtomToMathML(st);
  if (!base) return '';

  // Handle optional subscript & superscript in either order
  let sub: string | null = null;
  let sup: string | null = null;
  for (let k = 0; k < 2; k++) {
    skipSpaces(st);
    if (st.src[st.pos] === '_' && sub === null) {
      st.pos++;
      sub = parseSequenceToMathML(readBracedGroup(st), st.depth + 1);
    } else if (st.src[st.pos] === '^' && sup === null) {
      st.pos++;
      sup = parseSequenceToMathML(readBracedGroup(st), st.depth + 1);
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

  return base;
}

function parseSequenceToMathML(src: string, depth = 0): string {
  const st: ParserState = { src, pos: 0, depth };
  const parts: string[] = [];

  while (st.pos < st.src.length) {
    skipSpaces(st);
    if (st.pos >= st.src.length) break;
    const before = st.pos;
    const atom = parseNextScriptedAtom(st);
    if (atom) parts.push(atom);
    if (st.pos === before) {
      // Defensive forward progress guard
      st.pos++;
    }
  }

  return parts.join('');
}

export interface LatexValidationResult {
  valid: boolean;
  warnings: string[];
}

/**
 * Validates a LaTeX expression for common structural syntax issues:
 * - Unbalanced `{` and `}` braces
 * - Unmatched or mismatched `\begin{...}` / `\end{...}` environments
 * - Unmatched `\left` / `\right` delimiters
 */
export function validateLatex(src: string): LatexValidationResult {
  const input = String(src ?? '');
  const warnings: string[] = [];
  let braceDepth = 0;
  let leftDepth = 0;
  const envStack: string[] = [];

  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (ch === '\\') {
      if (i + 1 >= input.length) break;
      if (!/[a-zA-Z]/.test(input[i + 1])) {
        // Escaped punctuation such as \{, \}, \\, \|
        i += 2;
        continue;
      }
      const start = i + 1;
      let p = start;
      while (p < input.length && /[a-zA-Z]/.test(input[p])) p++;
      const cmd = input.slice(start, p);
      i = p;

      if (cmd === 'begin' || cmd === 'end') {
        const probe: ParserState = { src: input, pos: i, depth: 0 };
        skipSpaces(probe);
        if (probe.src[probe.pos] === '{') {
          const envName = readBracedGroup(probe).trim();
          i = probe.pos;
          if (cmd === 'begin') {
            envStack.push(envName);
          } else if (envStack.length === 0) {
            warnings.push(`Unmatched \\end{${envName}} without opening \\begin{${envName}}`);
          } else {
            const expected = envStack[envStack.length - 1];
            if (expected === envName) {
              envStack.pop();
            } else {
              warnings.push(
                `Mismatched environment: expected \\end{${expected}} but found \\end{${envName}}`
              );
              const idx = envStack.lastIndexOf(envName);
              if (idx !== -1) envStack.splice(idx, 1);
            }
          }
        } else {
          warnings.push(`Missing environment name after \\${cmd}`);
        }
      } else if (cmd === 'left') {
        leftDepth++;
        const probe: ParserState = { src: input, pos: i, depth: 0 };
        const delim = readDelimiter(probe);
        if (delim === null) {
          warnings.push('Missing delimiter after \\left');
        } else {
          i = probe.pos;
        }
      } else if (cmd === 'right') {
        if (leftDepth === 0) {
          warnings.push('Unmatched \\right without preceding \\left');
        } else {
          leftDepth--;
        }
        const probe: ParserState = { src: input, pos: i, depth: 0 };
        const delim = readDelimiter(probe);
        if (delim === null) {
          warnings.push('Missing delimiter after \\right');
        } else {
          i = probe.pos;
        }
      }
      continue;
    }

    if (ch === '{') {
      braceDepth++;
    } else if (ch === '}') {
      if (braceDepth === 0) {
        warnings.push('Unmatched closing brace "}"');
      } else {
        braceDepth--;
      }
    }
    i++;
  }

  if (braceDepth > 0) {
    warnings.push(`Unclosed opening brace "{" (${braceDepth} unclosed)`);
  }
  if (leftDepth > 0) {
    warnings.push(`Unclosed \\left (${leftDepth} missing \\right)`);
  }
  for (let k = envStack.length - 1; k >= 0; k--) {
    warnings.push(`Unclosed environment \\begin{${envStack[k]}}`);
  }

  return {
    valid: warnings.length === 0,
    warnings
  };
}

/**
 * Compiles a LaTeX math string into clean native MathML markup (supported natively
 * by Chromium / Electron / Safari / Firefox with zero external font files or CDNs).
 * Never throws and never injects raw HTML/script.
 */
export function renderLatexToMathML(latex: string, displayMode = true): string {
  const clean = String(latex ?? '').trim();
  if (!clean) return '';
  try {
    const inner = parseSequenceToMathML(clean, 0);
    return `<math xmlns="http://www.w3.org/1998/Math/MathML" display="${
      displayMode ? 'block' : 'inline'
    }"><mrow>${inner}</mrow></math>`;
  } catch {
    return `<math xmlns="http://www.w3.org/1998/Math/MathML" display="${
      displayMode ? 'block' : 'inline'
    }"><mtext>${escapeXml(clean)}</mtext></math>`;
  }
}

/**
 * Produces a readable Unicode mathematical fallback string for plain-text or SVG contexts.
 */
export function renderLatexToUnicode(latex: string): string {
  let out = String(latex ?? '').trim();
  out = out.replace(/\\begin\{[a-zA-Z*]+\}/g, '');
  out = out.replace(/\\end\{[a-zA-Z*]+\}/g, '');
  out = out.replace(/\\\\/g, '; ');
  out = out.replace(/&/g, ' ');
  out = out.replace(/\\(?:d|t)?frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)');
  out = out.replace(/\\(?:d|t)?binom\{([^{}]+)\}\{([^{}]+)\}/g, 'C($1,$2)');
  out = out.replace(/\\sqrt\{([^{}]+)\}/g, '√($1)');
  out = out.replace(/\\(?:text|mathrm|operatorname|mathbf|mathit|boldsymbol)\{([^{}]+)\}/g, '$1');
  out = out.replace(/\\(?:text)?color\{[^{}]+\}\{([^{}]+)\}/g, '$1');
  out = out.replace(/\\mathbb\{([^{}]+)\}/g, (_, body: string) =>
    body
      .split('')
      .map((c) => BLACKBOARD_MAP[c] || c)
      .join('')
  );
  out = out.replace(/\\mathcal\{([^{}]+)\}/g, (_, body: string) =>
    body
      .split('')
      .map((c) => CALLIGRAPHIC_MAP[c] || c)
      .join('')
  );
  out = out.replace(/\\(?:left|right)\s*\.?/g, '');
  out = out.replace(/\\([a-zA-Z]+)/g, (_, cmd: string) => SYMBOL_MAP[cmd] || cmd);
  out = out.replace(/\\([{}|])/g, (_, ch: string) => (ch === '|' ? '‖' : ch));
  out = out.replace(/[{}]/g, '');
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Estimates visual bounding box size (px) of a rendered LaTeX equation block inside a topic node.
 */
export function estimateLatexBox(latex: string, fontSize = 14): { width: number; height: number } {
  const clean = String(latex ?? '').trim();
  if (!clean) return { width: 0, height: 0 };
  const hasFraction = /\\(d|t)?(frac|binom)\b/.test(clean);
  const hasBigOp = /\\(sum|int|prod|iint|iiint|oint|bigcup|bigcap)\b/.test(clean);
  const hasEnv = /\\begin\{[a-zA-Z*]+\}/.test(clean);
  const envRows = hasEnv ? Math.max(2, (clean.match(/\\\\/g) || []).length + 1) : 1;

  const plain = renderLatexToUnicode(clean);
  const charUnits = Math.max(4, plain.length * 0.62);
  const width = Math.min(340, Math.max(58, Math.ceil(charUnits * fontSize + 20)));
  const baseHeight = hasFraction
    ? Math.ceil(fontSize * 2.85)
    : hasBigOp
      ? Math.ceil(fontSize * 2.3)
      : Math.ceil(fontSize * 1.9);
  const height = hasEnv ? Math.max(baseHeight, Math.ceil(envRows * fontSize * 1.65 + 12)) : baseHeight;
  return { width, height };
}

export const EQUATION_PRESETS: Array<{ label: string; latex: string }> = [
  { label: '质能方程', latex: 'E = mc^2' },
  { label: '求根公式', latex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}' },
  { label: '欧拉公式', latex: 'e^{i\\pi} + 1 = 0' },
  { label: '求和公式', latex: '\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}' },
  { label: '高斯积分', latex: '\\int_{-\\infty}^{\\infty} e^{-x^2} \\, \\mathrm{d}x = \\sqrt{\\pi}' },
  { label: '正态分布', latex: 'f(x) = \\frac{1}{\\sigma\\sqrt{2\\pi}} e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}' },
  { label: '余弦相似度', latex: '\\cos(\\theta) = \\frac{\\vec{A} \\cdot \\vec{B}}{\\|\\vec{A}\\|\\|\\vec{B}\\|}' },
  { label: '贝叶斯定理', latex: 'P(A \\mid B) = \\frac{P(B \\mid A)P(A)}{P(B)}' },
  { label: '矩阵 (Matrix)', latex: 'A = \\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}' },
  { label: '分段函数 (Cases)', latex: '|x| = \\begin{cases} x, & x \\ge 0 \\\\ -x, & x < 0 \\end{cases}' },
  { label: '泰勒展开 (Taylor)', latex: 'e^x = \\sum_{n=0}^{\\infty} \\frac{x^n}{n!} = 1 + x + \\frac{x^2}{2!} + \\cdots' },
  { label: '二项式定理', latex: '(a + b)^n = \\sum_{k=0}^{n} \\binom{n}{k} a^{n-k} b^k' }
];
