export interface TouchPoint {
  id: number;
  x: number;
  y: number;
}

export interface PinchMetrics {
  centerX: number;
  centerY: number;
  distance: number;
}

export interface TouchViewportState {
  panX: number;
  panY: number;
  scale: number;
}

export interface TouchContainerRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PinchViewportBounds {
  minScale?: number;
  maxScale?: number;
  uiOffset?: number;
}

export interface LongPressOptions {
  minDurationMs?: number;
  maxDistancePx?: number;
}

export const DEFAULT_PINCH_MIN_SCALE = 0.15;
export const DEFAULT_PINCH_MAX_SCALE = 3.5;
export const DEFAULT_TOUCH_LONG_PRESS_MS = 480;
export const DEFAULT_TOUCH_LONG_PRESS_MOVE_PX = 10;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export type TouchCoord = Pick<TouchPoint, 'x' | 'y'> & { id?: number };

/**
 * Computes the midpoint and Euclidean finger separation distance for a two-finger touch pair.
 */
export function computePinchMetrics(p1: TouchCoord, p2: TouchCoord): PinchMetrics {
  const centerX = (p1.x + p2.x) / 2;
  const centerY = (p1.y + p2.y) / 2;
  const distance = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  return { centerX, centerY, distance };
}

/**
 * Computes the next viewport state (`scale`, `panX`, `panY`) for a two-finger pinch-and-pan step.
 *
 * Guarantees exact midpoint anchoring: the world-space coordinate positioned under
 * `prevMetrics.(centerX, centerY)` before the gesture step lands directly under
 * `nextMetrics.(centerX, centerY)` after the step, even when scale is clamped to `[minScale, maxScale]`.
 */
export function computePinchViewportUpdate(
  prevViewport: TouchViewportState,
  prevMetrics: PinchMetrics,
  nextMetrics: PinchMetrics,
  containerRect: TouchContainerRect,
  bounds?: PinchViewportBounds
): TouchViewportState {
  const minScale = bounds?.minScale ?? DEFAULT_PINCH_MIN_SCALE;
  const maxScale = bounds?.maxScale ?? DEFAULT_PINCH_MAX_SCALE;
  const uiOffset = bounds?.uiOffset ?? 0;

  const safePrevScale =
    Number.isFinite(prevViewport.scale) && prevViewport.scale > 0
      ? prevViewport.scale
      : 1;

  const canScale =
    Number.isFinite(prevMetrics.distance) &&
    Number.isFinite(nextMetrics.distance) &&
    prevMetrics.distance > 0.5 &&
    nextMetrics.distance > 0.5;

  const rawScale = canScale
    ? safePrevScale * (nextMetrics.distance / prevMetrics.distance)
    : safePrevScale;

  const nextScale = clamp(rawScale, minScale, maxScale);

  const baseCenterX = containerRect.left + containerRect.width / 2 + uiOffset;
  const baseCenterY = containerRect.top + containerRect.height / 2;

  const anchorWorldX =
    (prevMetrics.centerX - baseCenterX - prevViewport.panX) / safePrevScale;
  const anchorWorldY =
    (prevMetrics.centerY - baseCenterY - prevViewport.panY) / safePrevScale;

  const nextPanX = nextMetrics.centerX - baseCenterX - anchorWorldX * nextScale;
  const nextPanY = nextMetrics.centerY - baseCenterY - anchorWorldY * nextScale;

  return {
    scale: nextScale,
    panX: Number.isFinite(nextPanX) ? nextPanX : prevViewport.panX,
    panY: Number.isFinite(nextPanY) ? nextPanY : prevViewport.panY
  };
}

/**
 * Determines whether a single-finger touch hold should trigger a long-press context menu.
 */
export function shouldTriggerLongPress(
  startPt: TouchCoord,
  currentPt: TouchCoord,
  elapsedMs: number,
  opts?: LongPressOptions
): boolean {
  const minDurationMs = opts?.minDurationMs ?? DEFAULT_TOUCH_LONG_PRESS_MS;
  const maxDistancePx = opts?.maxDistancePx ?? DEFAULT_TOUCH_LONG_PRESS_MOVE_PX;
  if (!Number.isFinite(elapsedMs) || elapsedMs < minDurationMs) {
    return false;
  }
  const distance = Math.hypot(currentPt.x - startPt.x, currentPt.y - startPt.y);
  return Number.isFinite(distance) && distance <= maxDistancePx;
}
