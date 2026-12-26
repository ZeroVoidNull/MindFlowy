export interface PdfTextExtractOptions {
  inflate?: (data: Uint8Array) => Promise<Uint8Array> | Uint8Array;
  maxChars?: number;
}

export interface PdfTextExtractResult {
  text: string;
  pageCount: number;
  isLikelyScanned: boolean;
}

type PdfToken =
  | { kind: 'literal'; bytes: Uint8Array }
  | { kind: 'hex'; hex: string }
  | { kind: 'array'; items: PdfToken[] }
  | { kind: 'number'; value: number }
  | { kind: 'name'; value: string }
  | { kind: 'op'; value: string };

const WIN_ANSI_EXTRA: Record<number, string> = {
  0x80: '\u20AC',
  0x82: '\u201A',
  0x83: '\u0192',
  0x84: '\u201E',
  0x85: '\u2026',
  0x86: '\u2020',
  0x87: '\u2021',
  0x88: '\u02C6',
  0x89: '\u2030',
  0x8a: '\u0160',
  0x8b: '\u2039',
  0x8c: '\u0152',
  0x8e: '\u017D',
  0x91: '\u2018',
  0x92: '\u2019',
  0x93: '\u201C',
  0x94: '\u201D',
  0x95: '\u2022',
  0x96: '\u2013',
  0x97: '\u2014',
  0x98: '\u02DC',
  0x99: '\u2122',
  0x9a: '\u0161',
  0x9b: '\u203A',
  0x9c: '\u0153',
  0x9e: '\u017E',
  0x9f: '\u0178'
};

function bytesToLatin1(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    let s = '';
    for (let j = 0; j < slice.length; j++) {
      s += String.fromCharCode(slice[j]);
    }
    parts.push(s);
  }
  return parts.join('');
}

function decodeUtf16Be(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const codeUnit = (bytes[i] << 8) | bytes[i + 1];
    out += String.fromCharCode(codeUnit);
  }
  return out;
}

function decodeByteString(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return decodeUtf16Be(bytes.subarray(2));
  }
  // Check if valid UTF-8 with non-ASCII sequences
  let hasHighByte = false;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] >= 0x80) {
      hasHighByte = true;
      break;
    }
  }
  if (hasHighByte && typeof TextDecoder === 'function') {
    try {
      const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return utf8;
    } catch {
      // Fall through to WinAnsi / Latin-1
    }
  }
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b >= 0x80 && b <= 0x9f && WIN_ANSI_EXTRA[b]) {
      out += WIN_ANSI_EXTRA[b];
    } else {
      out += String.fromCharCode(b);
    }
  }
  return out;
}

function hexToBytes(hexRaw: string): Uint8Array {
  const clean = hexRaw.replace(/\s+/g, '');
  if (!clean) return new Uint8Array(0);
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const out = new Uint8Array(padded.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = parseInt(padded.slice(i * 2, i * 2 + 2), 16);
    out[i] = Number.isNaN(byte) ? 0 : byte;
  }
  return out;
}

function decodeHexUnicode(hexRaw: string): string {
  const bytes = hexToBytes(hexRaw);
  if (bytes.length === 0) return '';
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return decodeUtf16Be(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes.length % 2 === 0) {
    return decodeUtf16Be(bytes);
  }
  return decodeByteString(bytes);
}

