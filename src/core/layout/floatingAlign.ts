export type FloatingAlignMode =
  | 'left'
  | 'center-x'
  | 'right'
  | 'top'
  | 'center-y'
  | 'bottom'
  | 'distribute-h'
  | 'distribute-v';

export interface FloatingAlignItem {
  id: string;
  /** Center X coordinate of the floating topic box */
  x: number;
  /** Center Y coordinate of the floating topic box */
  y: number;
  width: number;
  height: number;
}

export interface FloatingAlignPosition {
  x: number;
  y: number;
}

/**
 * Computes new center positions for a set of detached floating topics under the
 * requested alignment or equal-gap distribution mode.
 *
 * - Align modes require at least 2 items.
 * - Distribute modes ('distribute-h' / 'distribute-v') require at least 3 items
 *   and keep the two outermost items anchored while spacing intermediate items
 *   with equal edge-to-edge gaps.
 * - Pure geometry helper with zero React / DOM / Electron dependencies.
 */
export function computeFloatingAlignment(
  items: readonly FloatingAlignItem[],
  mode: FloatingAlignMode
): Record<string, FloatingAlignPosition> {
  const result: Record<string, FloatingAlignPosition> = {};
  if (items.length === 0) return result;

  if (items.length < 2) {
    for (const item of items) {
      result[item.id] = { x: Math.round(item.x), y: Math.round(item.y) };
    }
    return result;
  }

  if (mode === 'left') {
    const minLeft = Math.min(...items.map((it) => it.x - it.width / 2));
    for (const it of items) {
      result[it.id] = {
        x: Math.round(minLeft + it.width / 2),
        y: Math.round(it.y)
      };
    }
    return result;
  }

  if (mode === 'right') {
    const maxRight = Math.max(...items.map((it) => it.x + it.width / 2));
    for (const it of items) {
      result[it.id] = {
        x: Math.round(maxRight - it.width / 2),
        y: Math.round(it.y)
      };
    }
    return result;
  }

  if (mode === 'center-x') {
    const minLeft = Math.min(...items.map((it) => it.x - it.width / 2));
    const maxRight = Math.max(...items.map((it) => it.x + it.width / 2));
    const midX = Math.round((minLeft + maxRight) / 2);
    for (const it of items) {
      result[it.id] = { x: midX, y: Math.round(it.y) };
    }
    return result;
  }

  if (mode === 'top') {
    const minTop = Math.min(...items.map((it) => it.y - it.height / 2));
    for (const it of items) {
      result[it.id] = {
        x: Math.round(it.x),
        y: Math.round(minTop + it.height / 2)
      };
    }
    return result;
  }

  if (mode === 'bottom') {
    const maxBottom = Math.max(...items.map((it) => it.y + it.height / 2));
    for (const it of items) {
      result[it.id] = {
        x: Math.round(it.x),
        y: Math.round(maxBottom - it.height / 2)
      };
    }
    return result;
  }

  if (mode === 'center-y') {
    const minTop = Math.min(...items.map((it) => it.y - it.height / 2));
    const maxBottom = Math.max(...items.map((it) => it.y + it.height / 2));
    const midY = Math.round((minTop + maxBottom) / 2);
    for (const it of items) {
      result[it.id] = { x: Math.round(it.x), y: midY };
    }
    return result;
  }

  if (mode === 'distribute-h') {
    if (items.length < 3) {
      for (const it of items) {
        result[it.id] = { x: Math.round(it.x), y: Math.round(it.y) };
      }
      return result;
    }
    const sorted = items
      .map((item, idx) => ({ item, idx }))
      .sort((a, b) => a.item.x - b.item.x || a.idx - b.idx)
      .map((entry) => entry.item);

    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const firstLeft = first.x - first.width / 2;
    const lastRight = last.x + last.width / 2;
    const totalWidths = sorted.reduce((acc, it) => acc + it.width, 0);
    const gap = (lastRight - firstLeft - totalWidths) / (sorted.length - 1);

    let cursor = firstLeft;
    sorted.forEach((it, idx) => {
      if (idx === 0) {
        result[it.id] = { x: Math.round(it.x), y: Math.round(it.y) };
      } else if (idx === sorted.length - 1) {
        result[it.id] = { x: Math.round(it.x), y: Math.round(it.y) };
      } else {
        result[it.id] = { x: Math.round(cursor + it.width / 2), y: Math.round(it.y) };
      }
      cursor += it.width + gap;
    });
    return result;
  }

  // distribute-v
  if (items.length < 3) {
    for (const it of items) {
      result[it.id] = { x: Math.round(it.x), y: Math.round(it.y) };
    }
    return result;
  }
  const sorted = items
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => a.item.y - b.item.y || a.idx - b.idx)
    .map((entry) => entry.item);

  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const firstTop = first.y - first.height / 2;
  const lastBottom = last.y + last.height / 2;
  const totalHeights = sorted.reduce((acc, it) => acc + it.height, 0);
  const gap = (lastBottom - firstTop - totalHeights) / (sorted.length - 1);

  let cursor = firstTop;
  sorted.forEach((it, idx) => {
    if (idx === 0) {
      result[it.id] = { x: Math.round(it.x), y: Math.round(it.y) };
    } else if (idx === sorted.length - 1) {
      result[it.id] = { x: Math.round(it.x), y: Math.round(it.y) };
    } else {
      result[it.id] = { x: Math.round(it.x), y: Math.round(cursor + it.height / 2) };
    }
    cursor += it.height + gap;
  });
  return result;
}
