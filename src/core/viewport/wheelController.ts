export type WheelMode = 'scroll' | 'zoom';

export interface WheelEventLike {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  clientX: number;
  clientY: number;
}

export type WheelAction =
  | { kind: 'zoom'; factor: number; smooth: boolean }
  | { kind: 'pan'; dx: number; dy: number; smooth: boolean };

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function normalizeWheelDelta(
  e: Pick<WheelEventLike, 'deltaX' | 'deltaY' | 'deltaMode'>
): { dx: number; dy: number } {
  let factor = 1;
  if (e.deltaMode === 1) factor = 28; // DOM_DELTA_LINE
  else if (e.deltaMode === 2) factor = 400; // DOM_DELTA_PAGE
  return {
    dx: e.deltaX * factor,
    dy: e.deltaY * factor
  };
}

export function isDiscreteMouseWheel(
  rawDeltaX: number,
  rawDeltaY: number,
  deltaMode: number
): boolean {
  if (deltaMode !== 0) return true;
  return rawDeltaX === 0 && Math.abs(rawDeltaY) >= 45 && Number.isInteger(rawDeltaY);
}

export function computeWheelAction(e: WheelEventLike, mode: WheelMode): WheelAction {
  const { dx, dy } = normalizeWheelDelta(e);
  const discrete = isDiscreteMouseWheel(e.deltaX, e.deltaY, e.deltaMode);

  // 1. Pinch gesture on trackpad or Ctrl/Cmd + Wheel -> Always cursor-anchored zoom
  if (e.ctrlKey || e.metaKey) {
    if (discrete) {
      const clampedDy = clamp(dy, -180, 180);
      const factor = clamp(Math.exp(-clampedDy * 0.0018), 0.76, 1.32);
      return { kind: 'zoom', factor, smooth: true };
    }
    const clampedDy = clamp(dy, -60, 60);
    const factor = clamp(Math.exp(-clampedDy * 0.011), 0.72, 1.38);
    return { kind: 'zoom', factor, smooth: false };
  }

  // 2. Shift + Wheel -> Horizontal scroll
  if (e.shiftKey) {
    const stepMul = discrete ? 0.75 : 1;
    if (dx === 0 && dy !== 0) {
      return { kind: 'pan', dx: -dy * stepMul, dy: 0, smooth: discrete };
    }
    return { kind: 'pan', dx: -dx * stepMul, dy: -dy * stepMul, smooth: discrete };
  }

  // 3. Plain Wheel -> Zoom mode (vertical 1-axis) vs Scroll mode
  if (mode === 'zoom' && Math.abs(dx) <= 1 && dy !== 0) {
    if (discrete) {
      const clampedDy = clamp(dy, -180, 180);
      const factor = clamp(Math.exp(-clampedDy * 0.0018), 0.78, 1.28);
      return { kind: 'zoom', factor, smooth: true };
    }
    const clampedDy = clamp(dy, -60, 60);
    const factor = clamp(Math.exp(-clampedDy * 0.006), 0.78, 1.28);
    return { kind: 'zoom', factor, smooth: false };
  }

  const stepMul = discrete ? 0.75 : 1;
  return {
    kind: 'pan',
    dx: -dx * stepMul,
    dy: -dy * stepMul,
    smooth: discrete
  };
}

export function clampViewportPan(
  panX: number,
  panY: number,
  scale: number,
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | undefined,
  viewportSize: { width: number; height: number },
  inspectorOffset: number
): { panX: number; panY: number } {
  if (!bounds || viewportSize.width <= 0 || viewportSize.height <= 0) {
    return { panX, panY };
  }

  const inspectorMargin = inspectorOffset < 0 ? 310 : 0;
  const visibleW = Math.max(200, viewportSize.width - inspectorMargin);
  const visibleH = Math.max(160, viewportSize.height);
  const visibleRight = viewportSize.width - inspectorMargin;

  const marginX = Math.min(120, visibleW * 0.35);
  const marginY = Math.min(100, visibleH * 0.35);

  const minPanX = marginX - viewportSize.width / 2 - inspectorOffset - bounds.maxX * scale;
  const maxPanX = visibleRight - marginX - viewportSize.width / 2 - inspectorOffset - bounds.minX * scale;

  const minPanY = marginY - viewportSize.height / 2 - bounds.maxY * scale;
  const maxPanY = viewportSize.height - marginY - viewportSize.height / 2 - bounds.minY * scale;

  const clampedX = minPanX > maxPanX ? (minPanX + maxPanX) / 2 : clamp(panX, minPanX, maxPanX);
  const clampedY = minPanY > maxPanY ? (minPanY + maxPanY) / 2 : clamp(panY, minPanY, maxPanY);

  return { panX: clampedX, panY: clampedY };
}