function parseToUnicodeCMap(text: string, targetMap: Map<string, string>): void {
  // Parse beginbfchar ... endbfchar
  const bfcharRe = /beginbfchar([\s\S]*?)endbfchar/g;
  let m: RegExpExecArray | null;
  while ((m = bfcharRe.exec(text)) !== null) {
    const pairRe = /<([0-9A-Fa-f\s]+)>\s*<([0-9A-Fa-f\s]+)>/g;
    let pm: RegExpExecArray | null;
    while ((pm = pairRe.exec(m[1])) !== null) {
      const src = pm[1].replace(/\s+/g, '').toUpperCase();
      const dst = decodeHexUnicode(pm[2]);
      if (src && dst) {
        targetMap.set(src, dst);
      }
    }
  }

  // Parse beginbfrange ... endbfrange
  const bfrangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = bfrangeRe.exec(text)) !== null) {
    const body = m[1];
    const lineRe =
      /<([0-9A-Fa-f\s]+)>\s*<([0-9A-Fa-f\s]+)>\s*(?:<([0-9A-Fa-f\s]+)>|\[([\s\S]*?)\])/g;
    let lm: RegExpExecArray | null;
    while ((lm = lineRe.exec(body)) !== null) {
      const startHex = lm[1].replace(/\s+/g, '').toUpperCase();
      const endHex = lm[2].replace(/\s+/g, '').toUpperCase();
      const startVal = parseInt(startHex, 16);
      const endVal = parseInt(endHex, 16);
      if (Number.isNaN(startVal) || Number.isNaN(endVal) || endVal < startVal) continue;
      // Guard against huge malicious ranges
      const count = Math.min(endVal - startVal + 1, 2048);
      const keyLen = startHex.length;

      if (lm[3]) {
        const dstStartHex = lm[3].replace(/\s+/g, '').toUpperCase();
        const dstStart = parseInt(dstStartHex, 16);
        if (Number.isNaN(dstStart)) continue;
        for (let offset = 0; offset < count; offset++) {
          const srcKey = (startVal + offset).toString(16).toUpperCase().padStart(keyLen, '0');
          const codePoint = dstStart + offset;
          if (codePoint >= 0 && codePoint <= 0x10ffff) {
            targetMap.set(srcKey, String.fromCodePoint(codePoint));
          }
        }
      } else if (lm[4]) {
        const arrRe = /<([0-9A-Fa-f\s]+)>/g;
        let am: RegExpExecArray | null;
        let offset = 0;
        while ((am = arrRe.exec(lm[4])) !== null && offset < count) {
          const srcKey = (startVal + offset).toString(16).toUpperCase().padStart(keyLen, '0');
          const dst = decodeHexUnicode(am[1]);
          if (dst) targetMap.set(srcKey, dst);
          offset++;
        }
      }
    }
  }
}

function decodeHexStringToken(hexRaw: string, cmap: Map<string, string>): string {
  const clean = hexRaw.replace(/\s+/g, '').toUpperCase();
  if (!clean) return '';
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;

  // Explicit UTF-16BE BOM takes top precedence
  if (padded.startsWith('FEFF') && padded.length >= 4) {
    return decodeUtf16Be(hexToBytes(padded.slice(4)));
  }

  // Try ToUnicode CMap lookup (4-hex-digit / 2-byte codes first, then 2-hex-digit / 1-byte)
  if (cmap.size > 0) {
    if (padded.length % 4 === 0) {
      let matched = 0;
      const total = padded.length / 4;
      let out = '';
      for (let i = 0; i < padded.length; i += 4) {
        const code = padded.slice(i, i + 4);
        const mapped = cmap.get(code);
        if (mapped !== undefined) {
          out += mapped;
          matched++;
        }
      }
      if (matched > 0 && matched >= total * 0.5) {
        return out;
      }
    }
    let matched1 = 0;
    const total1 = padded.length / 2;
    let out1 = '';
    for (let i = 0; i < padded.length; i += 2) {
      const code = padded.slice(i, i + 2);
      const mapped = cmap.get(code);
      if (mapped !== undefined) {
        out1 += mapped;
        matched1++;
      } else {
        out1 += String.fromCharCode(parseInt(code, 16));
      }
    }
    if (matched1 > 0 && matched1 >= total1 * 0.5) {
      return out1;
    }
  }

  const bytes = hexToBytes(padded);
  // Heuristic: UTF-16BE without BOM when even length >= 2 and every high byte is 0x00
  if (bytes.length >= 2 && bytes.length % 2 === 0) {
    let allZeroHigh = true;
    for (let i = 0; i < bytes.length; i += 2) {
      if (bytes[i] !== 0x00) {
        allZeroHigh = false;
        break;
      }
    }
    if (allZeroHigh) {
      return decodeUtf16Be(bytes);
    }
  }

  return decodeByteString(bytes);
}

