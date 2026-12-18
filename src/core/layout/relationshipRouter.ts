import type { LayoutNode, LayoutRelationship, Relationship } from '../model/types';

interface Pt {
  x: number;
  y: number;
}

interface VisualBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  hwLeft: number;
  hwRight: number;
  hhTop: number;
  hhBottom: number;
}

function getNodeVisualBox(node: LayoutNode): VisualBox {
  const hasFoldBadge =
    Boolean(node.topic.folded) &&
    (node.topic.children?.attached?.length ?? 0) > 0 &&
    node.depth > 0 &&
    node.effectiveStructure !== 'fishbone-left' &&
    node.effectiveStructure !== 'fishbone-right' &&
    node.effectiveStructure !== 'timeline-horizontal';

  let extraLeft = 0;
  let extraRight = 0;
  let extraTop = 0;
  let extraBottom = 0;

  if (hasFoldBadge) {
    if (node.effectiveStructure === 'org-down') {
      extraBottom = 18;
    } else if (node.effectiveStructure === 'org-up') {
      extraTop = 18;
    } else if (node.side < 0) {
      extraLeft = 18;
    } else {
      extraRight = 18;
    }
  }

  const hwLeft = node.width / 2 + 2 + extraLeft;
  const hwRight = node.width / 2 + 2 + extraRight;
  const hhTop = node.height / 2 + 2 + extraTop;
  const hhBottom = node.height / 2 + 2 + extraBottom;

  return {
    minX: node.x - hwLeft,
    maxX: node.x + hwRight,
    minY: node.y - hhTop,
    maxY: node.y + hhBottom,
    hwLeft,
    hwRight,
    hhTop,
    hhBottom
  };
}

function anchorOnRectEdge(from: LayoutNode, to: LayoutNode): Pt {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return { x: from.x, y: from.y };
  const box = getNodeVisualBox(from);
  const hw = dx < 0 ? box.hwLeft : box.hwRight;
  const hh = dy < 0 ? box.hhTop : box.hhBottom;
  const scaleX = dx !== 0 ? hw / Math.abs(dx) : Infinity;
  const scaleY = dy !== 0 ? hh / Math.abs(dy) : Infinity;
  const t = Math.min(scaleX, scaleY);
  return {
    x: from.x + dx * t,
    y: from.y + dy * t
  };
}

function anchorOnSide(node: LayoutNode, sideDir: -1 | 1): Pt {
  const box = getNodeVisualBox(node);
  return {
    x: node.x + (sideDir > 0 ? box.hwRight : -box.hwLeft),
    y: node.y
  };
}

function cubicPoint(p1: Pt, cp1: Pt, cp2: Pt, p2: Pt, t: number): Pt {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return {
    x: mt2 * mt * p1.x + 3 * mt2 * t * cp1.x + 3 * mt * t2 * cp2.x + t2 * t * p2.x,
    y: mt2 * mt * p1.y + 3 * mt2 * t * cp1.y + 3 * mt * t2 * cp2.y + t2 * t * p2.y
  };
}

function rectOverlapsBox(
  cx: number,
  cy: number,
  w: number,
  h: number,
  box: VisualBox,
  pad = 4
): boolean {
  return (
    cx + w / 2 > box.minX - pad &&
    cx - w / 2 < box.maxX + pad &&
    cy + h / 2 > box.minY - pad &&
    cy - h / 2 < box.maxY + pad
  );
}

function scoreCandidate(
  p1: Pt,
  cp1: Pt,
  cp2: Pt,
  p2: Pt,
  n1: LayoutNode,
  n2: LayoutNode,
  checkNodes: LayoutNode[],
  labelW: number,
  labelH: number,
  tieBias: number
): number {
  const nodes = checkNodes.length > 0 ? checkNodes : [n1, n2];
  const boxes = nodes.map((n) => ({ id: n.id, box: getNodeVisualBox(n) }));
  let score = tieBias;

  const steps = 11;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const pt = cubicPoint(p1, cp1, cp2, p2, t);
    for (const item of boxes) {
      const isEndpoint = item.id === n1.id || item.id === n2.id;
      const pad = isEndpoint ? 0 : 4;
      if (
        pt.x >= item.box.minX - pad &&
        pt.x <= item.box.maxX + pad &&
        pt.y >= item.box.minY - pad &&
        pt.y <= item.box.maxY + pad
      ) {
        score += isEndpoint ? (t > 0.15 && t < 0.85 ? 18 : 2) : 24;
      }
    }
  }

  const labelPos = cubicPoint(p1, cp1, cp2, p2, 0.5);
  for (const item of boxes) {
    if (rectOverlapsBox(labelPos.x, labelPos.y, labelW, labelH, item.box, 4)) {
      score += 45;
    }
  }

  return score;
}

