import type { LayoutCallout, LayoutNode } from '../model/types';
import { wrapTextLines } from './measure';

/**
 * Computes positioned Callout speech-bubble geometry attached above each topic that defines `topic.callout`.
 */
export function buildCalloutLayouts(nodes: LayoutNode[]): LayoutCallout[] {
  const callouts: LayoutCallout[] = [];

  for (const node of nodes) {
    const cal = node.topic.callout;
    if (!cal || !cal.title.trim()) continue;

    const fontSize = 12;
    const { lines, textWidth, textHeight } = wrapTextLines(cal.title, fontSize, 'normal', 180);
    const padX = 11;
    const padY = 6;
    const width = Math.max(48, textWidth + padX * 2);
    const height = Math.max(26, textHeight + padY * 2);

    const offsetX = cal.position?.x ?? (node.side < 0 ? -18 : 18);
    const offsetY = cal.position?.y ?? -(node.height / 2 + height / 2 + 16);

    const cx = node.x + offsetX;
    const cy = node.y + offsetY;
    const left = cx - width / 2;
    const top = cy - height / 2;
    const right = left + width;
    const bottom = top + height;
    const r = 8;

    // Speech bubble pointer pointing toward the parent topic top/bottom edge
    const isAbove = cy <= node.y;
    const tipX = Math.max(left + r + 8, Math.min(right - r - 8, node.x));
    const tipY = isAbove ? node.y - node.height / 2 - 2 : node.y + node.height / 2 + 2;
    const baseHalf = 6;

    let path: string;
    if (isAbove) {
      path = [
        `M ${left + r} ${top}`,
        `L ${right - r} ${top}`,
        `Q ${right} ${top} ${right} ${top + r}`,
        `L ${right} ${bottom - r}`,
        `Q ${right} ${bottom} ${right - r} ${bottom}`,
        `L ${tipX + baseHalf} ${bottom}`,
        `L ${tipX} ${tipY}`,
        `L ${tipX - baseHalf} ${bottom}`,
        `L ${left + r} ${bottom}`,
        `Q ${left} ${bottom} ${left} ${bottom - r}`,
        `L ${left} ${top + r}`,
        `Q ${left} ${top} ${left + r} ${top}`,
        'Z'
      ].join(' ');
    } else {
      path = [
        `M ${left + r} ${top}`,
        `L ${tipX - baseHalf} ${top}`,
        `L ${tipX} ${tipY}`,
        `L ${tipX + baseHalf} ${top}`,
        `L ${right - r} ${top}`,
        `Q ${right} ${top} ${right} ${top + r}`,
        `L ${right} ${bottom - r}`,
        `Q ${right} ${bottom} ${right - r} ${bottom}`,
        `L ${left + r} ${bottom}`,
        `Q ${left} ${bottom} ${left} ${bottom - r}`,
        `L ${left} ${top + r}`,
        `Q ${left} ${top} ${left + r} ${top}`,
        'Z'
      ].join(' ');
    }

    callouts.push({
      id: cal.id,
      topicId: node.id,
      callout: cal,
      x: cx,
      y: cy,
      width,
      height,
      path,
      fill: cal.fill || '#fef3c7',
      stroke: cal.stroke || '#f59e0b',
      textColor: cal.textColor || '#92400e',
      lines
    });
  }

  return callouts;
}