function isPdfWhitespace(code: number): boolean {
  return (
    code === 0x00 ||
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0c ||
    code === 0x0d ||
    code === 0x20
  );
}

function isPdfDelimiter(code: number): boolean {
  return (
    code === 0x28 || // (
    code === 0x29 || // )
    code === 0x3c || // <
    code === 0x3e || // >
    code === 0x5b || // [
    code === 0x5d || // ]
    code === 0x7b || // {
    code === 0x7d || // }
    code === 0x2f || // /
    code === 0x25 // %
  );
}

function parseLiteralString(src: string, startIndex: number): { bytes: Uint8Array; nextIndex: number } {
  // startIndex points at '('
  const out: number[] = [];
  let i = startIndex + 1;
  let depth = 1;

  while (i < src.length && depth > 0) {
    const ch = src.charCodeAt(i);
    if (ch === 0x5c) {
      // Backslash escape
      i++;
      if (i >= src.length) break;
      const esc = src.charCodeAt(i);
      if (esc === 0x0d) {
        // \<CR> or \<CR><LF> line continuation
        if (i + 1 < src.length && src.charCodeAt(i + 1) === 0x0a) i++;
        i++;
        continue;
      }
      if (esc === 0x0a) {
        // \<LF> line continuation
        i++;
        continue;
      }
      if (esc >= 0x30 && esc <= 0x37) {
        // Octal \ddd (1-3 digits)
        let oct = String.fromCharCode(esc);
        if (i + 1 < src.length) {
          const c1 = src.charCodeAt(i + 1);
          if (c1 >= 0x30 && c1 <= 0x37) {
            oct += String.fromCharCode(c1);
            i++;
            if (i + 1 < src.length) {
              const c2 = src.charCodeAt(i + 1);
              if (c2 >= 0x30 && c2 <= 0x37) {
                oct += String.fromCharCode(c2);
                i++;
              }
            }
          }
        }
        out.push(parseInt(oct, 8) & 0xff);
        i++;
        continue;
      }
      switch (esc) {
        case 0x6e: // n
          out.push(0x0a);
          break;
        case 0x72: // r
          out.push(0x0d);
          break;
        case 0x74: // t
          out.push(0x09);
          break;
        case 0x62: // b
          out.push(0x08);
          break;
        case 0x66: // f
          out.push(0x0c);
          break;
        case 0x28: // (
        case 0x29: // )
        case 0x5c: // \
          out.push(esc);
          break;
        default:
          out.push(esc);
          break;
      }
      i++;
      continue;
    }
    if (ch === 0x28) {
      depth++;
      out.push(ch);
      i++;
      continue;
    }
    if (ch === 0x29) {
      depth--;
      if (depth > 0) {
        out.push(ch);
      }
      i++;
      continue;
    }
    // Unescaped CR or CRLF inside literal string normalizes to LF per PDF spec
    if (ch === 0x0d) {
      if (i + 1 < src.length && src.charCodeAt(i + 1) === 0x0a) i++;
      out.push(0x0a);
      i++;
      continue;
    }
    out.push(ch & 0xff);
    i++;
  }

  return { bytes: new Uint8Array(out), nextIndex: i };
}