export function buildRelationshipLayout(
  rel: Relationship,
  n1: LayoutNode,
  n2: LayoutNode,
  defaultStroke = '#f59e0b',
  allNodes: LayoutNode[] = []
): LayoutRelationship {
  const labelW = rel.title ? Math.max(52, rel.title.length * 10 + 18) : 28;
  const labelH = rel.title ? 22 : 14;

  let chosenP1: Pt;
  let chosenP2: Pt;
  let cp1: Pt;
  let cp2: Pt;

  if (rel.controlPoint1 || rel.controlPoint2) {
    chosenP1 = anchorOnRectEdge(n1, n2);
    chosenP2 = anchorOnRectEdge(n2, n1);
    const dx = chosenP2.x - chosenP1.x;
    const dy = chosenP2.y - chosenP1.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const arc = Math.min(90, Math.max(42, len * 0.25));

    cp1 = rel.controlPoint1
      ? { x: chosenP1.x + rel.controlPoint1.x, y: chosenP1.y + rel.controlPoint1.y }
      : { x: chosenP1.x + dx * 0.28 + nx * arc, y: chosenP1.y + dy * 0.28 + ny * arc };

    cp2 = rel.controlPoint2
      ? { x: chosenP2.x + rel.controlPoint2.x, y: chosenP2.y + rel.controlPoint2.y }
      : { x: chosenP1.x + dx * 0.72 + nx * arc, y: chosenP1.y + dy * 0.72 + ny * arc };
  } else {
    interface RouteCand {
      p1: Pt;
      p2: Pt;
      cp1: Pt;
      cp2: Pt;
      bias: number;
    }
    const candidates: RouteCand[] = [];

    const tightVerticalStack =
      Math.abs(n1.x - n2.x) < (n1.width + n2.width) * 0.55 &&
      Math.abs(n1.y - n2.y) < (n1.height + n2.height) * 0.5 + 95;

    if (tightVerticalStack) {
      const outDir: -1 | 1 = n1.side + n2.side < 0 ? -1 : 1;
      const sideDirs: Array<{ dir: -1 | 1; bias: number }> = [
        { dir: outDir, bias: 0 },
        { dir: (outDir === 1 ? -1 : 1) as -1 | 1, bias: 1.5 }
      ];
      for (const { dir, bias } of sideDirs) {
        const sp1 = anchorOnSide(n1, dir);
        const sp2 = anchorOnSide(n2, dir);
        const outArc = Math.max(68, Math.min(124, Math.abs(sp2.y - sp1.y) * 0.65 + 48));
        const arcX = dir > 0 ? Math.max(sp1.x, sp2.x) + outArc : Math.min(sp1.x, sp2.x) - outArc;
        candidates.push({
          p1: sp1,
          p2: sp2,
          cp1: { x: arcX, y: sp1.y },
          cp2: { x: arcX, y: sp2.y },
          bias
        });
      }
    }

    const baseP1 = anchorOnRectEdge(n1, n2);
    const baseP2 = anchorOnRectEdge(n2, n1);
    const dx = baseP2.x - baseP1.x;
    const dy = baseP2.y - baseP1.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const baseArc = Math.min(90, Math.max(42, len * 0.25));

    const arcScales = [
      { mult: 1, bias: 0.2 },
      { mult: 1.55, bias: 0.8 },
      { mult: 2.15, bias: 1.6 },
      { mult: 2.8, bias: 2.4 }
    ];
    for (const { mult, bias } of arcScales) {
      for (const dir of [1, -1] as const) {
        const a = baseArc * mult * dir;
        candidates.push({
          p1: baseP1,
          p2: baseP2,
          cp1: { x: baseP1.x + dx * 0.28 + nx * a, y: baseP1.y + dy * 0.28 + ny * a },
          cp2: { x: baseP1.x + dx * 0.72 + nx * a, y: baseP1.y + dy * 0.72 + ny * a },
          bias: bias + (dir === 1 ? 0 : 0.05) + (tightVerticalStack ? 2 : 0)
        });
      }
    }

    let bestCand = candidates[0];
    let bestScore = Infinity;
    for (const c of candidates) {
      const s = scoreCandidate(c.p1, c.cp1, c.cp2, c.p2, n1, n2, allNodes, labelW, labelH, c.bias);
      if (s < bestScore) {
        bestScore = s;
        bestCand = c;
      }
    }

    chosenP1 = bestCand.p1;
    chosenP2 = bestCand.p2;
    cp1 = bestCand.cp1;
    cp2 = bestCand.cp2;
  }

  const lineType = rel.lineType || 'bezier';
  let path: string;
  let labelPos: Pt;

  if (lineType === 'straight') {
    const p1 = anchorOnRectEdge(n1, n2);
    const p2 = anchorOnRectEdge(n2, n1);
    chosenP1 = p1;
    chosenP2 = p2;
    cp1 = { x: p1.x + (p2.x - p1.x) * 0.33, y: p1.y + (p2.y - p1.y) * 0.33 };
    cp2 = { x: p1.x + (p2.x - p1.x) * 0.67, y: p1.y + (p2.y - p1.y) * 0.67 };
    path = `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} L ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    labelPos = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  } else if (lineType === 'polyline' || lineType === 'rounded-elbow') {
    const p1 = anchorOnRectEdge(n1, n2);
    const p2 = anchorOnRectEdge(n2, n1);
    chosenP1 = p1;
    chosenP2 = p2;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const horizFirst = Math.abs(dx) >= Math.abs(dy);

    if (horizFirst) {
      const midX = (p1.x + p2.x) / 2;
      cp1 = { x: midX, y: p1.y };
      cp2 = { x: midX, y: p2.y };
      if (lineType === 'polyline' || Math.abs(dy) < 4 || Math.abs(dx) < 4) {
        path = `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} L ${midX.toFixed(1)} ${p1.y.toFixed(1)} L ${midX.toFixed(1)} ${p2.y.toFixed(1)} L ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
      } else {
        const dirX = dx >= 0 ? 1 : -1;
        const dirY = dy >= 0 ? 1 : -1;
        const r = Math.min(10, Math.abs(dx) * 0.25, Math.abs(dy) * 0.45);
        path = [
          `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`,
          `L ${(midX - dirX * r).toFixed(1)} ${p1.y.toFixed(1)}`,
          `Q ${midX.toFixed(1)} ${p1.y.toFixed(1)} ${midX.toFixed(1)} ${(p1.y + dirY * r).toFixed(1)}`,
          `L ${midX.toFixed(1)} ${(p2.y - dirY * r).toFixed(1)}`,
          `Q ${midX.toFixed(1)} ${p2.y.toFixed(1)} ${(midX + dirX * r).toFixed(1)} ${p2.y.toFixed(1)}`,
          `L ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
        ].join(' ');
      }
      labelPos = { x: midX, y: (p1.y + p2.y) / 2 };
    } else {
      const midY = (p1.y + p2.y) / 2;
      cp1 = { x: p1.x, y: midY };
      cp2 = { x: p2.x, y: midY };
      if (lineType === 'polyline' || Math.abs(dx) < 4 || Math.abs(dy) < 4) {
        path = `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} L ${p1.x.toFixed(1)} ${midY.toFixed(1)} L ${p2.x.toFixed(1)} ${midY.toFixed(1)} L ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
      } else {
        const dirX = dx >= 0 ? 1 : -1;
        const dirY = dy >= 0 ? 1 : -1;
        const r = Math.min(10, Math.abs(dy) * 0.25, Math.abs(dx) * 0.45);
        path = [
          `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`,
          `L ${p1.x.toFixed(1)} ${(midY - dirY * r).toFixed(1)}`,
          `Q ${p1.x.toFixed(1)} ${midY.toFixed(1)} ${(p1.x + dirX * r).toFixed(1)} ${midY.toFixed(1)}`,
          `L ${(p2.x - dirX * r).toFixed(1)} ${midY.toFixed(1)}`,
          `Q ${p2.x.toFixed(1)} ${midY.toFixed(1)} ${p2.x.toFixed(1)} ${(midY + dirY * r).toFixed(1)}`,
          `L ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
        ].join(' ');
      }
      labelPos = { x: (p1.x + p2.x) / 2, y: midY };
    }
  } else {
    path = `M ${chosenP1.x.toFixed(1)} ${chosenP1.y.toFixed(1)} C ${cp1.x.toFixed(1)} ${cp1.y.toFixed(1)}, ${cp2.x.toFixed(1)} ${cp2.y.toFixed(1)}, ${chosenP2.x.toFixed(1)} ${chosenP2.y.toFixed(1)}`;
    // Midpoint t=0.5 of cubic bezier
    labelPos = cubicPoint(chosenP1, cp1, cp2, chosenP2, 0.5);
  }

  return {
    id: rel.id,
    relationship: rel,
    path,
    x1: chosenP1.x,
    y1: chosenP1.y,
    x2: chosenP2.x,
    y2: chosenP2.y,
    cp1,
    cp2,
    labelPos,
    stroke: rel.stroke || defaultStroke,
    strokeWidth: rel.strokeWidth || 2,
    strokeDasharray: rel.strokeDasharray ?? '6 4'
  };
}
