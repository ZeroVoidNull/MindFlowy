import type { Boundary } from '../model/types';

export function buildBoundaryPath(
  x: number,
  y: number,
  w: number,
  h: number,
  shape: Boundary['shape'] = 'rounded-rect'
): string {
  if (shape === 'rect') {
    return `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`;
  }
  if (shape === 'wave') {
    const step = 18;
    const amp = 4;
    const pts: string[] = [`M ${x} ${y}`];
    for (let cx = x; cx < x + w; cx += step) {
      const nx = Math.min(x + w, cx + step);
      const mid = (cx + nx) / 2;
      pts.push(`Q ${mid} ${y - amp} ${nx} ${y}`);
    }
    for (let cy = y; cy < y + h; cy += step) {
      const ny = Math.min(y + h, cy + step);
      const mid = (cy + ny) / 2;
      pts.push(`Q ${x + w + amp} ${mid} ${x + w} ${ny}`);
    }
    for (let cx = x + w; cx > x; cx -= step) {
      const nx = Math.max(x, cx - step);
      const mid = (cx + nx) / 2;
      pts.push(`Q ${mid} ${y + h + amp} ${nx} ${y + h}`);
    }
    for (let cy = y + h; cy > y; cy -= step) {
      const ny = Math.max(y, cy - step);
      const mid = (cy + ny) / 2;
      pts.push(`Q ${x - amp} ${mid} ${x} ${ny}`);
    }
    pts.push('Z');
    return pts.join(' ');
  }
  if (shape === 'scallop') {
    const step = 20;
    const amp = 6;
    const pts: string[] = [`M ${x} ${y}`];
    for (let cx = x; cx < x + w; cx += step) {
      const nx = Math.min(x + w, cx + step);
      const mid = (cx + nx) / 2;
      pts.push(`Q ${mid} ${y - amp} ${nx} ${y}`);
    }
    for (let cy = y; cy < y + h; cy += step) {
      const ny = Math.min(y + h, cy + step);
      const mid = (cy + ny) / 2;
      pts.push(`Q ${x + w + amp} ${mid} ${x + w} ${ny}`);
    }
    for (let cx = x + w; cx > x; cx -= step) {
      const nx = Math.max(x, cx - step);
      const mid = (cx + nx) / 2;
      pts.push(`Q ${mid} ${y + h + amp} ${nx} ${y + h}`);
    }
    for (let cy = y + h; cy > y; cy -= step) {
      const ny = Math.max(y, cy - step);
      const mid = (cy + ny) / 2;
      pts.push(`Q ${x - amp} ${mid} ${x} ${ny}`);
    }
    pts.push('Z');
    return pts.join(' ');
  }

  const r = Math.min(14, w / 4, h / 4);
  return `M ${x + r} ${y} H ${x + w - r} Q ${x + w} ${y} ${x + w} ${y + r} V ${y + h - r} Q ${x + w} ${y + h} ${x + w - r} ${y + h} H ${x + r} Q ${x} ${y + h} ${x} ${y + h - r} V ${y + r} Q ${x} ${y} ${x + r} ${y} Z`;
}