function tokenizeContentStream(src: string): PdfToken[] {
  const tokens: PdfToken[] = [];
  let i = 0;

  const readToken = (): PdfToken | null => {
    while (i < src.length) {
      const code = src.charCodeAt(i);
      if (isPdfWhitespace(code)) {
        i++;
        continue;
      }
      if (code === 0x25) {
        // Comment until EOL
        while (i < src.length && src.charCodeAt(i) !== 0x0a && src.charCodeAt(i) !== 0x0d) {
          i++;
        }
        continue;
      }
      break;
    }
    if (i >= src.length) return null;

    const code = src.charCodeAt(i);

    if (code === 0x28) {
      // Literal string
      const res = parseLiteralString(src, i);
      i = res.nextIndex;
      return { kind: 'literal', bytes: res.bytes };
    }

    if (code === 0x3c) {
      if (i + 1 < src.length && src.charCodeAt(i + 1) === 0x3c) {
        // Dictionary start << — skip until matching >>
        i += 2;
        let dictDepth = 1;
        while (i < src.length && dictDepth > 0) {
          const c = src.charCodeAt(i);
          if (c === 0x28) {
            i = parseLiteralString(src, i).nextIndex;
          } else if (c === 0x3c && i + 1 < src.length && src.charCodeAt(i + 1) === 0x3c) {
            dictDepth++;
            i += 2;
          } else if (c === 0x3e && i + 1 < src.length && src.charCodeAt(i + 1) === 0x3e) {
            dictDepth--;
            i += 2;
          } else {
            i++;
          }
        }
        return { kind: 'op', value: '<<>>' };
      }
      // Hex string <...>
      i++;
      const start = i;
      while (i < src.length && src.charCodeAt(i) !== 0x3e) {
        i++;
      }
      const hex = src.slice(start, i);
      if (i < src.length && src.charCodeAt(i) === 0x3e) i++;
      return { kind: 'hex', hex };
    }

    if (code === 0x5b) {
      // Array [...]
      i++;
      const items: PdfToken[] = [];
      while (i < src.length) {
        while (i < src.length && isPdfWhitespace(src.charCodeAt(i))) i++;
        if (i >= src.length) break;
        if (src.charCodeAt(i) === 0x5d) {
          i++;
          break;
        }
        const item = readToken();
        if (!item) break;
        items.push(item);
      }
      return { kind: 'array', items };
    }

    if (code === 0x2f) {
      // Name /Foo
      i++;
      const start = i;
      while (i < src.length) {
        const c = src.charCodeAt(i);
        if (isPdfWhitespace(c) || isPdfDelimiter(c)) break;
        i++;
      }
      return { kind: 'name', value: src.slice(start, i) };
    }

    if (code === 0x5d || code === 0x3e || code === 0x29 || code === 0x7b || code === 0x7d) {
      i++;
      return { kind: 'op', value: String.fromCharCode(code) };
    }

    // Number or operator keyword
    const start = i;
    while (i < src.length) {
      const c = src.charCodeAt(i);
      if (isPdfWhitespace(c) || isPdfDelimiter(c)) break;
      i++;
    }
    const word = src.slice(start, i);
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      return { kind: 'number', value: Number(word) };
    }
    return { kind: 'op', value: word };
  };

  while (i < src.length) {
    const tok = readToken();
    if (!tok) break;
    tokens.push(tok);
  }
  return tokens;
}

function decodeTokenText(tok: PdfToken, cmap: Map<string, string>): string {
  if (tok.kind === 'literal') {
    return decodeByteString(tok.bytes);
  }
  if (tok.kind === 'hex') {
    return decodeHexStringToken(tok.hex, cmap);
  }
  return '';
}

