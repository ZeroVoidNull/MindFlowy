import type { LineStyle } from '../model/types';

export function buildHorizEdgePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  lineStyle: LineStyle,
  isTaperedRoot: boolean
): { path: string; isFilledTapered: boolean } {
  const dx = (x2 - x1) * 0.52;

  if (isTaperedRoot || lineStyle === 'curve-tapered') {
    const w1 = isTaperedRoot ? 3.4 : 2.1;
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

  if (lineStyle === 'polyline') {
    const midX = x1 + (x2 - x1) * 0.45;
    return {
      path: `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`,
      isFilledTapered: false
    };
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
  lineStyle: LineStyle
): string {
  if (lineStyle === 'straight') {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  if (lineStyle === 'bezier' || lineStyle === 'curve-tapered') {
    const dy = (y2 - y1) * 0.5;
    return `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`;
  }
  const midY = (y1 + y2) / 2;
  if (Math.abs(x2 - x1) < 2) {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  if (lineStyle === 'polyline') {
    return `M ${x1} ${y1} L ${x1} ${midY} L ${x2} ${midY} L ${x2} ${y2}`;
  }
  const dirX = x2 >= x1 ? 1 : -1;
  const dirY = y2 >= y1 ? 1 : -1;
  const r = Math.min(8, Math.abs(x2 - x1) * 0.5, Math.abs(midY - y1) * 0.7);
  return [
    `M ${x1} ${y1}`,
    `L ${x1} ${midY - dirY * r}`,
    `Q ${x1} ${midY} ${x1 + dirX * r} ${midY}`,
    `L ${x2 - dirX * r} ${midY}`,
    `Q ${x2} ${midY} ${x2} ${midY + dirY * r}`,
    `L ${x2} ${y2}`
  ].join(' ');
}
