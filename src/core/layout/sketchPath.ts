/**
 * Deterministic hand-drawn (Sketch / Rough) SVG path generator.
 * Uses a seeded PRNG derived from element IDs so strokes remain 100% stable across renders.
 */

function createRng(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function jitter(rng: () => number, amp: number): number {
  return (rng() - 0.5) * 2 * amp;
}

function f(n: number): string {
  return n.toFixed(1);
}

export function sketchLineSegment(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rng: () => number,
  roughness = 1.6
): string {
  const mx = (x1 + x2) / 2 + jitter(rng, roughness);
  const my = (y1 + y2) / 2 + jitter(rng, roughness);
  return `Q ${f(mx)} ${f(my)} ${f(x2 + jitter(rng, roughness * 0.55))} ${f(y2 + jitter(rng, roughness * 0.55))}`;
}

/**
 * Generates an organic double-pass hand-drawn rounded-rect stroke path + clean fill path.
 */
export function sketchRectStrokePath(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  seed: string,
  roughness = 1.5
): string {
  const rng = createRng(seed);
  const cr = Math.min(r, w / 2, h / 2);
  const pass = (amp: number) => {
    const x1 = x + cr;
    const x2 = x + w - cr;
    const y1 = y + cr;
    const y2 = y + h - cr;
    return [
      `M ${f(x1 + jitter(rng, amp * 0.5))} ${f(y + jitter(rng, amp * 0.5))}`,
      sketchLineSegment(x1, y, x2, y, rng, amp),
      cr > 0 ? `Q ${f(x + w + jitter(rng, amp * 0.4))} ${f(y + jitter(rng, amp * 0.4))} ${f(x + w)} ${f(y1)}` : '',
      sketchLineSegment(x + w, y1, x + w, y2, rng, amp),
      cr > 0 ? `Q ${f(x + w + jitter(rng, amp * 0.4))} ${f(y + h + jitter(rng, amp * 0.4))} ${f(x2)} ${f(y + h)}` : '',
      sketchLineSegment(x2, y + h, x1, y + h, rng, amp),
      cr > 0 ? `Q ${f(x + jitter(rng, amp * 0.4))} ${f(y + h + jitter(rng, amp * 0.4))} ${f(x)} ${f(y2)}` : '',
      sketchLineSegment(x, y2, x, y1, rng, amp),
      cr > 0 ? `Q ${f(x + jitter(rng, amp * 0.4))} ${f(y + jitter(rng, amp * 0.4))} ${f(x1)} ${f(y)}` : ''
    ]
      .filter(Boolean)
      .join(' ');
  };
  return `${pass(roughness)} ${pass(roughness * 0.85)}`;
}

export function sketchEllipseStrokePath(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  seed: string,
  roughness = 1.6
): string {
  const rng = createRng(seed);
  const steps = 14;
  const pass = (amp: number) => {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      pts.push([
        cx + Math.cos(a) * rx + jitter(rng, amp),
        cy + Math.sin(a) * ry + jitter(rng, amp)
      ]);
    }
    const cmds = [`M ${f(pts[0][0])} ${f(pts[0][1])}`];
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const cur = pts[i];
      const mx = (prev[0] + cur[0]) / 2;
      const my = (prev[1] + cur[1]) / 2;
      cmds.push(`Q ${f(prev[0])} ${f(prev[1])} ${f(mx)} ${f(my)}`);
    }
    return cmds.join(' ');
  };
  return `${pass(roughness)} ${pass(roughness * 0.8)}`;
}

export function sketchDiamondStrokePath(
  x: number,
  y: number,
  w: number,
  h: number,
  seed: string,
  roughness = 1.5
): string {
  const rng = createRng(seed);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const pass = (amp: number) =>
    [
      `M ${f(cx + jitter(rng, amp * 0.4))} ${f(y + jitter(rng, amp * 0.4))}`,
      sketchLineSegment(cx, y, x + w, cy, rng, amp),
      sketchLineSegment(x + w, cy, cx, y + h, rng, amp),
      sketchLineSegment(cx, y + h, x, cy, rng, amp),
      sketchLineSegment(x, cy, cx, y, rng, amp)
    ].join(' ');
  return `${pass(roughness)} ${pass(roughness * 0.8)}`;
}

export function sketchUnderlinePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  seed: string,
  roughness = 1.5
): string {
  const rng = createRng(seed);
  return `M ${f(x1)} ${f(y1 + jitter(rng, 0.8))} ${sketchLineSegment(x1, y1, x2, y2, rng, roughness)} M ${f(x1)} ${f(y1 + 1.1)} ${sketchLineSegment(x1, y1 + 1.1, x2, y2 + 1.1, rng, roughness * 0.8)}`;
}