function extractTextFromContentStream(content: string, cmap: Map<string, string>): string {
  // Fast skip if no BT operator exists
  if (!content.includes('BT')) return '';

  const tokens = tokenizeContentStream(content);
  const parts: string[] = [];
  let inText = false;
  let operands: PdfToken[] = [];
  let lastTmX: number | null = null;
  let lastTmY: number | null = null;

  const appendText = (s: string) => {
    if (s) parts.push(s);
  };

  const endsWithSpaceOrNewline = (): boolean => {
    if (parts.length === 0) return true;
    const last = parts[parts.length - 1];
    return /\s$/.test(last);
  };

  for (const tok of tokens) {
    if (tok.kind !== 'op') {
      if (inText) {
        operands.push(tok);
      }
      continue;
    }

    const op = tok.value;
    if (op === 'BT') {
      inText = true;
      operands = [];
      lastTmX = null;
      lastTmY = null;
      continue;
    }
    if (op === 'ET') {
      if (inText && parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
        parts.push('\n');
      }
      inText = false;
      operands = [];
      lastTmX = null;
      lastTmY = null;
      continue;
    }

    if (!inText) {
      continue;
    }

    switch (op) {
      case 'Tj': {
        const strTok = operands[operands.length - 1];
        if (strTok) {
          appendText(decodeTokenText(strTok, cmap));
        }
        break;
      }
      case "'": {
        const strTok = operands[operands.length - 1];
        if (parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
          parts.push('\n');
        }
        if (strTok) {
          appendText(decodeTokenText(strTok, cmap));
        }
        break;
      }
      case '"': {
        const strTok = operands[operands.length - 1];
        if (parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
          parts.push('\n');
        }
        if (strTok) {
          appendText(decodeTokenText(strTok, cmap));
        }
        break;
      }
      case 'TJ': {
        const arrTok = operands[operands.length - 1];
        if (arrTok && arrTok.kind === 'array') {
          for (const item of arrTok.items) {
            if (item.kind === 'literal' || item.kind === 'hex') {
              appendText(decodeTokenText(item, cmap));
            } else if (item.kind === 'number') {
              // Negative kerning adjustment larger than ~120/1000 em typically represents a word space
              if (item.value <= -120 && !endsWithSpaceOrNewline()) {
                parts.push(' ');
              }
            }
          }
        }
        break;
      }
      case 'T*': {
        if (parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
          parts.push('\n');
        }
        break;
      }
      case 'Td':
      case 'TD': {
        if (operands.length >= 2) {
          const tx = operands[operands.length - 2];
          const ty = operands[operands.length - 1];
          const tyVal = ty.kind === 'number' ? ty.value : 0;
          const txVal = tx.kind === 'number' ? tx.value : 0;
          if (Math.abs(tyVal) > 0.5) {
            if (parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
              parts.push('\n');
            }
          } else if (Math.abs(txVal) > 1 && !endsWithSpaceOrNewline()) {
            parts.push(' ');
          }
        }
        break;
      }
      case 'Tm': {
        if (operands.length >= 6) {
          const eTok = operands[operands.length - 2];
          const fTok = operands[operands.length - 1];
          const eVal = eTok.kind === 'number' ? eTok.value : null;
          const fVal = fTok.kind === 'number' ? fTok.value : null;
          if (fVal !== null && lastTmY !== null && Math.abs(fVal - lastTmY) > 2) {
            if (parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
              parts.push('\n');
            }
          } else if (
            eVal !== null &&
            lastTmX !== null &&
            Math.abs(eVal - lastTmX) > 2 &&
            !endsWithSpaceOrNewline()
          ) {
            parts.push(' ');
          }
          if (eVal !== null) lastTmX = eVal;
          if (fVal !== null) lastTmY = fVal;
        }
        break;
      }
      default:
        break;
    }

    operands = [];
  }

  return parts.join('');
}

