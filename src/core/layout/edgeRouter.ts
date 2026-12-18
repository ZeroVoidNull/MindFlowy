import type { LineStyle } from '../model/types';

export interface EdgePathResult {
  path: string;
  isFilledTapered: boolean;
  strokeDasharray?: string;
}

export function buildHorizEdgePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  lineStyle: LineStyle,
  isTaperedRoot: boolean
): EdgePathResult {
  const dx = (x2 - x1) * 0.52;

  // Explicit non-curve styles override sheet-level taperedLines so user choices always take effect
  const useTapered =
    lineStyle === 'curve-tapered' || (isTaperedRoot && lineStyle === 'bezier');

  if (useTapered) {
    const w1 = isTaperedRoot ? 3.4 : 2.2;
    const w2 = 0.7;
    const path = [
      `M ${x1} ${y1 - w1}`,
      `C ${x1 + dx} ${y1 - w1 * 0.7}, ${x2 - dx} ${y2 - w2}, ${x2} ${y2 - w2}`,
      `L ${x2} ${y2 + w2}`,
      `C ${x2 - dx} ${y2 + w2}, ${x1 + dx} ${y1 + w1 * 0.7}, ${x1} ${y1 + w1}`,
      'Z'
    ].join(' ');
    return { path, isFilledTapered: true };
  }

  if (lineStyle === 'straight') {
    return { path: `M ${x1} ${y1} L ${x2} ${y2}`, isFilledTapered: false };
  }

  if (lineStyle === 'arc') {
    // Sweeping quadratic arc starting tangent to the source branch and curving smoothly to target
    const ctrlX = x1 + (x2 - x1) * 0.25;
    const ctrlY = y2;
    return {
      path: `M ${x1} ${y1} Q ${ctrlX} ${ctrlY} ${x2} ${y2}`,
      isFilledTapered: false
    };
  }

  if (lineStyle === 'polyline') {
    const midX = x1 + (x2 - x1) * 0.45;
    return {
      path: `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`,
      isFilledTapered: false
    };
  }

  if (lineStyle === 'chamfer') {
    const midX = x1 + (x2 - x1) * 0.45;
    const dirX = x2 >= x1 ? 1 : -1;
    const dirY = y2 >= y1 ? 1 : -1;
    const cut = Math.min(10, Math.abs(midX - x1) * 0.65, Math.abs(y2 - y1) * 0.45);
    if (Math.abs(y2 - y1) < 2) {
      return { path: `M ${x1} ${y1} L ${x2} ${y2}`, isFilledTapered: false };
    }
    const path = [
      `M ${x1} ${y1}`,
      `L ${midX - dirX * cut} ${y1}`,
      `L ${midX} ${y1 + dirY * cut}`,
      `L ${midX} ${y2 - dirY * cut}`,
      `L ${midX + dirX * cut} ${y2}`,
      `L ${x2} ${y2}`
    ].join(' ');
    return { path, isFilledTapered: false };
  }

  if (lineStyle === 'rounded-elbow') {
    const midX = x1 + (x2 - x1) * 0.45;
    const dirX = x2 >= x1 ? 1 : -1;
    const dirY = y2 >= y1 ? 1 : -1;
    const r = Math.min(8, Math.abs(midX - x1) * 0.7, Math.abs(y2 - y1) * 0.5);
    if (Math.abs(y2 - y1) < 2) {
      return { path: `M ${x1} ${y1} L ${x2} ${y2}`, isFilledTapered: false };
    }
    const path = [
      `M ${x1} ${y1}`,
      `L ${midX - dirX * r} ${y1}`,
      `Q ${midX} ${y1} ${midX} ${y1 + dirY * r}`,
      `L ${midX} ${y2 - dirY * r}`,
      `Q ${midX} ${y2} ${midX + dirX * r} ${y2}`,
      `L ${x2} ${y2}`
    ].join(' ');
    return { path, isFilledTapered: false };
  }

  if (lineStyle === 'dashed') {
    return {
      path: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`,
      isFilledTapered: false,
      strokeDasharray: '6 4'
    };
  }

  if (lineStyle === 'dotted') {
    return {
      path: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`,
      isFilledTapered: false,
      strokeDasharray: '1.5 4.5'
    };
  }

  // Default cubic bezier
  return {
    path: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`,
    isFilledTapered: false
  };
}

export function buildVerticalEdgePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  lineStyle: LineStyle,
  isTaperedRoot = false
): EdgePathResult {
  const dy = (y2 - y1) * 0.5;

  if (lineStyle === 'curve-tapered') {
    const w1 = isTaperedRoot ? 3.2 : 2.1;
    const w2 = 0.7;
    const path = [
      `M ${x1 - w1} ${y1}`,
      `C ${x1 - w1 * 0.7} ${y1 + dy}, ${x2 - w2} ${y2 - dy}, ${x2 - w2} ${y2}`,
      `L ${x2 + w2} ${y2}`,
      `C ${x2 + w2} ${y2 - dy}, ${x1 + w1 * 0.7} ${y1 + dy}, ${x1 + w1} ${y1}`,
      'Z'
    ].join(' ');
    return { path, isFilledTapered: true };
  }

  if (lineStyle === 'straight') {
    return { path: `M ${x1} ${y1} L ${x2} ${y2}`, isFilledTapered: false };
  }

  if (lineStyle === 'arc') {
    const ctrlX = x2;
    const ctrlY = y1 + (y2 - y1) * 0.25;
    return {
      path: `M ${x1} ${y1} Q ${ctrlX} ${ctrlY} ${x2} ${y2}`,
      isFilledTapered: false
    };
  }

  if (lineStyle === 'bezier') {
    return {
      path: `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`,
      isFilledTapered: false
    };
  }

  if (lineStyle === 'dashed') {
    return {
      path: `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`,
      isFilledTapered: false,
      strokeDasharray: '6 4'
    };
  }

  if (lineStyle === 'dotted') {
    return {
      path: `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`,
      isFilledTapered: false,
      strokeDasharray: '1.5 4.5'
    };
  }

  const midY = (y1 + y2) / 2;
  if (Math.abs(x2 - x1) < 2) {
    return { path: `M ${x1} ${y1} L ${x2} ${y2}`, isFilledTapered: false };
  }

  if (lineStyle === 'polyline') {
    return {
      path: `M ${x1} ${y1} L ${x1} ${midY} L ${x2} ${midY} L ${x2} ${y2}`,
      isFilledTapered: false
    };
  }

  if (lineStyle === 'chamfer') {
    const dirX = x2 >= x1 ? 1 : -1;
    const dirY = y2 >= y1 ? 1 : -1;
    const cut = Math.min(10, Math.abs(x2 - x1) * 0.45, Math.abs(midY - y1) * 0.65);
    return {
      path: [
        `M ${x1} ${y1}`,
        `L ${x1} ${midY - dirY * cut}`,
        `L ${x1 + dirX * cut} ${midY}`,
        `L ${x2 - dirX * cut} ${midY}`,
        `L ${x2} ${midY + dirY * cut}`,
        `L ${x2} ${y2}`
      ].join(' '),
      isFilledTapered: false
    };
  }

  const dirX = x2 >= x1 ? 1 : -1;
  const dirY = y2 >= y1 ? 1 : -1;
  const r = Math.min(8, Math.abs(x2 - x1) * 0.5, Math.abs(midY - y1) * 0.7);
  return {
    path: [
      `M ${x1} ${y1}`,
      `L ${x1} ${midY - dirY * r}`,
      `Q ${x1} ${midY} ${x1 + dirX * r} ${midY}`,
      `L ${x2 - dirX * r} ${midY}`,
      `Q ${x2} ${midY} ${x2} ${midY + dirY * r}`,
      `L ${x2} ${y2}`
    ].join(' '),
    isFilledTapered: false
  };
}
