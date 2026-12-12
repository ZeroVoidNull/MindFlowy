import type { Summary } from '../model/types';

export function buildSummaryBracePath(
  braceX: number,
  minY: number,
  maxY: number,
  direction: -1 | 1,
  braceStyle: Summary['braceStyle'] = 'curly'
): { bracePath: string; tipX: number; midY: number } {
  const midY = (minY + maxY) / 2;
  const span = Math.max(16, maxY - minY);
  const arm = Math.min(12, span * 0.25);
  const tipX = braceX + direction * 9;

  if (braceStyle === 'square') {
    const bracePath = `M ${braceX - direction * 7} ${minY} H ${braceX} V ${maxY} H ${braceX - direction * 7} M ${braceX} ${midY} H ${tipX}`;
    return { bracePath, tipX, midY };
  }

  if (braceStyle === 'round') {
    const bracePath = `M ${braceX - direction * 7} ${minY} Q ${braceX + direction * 4} ${midY} ${braceX - direction * 7} ${maxY} M ${braceX - direction * 1.5} ${midY} H ${tipX}`;
    return { bracePath, tipX, midY };
  }

  // Default curly brace
  const bracePath = [
    `M ${braceX - direction * 6} ${minY}`,
    `Q ${braceX} ${minY} ${braceX} ${minY + arm}`,
    `L ${braceX} ${midY - arm * 0.7}`,
    `Q ${braceX} ${midY} ${tipX} ${midY}`,
    `Q ${braceX} ${midY} ${braceX} ${midY + arm * 0.7}`,
    `L ${braceX} ${maxY - arm}`,
    `Q ${braceX} ${maxY} ${braceX - direction * 6} ${maxY}`
  ].join(' ');
  return { bracePath, tipX, midY };
}
