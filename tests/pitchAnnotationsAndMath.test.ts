import { describe, expect, it } from 'vitest';
import {
  EQUATION_PRESETS,
  estimateLatexBox,
  renderLatexToMathML,
  renderLatexToUnicode,
  validateLatex
} from '../src/core/math/latexRenderer';
import {
  PITCH_INK_SWATCHES,
  PITCH_VIEWBOX_SIZE,
  addStroke,
  buildArrowHeadPath,
  canRedoSlide,
  canUndoSlide,
  clearAll,
  clearSlide,
  createSlideAnnotationStore,
  eraseAtPoint,
  getRectBounds,
  getSlideStrokes,
  isPointNearStroke,
  normalizeAnnotationPoint,
  pointsToSmoothSvgPath,
  redoStroke,
  undoStroke,
  type PitchStroke
} from '../src/core/pitch/annotations';

describe('Offline Native Math Engine (LaTeX -> MathML)', () => {
  it('renders matrix environments (matrix, pmatrix, bmatrix, Bmatrix, vmatrix, Vmatrix) with matching stretched delimiters', () => {
    const pmat = renderLatexToMathML('\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}');
    expect(pmat).toContain('<mtable>');
    expect(pmat).toContain('<mtr>');
    expect(pmat).toContain('<mtd>');
    expect(pmat).toContain('<mo stretchy="true">(</mo>');
    expect(pmat).toContain('<mo stretchy="true">)</mo>');

    const bmat = renderLatexToMathML('\\begin{bmatrix} 1 & 0 \\\\ 0 & 1 \\end{bmatrix}');
    expect(bmat).toContain('<mtable>');
    expect(bmat).toContain('<mo stretchy="true">[</mo>');
    expect(bmat).toContain('<mo stretchy="true">]</mo>');

    const braceMat = renderLatexToMathML('\\begin{Bmatrix} x \\\\ y \\end{Bmatrix}');
    expect(braceMat).toContain('<mo stretchy="true">{</mo>');
    expect(braceMat).toContain('<mo stretchy="true">}</mo>');

    const vmat = renderLatexToMathML('\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix}');
    expect(vmat).toContain('<mo stretchy="true">|</mo>');

    const normMat = renderLatexToMathML('\\begin{Vmatrix} u \\\\ v \\end{Vmatrix}');
    expect(normMat).toContain('<mo stretchy="true">‖</mo>');

    const plainMat = renderLatexToMathML('\\begin{matrix} 1 & 2 \\\\ 3 & 4 \\end{matrix}');
    expect(plainMat).toContain('<mtable>');
    expect(plainMat).not.toContain('stretchy="true"');
  });

  it('renders cases, aligned, align, and gather multi-line environments', () => {
    const casesMl = renderLatexToMathML(
      'f(x) = \\begin{cases} x^2, & x \\ge 0 \\\\ -x, & x < 0 \\end{cases}'
    );
    expect(casesMl).toContain('<mo stretchy="true">{</mo>');
    expect(casesMl).toContain('<mtable>');
    expect(casesMl).toContain('columnalign="left"');
    expect(casesMl).toContain('≥');

    const alignedMl = renderLatexToMathML(
      '\\begin{aligned} a &= b + c \\\\ d &= e + f \\end{aligned}'
    );
    expect(alignedMl).toContain('<mtable>');
    expect(alignedMl).toContain('columnalign="right"');
    expect(alignedMl).toContain('columnalign="left"');

    const gatherMl = renderLatexToMathML('\\begin{gather} x + y = 1 \\\\ x - y = 0 \\end{gather}');
    expect(gatherMl).toContain('<mtable>');
    expect((gatherMl.match(/<mtr>/g) || []).length).toBe(2);
  });

  it('supports flexible \\left...\\right delimiters including escaped braces, invisible dot, floor, ceil, and angle brackets', () => {
    const parens = renderLatexToMathML('\\left( \\frac{a}{b} \\right)');
    expect(parens).toContain('<mo stretchy="true">(</mo>');
    expect(parens).toContain('<mfrac>');
    expect(parens).toContain('<mo stretchy="true">)</mo>');

    const braces = renderLatexToMathML('\\left\\{ x \\in \\mathbb{R} \\mid x > 0 \\right\\}');
    expect(braces).toContain('<mo stretchy="true">{</mo>');
    expect(braces).toContain('<mo stretchy="true">}</mo>');
    expect(braces).toContain('ℝ');

    const evalBar = renderLatexToMathML('\\left. \\frac{df}{dx} \\right|_{x=0}');
    expect(evalBar).not.toContain('<mo stretchy="true">.</mo>');
    expect(evalBar).toContain('<mo stretchy="true">|</mo>');

    const floorCeilAngle = renderLatexToMathML(
      '\\left\\lfloor x \\right\\rfloor + \\left\\lceil y \\right\\rceil + \\left\\langle u, v \\right\\rangle'
    );
    expect(floorCeilAngle).toContain('⌊');
    expect(floorCeilAngle).toContain('⌋');
    expect(floorCeilAngle).toContain('⌈');
    expect(floorCeilAngle).toContain('⌉');
    expect(floorCeilAngle).toContain('⟨');
    expect(floorCeilAngle).toContain('⟩');
  });

  it('supports typography commands and true Unicode Blackboard Bold (R, N, Z, Q, C, E, P, F, H)', () => {
    const bb = renderLatexToMathML('\\mathbb{RNZQCEPFH}');
    expect(bb).toContain('ℝℕℤℚℂ𝔼ℙ𝔽ℍ');

    const typo = renderLatexToMathML(
      '\\text{where } \\mathrm{d}x + \\mathbf{v} + \\mathit{f} + \\mathcal{L} + \\operatorname{Var}(X)'
    );
    expect(typo).toContain('<mtext>where </mtext>');
    expect(typo).toContain('mathvariant="normal"');
    expect(typo).toContain('mathvariant="bold"');
    expect(typo).toContain('mathvariant="italic"');
    expect(typo).toContain('ℒ');
    expect(typo).toContain('<mo lspace="0.1667em" rspace="0.1667em">Var</mo>');
  });

  it('supports accents, decorations, binomials, xrightarrow, and stackrel', () => {
    const accents = renderLatexToMathML(
      '\\hat{x} + \\bar{y} + \\vec{v} + \\tilde{u} + \\dot{q} + \\ddot{q}'
    );
    expect(accents).toContain('<mo>^</mo>');
    expect(accents).toContain('<mo>¯</mo>');
    expect(accents).toContain('<mo>→</mo>');
    expect(accents).toContain('<mo>~</mo>');
    expect(accents).toContain('<mo>˙</mo>');
    expect(accents).toContain('<mo>¨</mo>');

    const bars = renderLatexToMathML(
      '\\overline{AB} + \\underline{CD} + \\overbrace{a+b}^{n} + \\underbrace{c+d}_{m}'
    );
    expect(bars).toContain('<mover accent="false">');
    expect(bars).toContain('<munder accentunder="false">');
    expect(bars).toContain('⏞');
    expect(bars).toContain('⏟');

    const binom = renderLatexToMathML('\\binom{n}{k}');
    expect(binom).toContain('linethickness="0"');
    expect(binom).toContain('<mo stretchy="true">(</mo>');
    expect(binom).toContain('<mo stretchy="true">)</mo>');

    const arrows = renderLatexToMathML('A \\xrightarrow[n \\to \\infty]{f} B \\stackrel{\\text{def}}{=} C');
    expect(arrows).toContain('<munderover>');
    expect(arrows).toContain('<mover>');
    expect(arrows).toContain('<mtext>def</mtext>');
  });

  it('supports expanded academic symbol map', () => {
    const ml = renderLatexToMathML(
      'A \\subsetneq B \\supset C \\supseteq D \\emptyset \\varnothing \\triangle \\angle \\perp \\parallel \\cong \\simeq \\land \\lor \\lnot \\oplus \\otimes \\hbar \\ell \\dots \\vdots \\ddots \\prime \\deg \\propto \\implies \\iff \\mapsto'
    );
    for (const sym of [
      '⊊', '⊃', '⊇', '∅', '△', '∠', '⊥', '∥', '≅', '≃', '∧', '∨', '¬',
      '⊕', '⊗', 'ℏ', 'ℓ', '…', '⋮', '⋱', '′', '°', '∝', '⟹', '⟺', '↦'
    ]) {
      expect(ml, `Expected symbol ${sym}`).toContain(sym);
    }
  });

  it('sanitizes \\color strictly against CSS/HTML/script XSS injection while allowing whitelisted colors and hex', () => {
    const safeNamed = renderLatexToMathML('\\color{red}{x + 1}');
    expect(safeNamed).toContain('mathcolor="red"');
    expect(safeNamed).toContain('style="color:red"');

    const safeHex = renderLatexToMathML('\\color{#2563EB}{y}');
    expect(safeHex).toContain('mathcolor="#2563eb"');

    const xssColor = renderLatexToMathML(
      '\\color{red;background:url(javascript:alert(1))}{x} + \\color{" onmouseover="alert(1)}{y}'
    );
    expect(xssColor).not.toContain('javascript:');
    expect(xssColor).not.toContain('onmouseover');
    expect(xssColor).not.toContain('url(');
    expect(xssColor).not.toContain('mathcolor=');

    const rawScript = renderLatexToMathML('<script>alert("xss")</script> + \\text{<img src=x onerror=alert(1)>}');
    expect(rawScript).not.toContain('<script>');
    expect(rawScript).not.toContain('<img');
    expect(rawScript).toContain('<mo>&lt;</mo>');
    expect(rawScript).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('validates LaTeX syntax diagnostics and never throws on malformed or deeply nested inputs', () => {
    expect(validateLatex('x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}')).toEqual({
      valid: true,
      warnings: []
    });
    expect(validateLatex('\\left\\{ \\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix} \\right\\}')).toEqual({
      valid: true,
      warnings: []
    });

    const unclosedBrace = validateLatex('\\frac{a + b}{c');
    expect(unclosedBrace.valid).toBe(false);
    expect(unclosedBrace.warnings.some((w) => /unclosed/i.test(w))).toBe(true);

    const extraCloseBrace = validateLatex('a + b}');
    expect(extraCloseBrace.valid).toBe(false);
    expect(extraCloseBrace.warnings.some((w) => /unmatched closing brace/i.test(w))).toBe(true);

    const unmatchedEnv = validateLatex('\\begin{pmatrix} a & b \\end{bmatrix}');
    expect(unmatchedEnv.valid).toBe(false);
    expect(unmatchedEnv.warnings.some((w) => /mismatched environment/i.test(w))).toBe(true);

    const unclosedEnv = validateLatex('\\begin{cases} x \\\\ y');
    expect(unclosedEnv.valid).toBe(false);
    expect(unclosedEnv.warnings.some((w) => /unclosed environment/i.test(w))).toBe(true);

    const unmatchedLeft = validateLatex('\\left( x + 1');
    expect(unmatchedLeft.valid).toBe(false);
    expect(unmatchedLeft.warnings.some((w) => /\\left/.test(w))).toBe(true);

    const unmatchedRight = validateLatex('x + 1 \\right)');
    expect(unmatchedRight.valid).toBe(false);
    expect(unmatchedRight.warnings.some((w) => /\\right/.test(w))).toBe(true);

    // Must never throw even on adversarial/malformed input
    const deep = '{'.repeat(80) + 'x' + '}'.repeat(80);
    expect(() => renderLatexToMathML(deep)).not.toThrow();
    expect(() => renderLatexToMathML('\\begin{pmatrix} \\left \\frac{')).not.toThrow();
    expect(renderLatexToMathML('\\begin{pmatrix} a')).toContain('<math');
  });

  it('provides valid academic presets including matrix, cases, Bayes, Gaussian integral, and Taylor series', () => {
    const joined = EQUATION_PRESETS.map((p) => p.latex).join('\n');
    expect(joined).toContain('\\begin{pmatrix}');
    expect(joined).toContain('\\begin{cases}');
    expect(joined).toContain('P(B');
    expect(joined).toContain('\\int_{-\\infty}^{\\infty}');
    expect(joined).toContain('\\sum_{n=0}^{\\infty}');

    for (const preset of EQUATION_PRESETS) {
      const check = validateLatex(preset.latex);
      expect(check.valid, `Preset "${preset.label}" failed validation: ${check.warnings.join('; ')}`).toBe(true);
      const ml = renderLatexToMathML(preset.latex, true);
      expect(ml).toContain('<math');
      const box = estimateLatexBox(preset.latex, 14);
      expect(box.width).toBeGreaterThan(50);
      expect(box.height).toBeGreaterThan(20);
    }

    expect(renderLatexToUnicode('\\mathbb{R} + \\binom{n}{k}')).toContain('ℝ');
    expect(renderLatexToUnicode('\\mathbb{R} + \\binom{n}{k}')).toContain('C(n,k)');
  });
});

describe('Pitch Mode Interactive Annotations (src/core/pitch/annotations.ts)', () => {
  it('normalizes client coordinates into clamped 0..1000 viewBox space', () => {
    const rect = { left: 100, top: 50, width: 800, height: 400 };
    expect(normalizeAnnotationPoint(500, 250, rect)).toEqual({ x: 500, y: 500 });
    expect(normalizeAnnotationPoint(0, 0, rect)).toEqual({ x: 0, y: 0 });
    expect(normalizeAnnotationPoint(1500, 900, rect)).toEqual({
      x: PITCH_VIEWBOX_SIZE,
      y: PITCH_VIEWBOX_SIZE
    });
    expect(PITCH_INK_SWATCHES).toHaveLength(5);
  });

  it('generates smooth quadratic midpoint SVG paths for freehand strokes', () => {
    expect(pointsToSmoothSvgPath([])).toBe('');
    expect(pointsToSmoothSvgPath([{ x: 10, y: 20 }])).toMatch(/^M 10 20 L/);
    expect(
      pointsToSmoothSvgPath([
        { x: 0, y: 0 },
        { x: 100, y: 200 }
      ])
    ).toBe('M 0 0 L 100 200');

    const smooth = pointsToSmoothSvgPath([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 200, y: 100 }
    ]);
    expect(smooth).toContain('M 0 0');
    expect(smooth).toContain('Q 100 0 100 50');
    expect(smooth).toContain('Q 100 100 150 100');
    expect(smooth).toContain('L 200 100');
  });

  it('computes accurate arrowhead geometry and handles zero-length arrows safely', () => {
    expect(buildArrowHeadPath({ x: 50, y: 50 }, { x: 50, y: 50 }, 20)).toBe('');

    // Horizontal arrow pointing right: wings should lie to the left of (200, 100) symmetrically above and below y=100
    const head = buildArrowHeadPath({ x: 100, y: 100 }, { x: 200, y: 100 }, 20);
    expect(head).toMatch(/^M [\d.-]+ [\d.-]+ L 200 100 L [\d.-]+ [\d.-]+$/);
    const nums = head.match(/-?\d+(\.\d+)?/g)!.map(Number);
    const [x1, y1, tx, ty, x2, y2] = nums;
    expect(tx).toBe(200);
    expect(ty).toBe(100);
    expect(x1).toBeCloseTo(200 - 20 * Math.cos(Math.PI / 6), 0);
    expect(x2).toBeCloseTo(200 - 20 * Math.cos(Math.PI / 6), 0);
    expect(Math.min(y1, y2)).toBeCloseTo(90, 0);
    expect(Math.max(y1, y2)).toBeCloseTo(110, 0);
    expect(y1 + y2).toBeCloseTo(200, 0);
  });

  it('performs accurate eraser hit-testing across pen, arrow, and rect strokes', () => {
    const penStroke: PitchStroke = {
      id: 's1',
      tool: 'pen',
      color: '#ef4444',
      width: 4,
      opacity: 1,
      points: [
        { x: 100, y: 100 },
        { x: 300, y: 100 }
      ]
    };
    expect(isPointNearStroke({ x: 200, y: 108 }, penStroke, 10)).toBe(true);
    expect(isPointNearStroke({ x: 200, y: 150 }, penStroke, 10)).toBe(false);

    const arrowStroke: PitchStroke = {
      id: 's2',
      tool: 'arrow',
      color: '#3b82f6',
      width: 4,
      opacity: 1,
      points: [
        { x: 50, y: 50 },
        { x: 250, y: 250 }
      ]
    };
    expect(isPointNearStroke({ x: 150, y: 150 }, arrowStroke, 12)).toBe(true);
    expect(isPointNearStroke({ x: 250, y: 50 }, arrowStroke, 12)).toBe(false);

    const rectStroke: PitchStroke = {
      id: 's3',
      tool: 'rect',
      color: '#10b981',
      width: 4,
      opacity: 1,
      points: [
        { x: 200, y: 200 },
        { x: 400, y: 400 }
      ]
    };
    expect(getRectBounds(rectStroke.points[1], rectStroke.points[0])).toEqual({
      x: 200,
      y: 200,
      width: 200,
      height: 200
    });
    // Border hits; hollow interior center misses
    expect(isPointNearStroke({ x: 300, y: 202 }, rectStroke, 10)).toBe(true);
    expect(isPointNearStroke({ x: 300, y: 300 }, rectStroke, 10)).toBe(false);
  });

  it('maintains isolated per-slide state across add, undo, redo, eraseAtPoint, clearSlide, and clearAll', () => {
    const strokeA: PitchStroke = {
      id: 'a',
      tool: 'pen',
      color: '#ef4444',
      width: 4,
      opacity: 1,
      points: [
        { x: 100, y: 100 },
        { x: 200, y: 100 }
      ]
    };
    const strokeB: PitchStroke = {
      id: 'b',
      tool: 'highlighter',
      color: '#f59e0b',
      width: 16,
      opacity: 0.35,
      points: [
        { x: 500, y: 500 },
        { x: 600, y: 500 }
      ]
    };
    const strokeSlide1: PitchStroke = {
      id: 'c',
      tool: 'arrow',
      color: '#3b82f6',
      width: 4,
      opacity: 1,
      points: [
        { x: 100, y: 200 },
        { x: 300, y: 200 }
      ]
    };

    let store = createSlideAnnotationStore();
    store = addStroke(store, 0, strokeA);
    store = addStroke(store, 0, strokeB);
    store = addStroke(store, 1, strokeSlide1);

    expect(getSlideStrokes(store, 0).map((s) => s.id)).toEqual(['a', 'b']);
    expect(getSlideStrokes(store, 1).map((s) => s.id)).toEqual(['c']);

    // Undo / Redo on slide 0 does not affect slide 1
    store = undoStroke(store, 0);
    expect(getSlideStrokes(store, 0).map((s) => s.id)).toEqual(['a']);
    expect(canUndoSlide(store, 0)).toBe(true);
    expect(canRedoSlide(store, 0)).toBe(true);
    expect(getSlideStrokes(store, 1).map((s) => s.id)).toEqual(['c']);

    store = redoStroke(store, 0);
    expect(getSlideStrokes(store, 0).map((s) => s.id)).toEqual(['a', 'b']);
    expect(canRedoSlide(store, 0)).toBe(false);

    // Erase only strokeA on slide 0
    store = eraseAtPoint(store, 0, { x: 150, y: 102 }, 15);
    expect(getSlideStrokes(store, 0).map((s) => s.id)).toEqual(['b']);
    expect(getSlideStrokes(store, 1).map((s) => s.id)).toEqual(['c']);

    // Clear slide 0 leaves slide 1 intact
    store = clearSlide(store, 0);
    expect(getSlideStrokes(store, 0)).toEqual([]);
    expect(getSlideStrokes(store, 1).map((s) => s.id)).toEqual(['c']);

    // Clear all resets everything
    store = clearAll(store);
    expect(getSlideStrokes(store, 0)).toEqual([]);
    expect(getSlideStrokes(store, 1)).toEqual([]);
  });
});
