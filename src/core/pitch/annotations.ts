export type PitchAnnotationTool =
  | 'pointer'
  | 'laser'
  | 'pen'
  | 'highlighter'
  | 'arrow'
  | 'rect'
  | 'eraser';

/**
 * Normalized coordinates in a 0..1000 x 0..1000 SVG viewBox so annotations scale
 * cleanly across any screen aspect ratio or window resize.
 */
export interface AnnotationPoint {
  x: number;
  y: number;
}

export interface PitchStroke {
  id: string;
  tool: PitchAnnotationTool;
  color: string;
  width: number;
  opacity: number;
  points: AnnotationPoint[];
}

export interface SlideAnnotationState {
  strokes: PitchStroke[];
  redoStack: PitchStroke[];
}

export type SlideAnnotationStore = Record<number, SlideAnnotationState>;

export const PITCH_VIEWBOX_SIZE = 1000;

export const PITCH_INK_SWATCHES: readonly string[] = [
  '#ef4444', // Crimson Red
  '#f59e0b', // Vivid Amber
  '#10b981', // Emerald Green
  '#3b82f6', // Electric Blue
  '#a855f7'  // Royal Purple
];

function fmtCoord(v: number): string {
  return Number.isFinite(v) ? (Math.round(v * 10) / 10).toString() : '0';
}

/**
 * Converts client pointer coordinates to normalized 0..1000 viewBox coordinates.
 */
export function normalizeAnnotationPoint(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number }
): AnnotationPoint {
  const safeW = rect.width > 0 ? rect.width : 1;
  const safeH = rect.height > 0 ? rect.height : 1;
  const nx = ((clientX - rect.left) / safeW) * PITCH_VIEWBOX_SIZE;
  const ny = ((clientY - rect.top) / safeH) * PITCH_VIEWBOX_SIZE;
  return {
    x: Math.max(0, Math.min(PITCH_VIEWBOX_SIZE, nx)),
    y: Math.max(0, Math.min(PITCH_VIEWBOX_SIZE, ny))
  };
}

/**
 * Converts a sequence of points into a smooth SVG path string using quadratic
 * midpoint Bézier interpolation.
 */
export function pointsToSmoothSvgPath(points: readonly AnnotationPoint[]): string {
  if (!points || points.length === 0) return '';
  if (points.length === 1) {
    const p = points[0];
    return `M ${fmtCoord(p.x)} ${fmtCoord(p.y)} L ${fmtCoord(p.x + 0.1)} ${fmtCoord(p.y)}`;
  }
  if (points.length === 2) {
    const [p0, p1] = points;
    return `M ${fmtCoord(p0.x)} ${fmtCoord(p0.y)} L ${fmtCoord(p1.x)} ${fmtCoord(p1.y)}`;
  }

  const parts: string[] = [`M ${fmtCoord(points[0].x)} ${fmtCoord(points[0].y)}`];
  for (let i = 1; i < points.length - 1; i++) {
    const curr = points[i];
    const next = points[i + 1];
    const midX = (curr.x + next.x) / 2;
    const midY = (curr.y + next.y) / 2;
    parts.push(`Q ${fmtCoord(curr.x)} ${fmtCoord(curr.y)} ${fmtCoord(midX)} ${fmtCoord(midY)}`);
  }
  const last = points[points.length - 1];
  parts.push(`L ${fmtCoord(last.x)} ${fmtCoord(last.y)}`);
  return parts.join(' ');
}

/**
 * Generates an open chevron SVG path for an arrowhead pointing from `from` to `to`.
 */
export function buildArrowHeadPath(
  from: AnnotationPoint,
  to: AnnotationPoint,
  size = 18
): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-3 || size <= 0) return '';

  const angle = Math.atan2(dy, dx);
  const spread = Math.PI / 6; // 30 degrees each side
  const leftX = to.x - size * Math.cos(angle - spread);
  const leftY = to.y - size * Math.sin(angle - spread);
  const rightX = to.x - size * Math.cos(angle + spread);
  const rightY = to.y - size * Math.sin(angle + spread);

  return `M ${fmtCoord(leftX)} ${fmtCoord(leftY)} L ${fmtCoord(to.x)} ${fmtCoord(to.y)} L ${fmtCoord(rightX)} ${fmtCoord(rightY)}`;
}

/**
 * Computes normalized rectangle bounds from two opposite corners.
 */
export function getRectBounds(
  from: AnnotationPoint,
  to: AnnotationPoint
): { x: number; y: number; width: number; height: number } {
  const x = Math.min(from.x, to.x);
  const y = Math.min(from.y, to.y);
  const width = Math.abs(to.x - from.x);
  const height = Math.abs(to.y - from.y);
  return { x, y, width, height };
}

function distPointToSegment(
  pt: AnnotationPoint,
  a: AnnotationPoint,
  b: AnnotationPoint
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) {
    return Math.hypot(pt.x - a.x, pt.y - a.y);
  }
  const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return Math.hypot(pt.x - projX, pt.y - projY);
}

/**
 * Hit-tests whether a point lies within `threshold` viewBox units of a stroke
 * (used by the Pitch Mode eraser tool).
 */
