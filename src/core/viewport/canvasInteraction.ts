import type { LayoutNode } from '../model/types';

export const MARQUEE_DRAG_THRESHOLD = 4;
export const LONG_PRESS_HINT_DELAY_MS = 90;
export const LONG_PRESS_MARQUEE_MS = 260;
export const LONG_PRESS_MOVE_TOLERANCE = 6;
export const MARQUEE_EDGE_PAN_MARGIN = 36;
export const MARQUEE_EDGE_PAN_MAX_SPEED = 14;

export type CanvasLeftDragMode = 'marquee' | 'pan' | 'pan-longpress';
export type CanvasMiddleDragMode = 'pan' | 'marquee' | 'none';
export type CanvasRightClickMode = 'menu' | 'pan-or-menu' | 'native';

export type CanvasPointerIntent =
  | { kind: 'ignore' }
  | { kind: 'marquee'; additive: boolean }
  | { kind: 'pan' }
  | { kind: 'pan-longpress'; additive: boolean }
  | { kind: 'right-pan-or-menu' };

export interface ResolvePointerIntentInput {
  button: number;
  isOnNode: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  leftDragMode: CanvasLeftDragMode;
  middleDragMode: CanvasMiddleDragMode;
  rightClickMode: CanvasRightClickMode;
}

export interface MarqueeRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface MenuPosition {
  left: number;
  top: number;
}

export interface SubmenuPosition {
  left: number;
  top: number;
  side: 'right' | 'left';
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function normalizeMarqueeRect(rect: MarqueeRect): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
} {
  const minX = Math.min(rect.x1, rect.x2);
  const maxX = Math.max(rect.x1, rect.x2);
  const minY = Math.min(rect.y1, rect.y2);
  const maxY = Math.max(rect.y1, rect.y2);
  return {
    minX,
    maxX,
    minY,
    maxY,
    width: maxX - minX,
    height: maxY - minY
  };
}

export function findNodesInMarquee(
  nodes: readonly Pick<LayoutNode, 'id' | 'x' | 'y' | 'width' | 'height'>[],
  rect: MarqueeRect
): string[] {
  const { minX, maxX, minY, maxY } = normalizeMarqueeRect(rect);
  const hitIds: string[] = [];
  for (const n of nodes) {
    const halfW = n.width / 2;
    const halfH = n.height / 2;
    if (
      n.x + halfW >= minX &&
      n.x - halfW <= maxX &&
      n.y + halfH >= minY &&
      n.y - halfH <= maxY
    ) {
      hitIds.push(n.id);
    }
  }
  return hitIds;
}

export function mergeMarqueeSelection(
  existingIds: readonly string[],
  hitIds: readonly string[],
  additive: boolean
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  if (additive) {
    for (const id of existingIds) {
      if (!seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    }
  }
  for (const id of hitIds) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

export function hasMovedBeyondTolerance(
  startX: number,
  startY: number,
  curX: number,
  curY: number,
  tolerance = MARQUEE_DRAG_THRESHOLD
): boolean {
  return Math.hypot(curX - startX, curY - startY) > tolerance;
}

export function computeEdgeAutoPanVelocity(
  clientX: number,
  clientY: number,
  containerRect: ScreenRect,
  margin = MARQUEE_EDGE_PAN_MARGIN,
  maxSpeed = MARQUEE_EDGE_PAN_MAX_SPEED
): { dx: number; dy: number } {
  if (margin <= 0 || maxSpeed <= 0 || containerRect.width <= 0 || containerRect.height <= 0) {
    return { dx: 0, dy: 0 };
  }

  const distLeft = clientX - containerRect.left;
  const distRight = containerRect.right - clientX;
  const distTop = clientY - containerRect.top;
  const distBottom = containerRect.bottom - clientY;

  let dx = 0;
  if (distLeft < margin && distLeft <= distRight) {
    dx = clamp((margin - distLeft) / margin, 0, 1) * maxSpeed;
  } else if (distRight < margin) {
    dx = -clamp((margin - distRight) / margin, 0, 1) * maxSpeed;
  }

  let dy = 0;
  if (distTop < margin && distTop <= distBottom) {
    dy = clamp((margin - distTop) / margin, 0, 1) * maxSpeed;
  } else if (distBottom < margin) {
    dy = -clamp((margin - distBottom) / margin, 0, 1) * maxSpeed;
  }

  return {
    dx: dx === 0 ? 0 : dx,
    dy: dy === 0 ? 0 : dy
  };
}

export function computeContextMenuPosition(
  anchorX: number,
  anchorY: number,
  menuWidth: number,
  menuHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 10
): MenuPosition {
  const maxLeft = Math.max(margin, viewportWidth - menuWidth - margin);
  const maxTop = Math.max(margin, viewportHeight - menuHeight - margin);

  const rawLeft = anchorX + menuWidth > viewportWidth - margin ? anchorX - menuWidth : anchorX;
  const rawTop = anchorY + menuHeight > viewportHeight - margin ? anchorY - menuHeight : anchorY;

  return {
    left: Math.round(clamp(rawLeft, margin, maxLeft)),
    top: Math.round(clamp(rawTop, margin, maxTop))
  };
}

export function computeSubmenuPosition(
  triggerRect: Pick<ScreenRect, 'left' | 'right' | 'top' | 'bottom'>,
  submenuWidth: number,
  submenuHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 10,
  gap = 4
): SubmenuPosition {
  const rightCandidate = triggerRect.right + gap;
  const leftCandidate = triggerRect.left - submenuWidth - gap;
  const overflowsRight = rightCandidate + submenuWidth > viewportWidth - margin;
  const useLeft =
    overflowsRight &&
    (leftCandidate >= margin || viewportWidth - triggerRect.right < triggerRect.left);

  const side: 'right' | 'left' = useLeft ? 'left' : 'right';
  const maxLeft = Math.max(margin, viewportWidth - submenuWidth - margin);
  const maxTop = Math.max(margin, viewportHeight - submenuHeight - margin);

  return {
    left: Math.round(clamp(useLeft ? leftCandidate : rightCandidate, margin, maxLeft)),
    top: Math.round(clamp(triggerRect.top, margin, maxTop)),
    side
  };
}

export function resolveCanvasPointerIntent(
  input: ResolvePointerIntentInput
): CanvasPointerIntent {
  const {
    button,
    isOnNode,
    shiftKey,
    metaKey,
    ctrlKey,
    leftDragMode,
    middleDragMode,
    rightClickMode
  } = input;

  if (button === 1) {
    if (middleDragMode === 'none') return { kind: 'ignore' };
    if (middleDragMode === 'pan') return { kind: 'pan' };
    return { kind: 'marquee', additive: shiftKey || metaKey || ctrlKey };
  }

  if (button === 2) {
    if (rightClickMode === 'pan-or-menu') return { kind: 'right-pan-or-menu' };
    return { kind: 'ignore' };
  }

  if (button === 0) {
    if (isOnNode) return { kind: 'ignore' };
    if (leftDragMode === 'marquee') {
      return { kind: 'marquee', additive: shiftKey || metaKey || ctrlKey };
    }
    if (leftDragMode === 'pan') {
      return shiftKey
        ? { kind: 'marquee', additive: metaKey || ctrlKey }
        : { kind: 'pan' };
    }
    return shiftKey
      ? { kind: 'marquee', additive: metaKey || ctrlKey }
      : { kind: 'pan-longpress', additive: metaKey || ctrlKey };
  }

  return { kind: 'ignore' };
}