async function webDecompress(
  data: Uint8Array,
  format: 'deflate' | 'deflate-raw'
): Promise<Uint8Array> {
  const DecompressionStreamCtor = (
    globalThis as unknown as {
      DecompressionStream?: new (fmt: string) => {
        writable: WritableStream<Uint8Array>;
        readable: ReadableStream<Uint8Array>;
      };
    }
  ).DecompressionStream;

  if (typeof DecompressionStreamCtor !== 'function') {
    throw new Error('DecompressionStream is not available in this runtime');
  }

  const ds = new DecompressionStreamCtor(format);
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const writePromise = writer
    .write(copy)
    .then(() => writer.close())
    .catch(() => {
      // errors surface on reader side
    });

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  await writePromise;

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function inflateFlateStream(
  rawData: Uint8Array,
  customInflate?: (data: Uint8Array) => Promise<Uint8Array> | Uint8Array
): Promise<Uint8Array | null> {
  // Trim trailing CR/LF candidates if needed
  const candidates: Uint8Array[] = [rawData];
  let trimmedEnd = rawData.length;
  while (trimmedEnd > 0 && (rawData[trimmedEnd - 1] === 0x0a || rawData[trimmedEnd - 1] === 0x0d)) {
    trimmedEnd--;
  }
  if (trimmedEnd < rawData.length && trimmedEnd > 0) {
    candidates.push(rawData.subarray(0, trimmedEnd));
  }

  for (const candidate of candidates) {
    if (customInflate) {
      try {
        return await customInflate(candidate);
      } catch {
        // try next candidate
      }
    } else {
      try {
        return await webDecompress(candidate, 'deflate');
      } catch {
        try {
          return await webDecompress(candidate, 'deflate-raw');
        } catch {
          // try next candidate
        }
      }
    }
  }
  return null;
}

function decodeAsciiHexStream(data: Uint8Array): Uint8Array {
  const str = bytesToLatin1(data);
  const eod = str.indexOf('>');
  const body = eod >= 0 ? str.slice(0, eod) : str;
  return hexToBytes(body.replace(/[^0-9A-Fa-f]/g, ''));
}

function extractPrecedingDictionary(latin1: string, streamKeywordPos: number): string {
  const searchStart = Math.max(0, streamKeywordPos - 2048);
  const windowStr = latin1.slice(searchStart, streamKeywordPos);
  const endIdx = windowStr.lastIndexOf('>>');
  if (endIdx < 0) return '';
  let depth = 0;
  for (let i = endIdx + 1; i >= 1; i--) {
    if (windowStr[i] === '>' && windowStr[i - 1] === '>') {
      depth++;
      i--;
    } else if (windowStr[i] === '<' && windowStr[i - 1] === '<') {
      depth--;
      if (depth === 0) {
        return windowStr.slice(i - 1, endIdx + 2);
      }
      i--;
    }
  }
  return '';
}

function countPdfPages(latin1: string): number {
  const pageMatches = latin1.match(/\/Type\s*\/Page\b(?!s)/g);
  if (pageMatches && pageMatches.length > 0) {
    return pageMatches.length;
  }
  const pagesCountMatch = latin1.match(/\/Type\s*\/Pages\b[\s\S]{0,400}?\/Count\s+(\d+)/);
  if (pagesCountMatch) {
    const n = Number(pagesCountMatch[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const reverseCountMatch = latin1.match(/\/Count\s+(\d+)[\s\S]{0,400}?\/Type\s*\/Pages\b/);
  if (reverseCountMatch) {
    const n = Number(reverseCountMatch[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

function normalizeExtractedText(raw: string, maxChars?: number): string {
  // Remove NUL and non-printable control chars except \n and \t
  let out = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (maxChars && maxChars > 0 && out.length > maxChars) {
    out = out.slice(0, maxChars).trimEnd();
  }
  return out;
}

export async function extractTextFromPdfBytes(
  bytes: Uint8Array,
  opts?: PdfTextExtractOptions
): Promise<PdfTextExtractResult> {
  if (!bytes || bytes.byteLength === 0) {
    return { text: '', pageCount: 0, isLikelyScanned: true };
  }

  const latin1 = bytesToLatin1(bytes);
  const headerSlice = latin1.slice(0, 1024);
  if (!headerSlice.includes('%PDF-')) {
    return { text: '', pageCount: 0, isLikelyScanned: true };
  }

  let pageCount = countPdfPages(latin1);
  const decodedStreams: string[] = [];
  const cmap = new Map<string, string>();

  // Locate all stream ... endstream blocks
  const streamRe = /stream(?:\r\n|\n|\r)/g;
  let match: RegExpExecArray | null;
  while ((match = streamRe.exec(latin1)) !== null) {
    // Ensure "stream" is not part of "endstream" or another identifier
    const beforeChar = match.index > 0 ? latin1.charCodeAt(match.index - 1) : 0x20;
    if (
      (beforeChar >= 0x41 && beforeChar <= 0x5a) ||
      (beforeChar >= 0x61 && beforeChar <= 0x7a) ||
      (beforeChar >= 0x30 && beforeChar <= 0x39)
    ) {
      continue;
    }

    const dict = extractPrecedingDictionary(latin1, match.index);
    const dataStart = match.index + match[0].length;

    // Determine stream end using direct /Length if accurate, otherwise locate `endstream`
    let dataEnd = -1;
    const lengthMatch = dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
    if (lengthMatch) {
      const declaredLen = Number(lengthMatch[1]);
      const candidateEnd = dataStart + declaredLen;
      if (candidateEnd <= bytes.length) {
        const afterSlice = latin1.slice(candidateEnd, candidateEnd + 32);
        if (/^\s*endstream/.test(afterSlice)) {
          dataEnd = candidateEnd;
        }
      }
    }

    if (dataEnd < 0) {
      const endPos = latin1.indexOf('endstream', dataStart);
      if (endPos < 0) break;
      dataEnd = endPos;
      if (dataEnd > dataStart && bytes[dataEnd - 1] === 0x0a) dataEnd--;
      if (dataEnd > dataStart && bytes[dataEnd - 1] === 0x0d) dataEnd--;
    }

    // Advance regex cursor past this stream's endstream
    const nextCursor = latin1.indexOf('endstream', dataEnd);
    streamRe.lastIndex = nextCursor >= 0 ? nextCursor + 'endstream'.length : bytes.length;

    // Skip non-text binary streams (images, fonts, metadata)
    if (
      /\/Subtype\s*\/Image\b/.test(dict) ||
      /\/(?:DCTDecode|JPXDecode|JBIG2Decode|CCITTFaxDecode)\b/.test(dict)
    ) {
      continue;
    }

    let streamBytes: Uint8Array | null = bytes.subarray(dataStart, dataEnd);

    if (/\/ASCIIHexDecode\b/.test(dict)) {
      streamBytes = decodeAsciiHexStream(streamBytes);
    }

    if (/\/FlateDecode\b|\/Fl\b/.test(dict)) {
      streamBytes = await inflateFlateStream(streamBytes, opts?.inflate);
    }

    if (!streamBytes || streamBytes.length === 0) continue;

    const decodedText = bytesToLatin1(streamBytes);
    if (decodedText.includes('beginbfchar') || decodedText.includes('beginbfrange')) {
      parseToUnicodeCMap(decodedText, cmap);
    }
    if (decodedText.includes('BT')) {
      decodedStreams.push(decodedText);
    }
  }

  // Fallback: check for inline uncompressed BT...ET outside streams (rare/malformed PDFs)
  if (decodedStreams.length === 0 && latin1.includes('BT') && latin1.includes('ET')) {
    decodedStreams.push(latin1);
  }

  const extractedChunks: string[] = [];
  for (const streamText of decodedStreams) {
    const chunk = extractTextFromContentStream(streamText, cmap);
    if (chunk.trim()) {
      extractedChunks.push(chunk);
    }
  }

  const text = normalizeExtractedText(extractedChunks.join('\n'), opts?.maxChars);
  if (pageCount === 0 && (text.length > 0 || decodedStreams.length > 0)) {
    pageCount = 1;
  }

  const meaningfulChars = text.replace(/\s+/g, '').length;
  const isLikelyScanned =
    meaningfulChars === 0 ||
    meaningfulChars < 10 ||
    (pageCount >= 2 && meaningfulChars < pageCount * 10);

  return {
    text,
    pageCount,
    isLikelyScanned
  };
}