export function isPointNearStroke(
  pt: AnnotationPoint,
  stroke: PitchStroke,
  threshold = 18
): boolean {
  const pts = stroke.points;
  if (!pts || pts.length === 0) return false;

  const effectiveThreshold = Math.max(0, threshold) + Math.max(0, stroke.width) * 0.5;

  if (pts.length === 1) {
    return Math.hypot(pt.x - pts[0].x, pt.y - pts[0].y) <= effectiveThreshold;
  }

  if (stroke.tool === 'arrow') {
    const start = pts[0];
    const end = pts[pts.length - 1];
    return distPointToSegment(pt, start, end) <= effectiveThreshold;
  }

  if (stroke.tool === 'rect') {
    const { x, y, width, height } = getRectBounds(pts[0], pts[pts.length - 1]);
    const tl = { x, y };
    const tr = { x: x + width, y };
    const br = { x: x + width, y: y + height };
    const bl = { x, y: y + height };
    return (
      distPointToSegment(pt, tl, tr) <= effectiveThreshold ||
      distPointToSegment(pt, tr, br) <= effectiveThreshold ||
      distPointToSegment(pt, br, bl) <= effectiveThreshold ||
      distPointToSegment(pt, bl, tl) <= effectiveThreshold
    );
  }

  for (let i = 0; i < pts.length - 1; i++) {
    if (distPointToSegment(pt, pts[i], pts[i + 1]) <= effectiveThreshold) {
      return true;
    }
  }
  return false;
}

const EMPTY_SLIDE_STATE: SlideAnnotationState = { strokes: [], redoStack: [] };

export function createSlideAnnotationStore(): SlideAnnotationStore {
  return {};
}

export function getSlideAnnotationState(
  store: SlideAnnotationStore,
  slideIndex: number
): SlideAnnotationState {
  return store[slideIndex] || EMPTY_SLIDE_STATE;
}

export function getSlideStrokes(
  store: SlideAnnotationStore,
  slideIndex: number
): PitchStroke[] {
  return getSlideAnnotationState(store, slideIndex).strokes;
}

export function canUndoSlide(store: SlideAnnotationStore, slideIndex: number): boolean {
  return getSlideAnnotationState(store, slideIndex).strokes.length > 0;
}

export function canRedoSlide(store: SlideAnnotationStore, slideIndex: number): boolean {
  return getSlideAnnotationState(store, slideIndex).redoStack.length > 0;
}

/**
 * Pure state transition: appends a stroke to a specific slide and clears its redo stack.
 */
export function addStroke(
  store: SlideAnnotationStore,
  slideIndex: number,
  stroke: PitchStroke
): SlideAnnotationStore {
  const prev = getSlideAnnotationState(store, slideIndex);
  return {
    ...store,
    [slideIndex]: {
      strokes: [...prev.strokes, stroke],
      redoStack: []
    }
  };
}

/**
 * Pure state transition: undoes the latest stroke on the specified slide.
 */
export function undoStroke(
  store: SlideAnnotationStore,
  slideIndex: number
): SlideAnnotationStore {
  const prev = getSlideAnnotationState(store, slideIndex);
  if (prev.strokes.length === 0) return store;
  const popped = prev.strokes[prev.strokes.length - 1];
  return {
    ...store,
    [slideIndex]: {
      strokes: prev.strokes.slice(0, -1),
      redoStack: [...prev.redoStack, popped]
    }
  };
}

/**
 * Pure state transition: redoes the most recently undone stroke on the specified slide.
 */
export function redoStroke(
  store: SlideAnnotationStore,
  slideIndex: number
): SlideAnnotationStore {
  const prev = getSlideAnnotationState(store, slideIndex);
  if (prev.redoStack.length === 0) return store;
  const restored = prev.redoStack[prev.redoStack.length - 1];
  return {
    ...store,
    [slideIndex]: {
      strokes: [...prev.strokes, restored],
      redoStack: prev.redoStack.slice(0, -1)
    }
  };
}

/**
 * Pure state transition: erases all strokes on `slideIndex` intersecting `pt` within `threshold`.
 */
export function eraseAtPoint(
  store: SlideAnnotationStore,
  slideIndex: number,
  pt: AnnotationPoint,
  threshold = 18
): SlideAnnotationStore {
  const prev = getSlideAnnotationState(store, slideIndex);
  if (prev.strokes.length === 0) return store;
  const remaining = prev.strokes.filter((s) => !isPointNearStroke(pt, s, threshold));
  if (remaining.length === prev.strokes.length) return store;
  return {
    ...store,
    [slideIndex]: {
      strokes: remaining,
      redoStack: []
    }
  };
}

/**
 * Pure state transition: removes all annotations on a single slide without affecting other slides.
 */
export function clearSlide(
  store: SlideAnnotationStore,
  slideIndex: number
): SlideAnnotationStore {
  const prev = store[slideIndex];
  if (!prev || (prev.strokes.length === 0 && prev.redoStack.length === 0)) {
    return store;
  }
  const next = { ...store };
  delete next[slideIndex];
  return next;
}

/**
 * Pure state transition: clears annotations across all slides.
 */
export function clearAll(_store?: SlideAnnotationStore): SlideAnnotationStore {
  return {};
}
