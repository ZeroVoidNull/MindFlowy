import { t } from '../i18n';
import { canMoveTopic, findTopicWithParent } from '../model/treeUtils';
import type { LayoutNode, LayoutResult, Topic } from '../model/types';

export type DropMode = 'inside' | 'before' | 'after' | 'detach' | 'cancel';

export type DragDropPreview =
  | {
      kind: 'inside';
      growthAxis: 'horizontal' | 'vertical';
      parentAnchor: { x: number; y: number };
      slotCenter: { x: number; y: number };
      slotWidth: number;
      slotHeight: number;
      label: string;
    }
  | {
      kind: 'sibling';
      parentAnchor?: { x: number; y: number };
      lineStart: { x: number; y: number };
      lineEnd: { x: number; y: number };
      label: string;
    }
  | { kind: 'detach'; label: string }
  | { kind: 'cancel'; label: string };

export interface DragDropTarget {
  mode: DropMode;
  targetId: string | null;
  preferredSide?: 'left' | 'right';
  /** Visual slot / insertion geometry in world coordinates for SVG preview */
  preview: DragDropPreview;
}

export interface ResolveDragOptions {
  dragDetachEnabled?: boolean;
  sourceIds?: string[];
}

function collectSubtreeIds(topic: Topic, out: Set<string>): void {
  out.add(topic.id);
  for (const c of topic.children?.attached || []) collectSubtreeIds(c, out);
  for (const s of topic.children?.summary || []) collectSubtreeIds(s, out);
  for (const d of topic.children?.detached || []) collectSubtreeIds(d, out);
}

function rectsOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  pad = 8
): boolean {
  return (
    Math.abs(ax - bx) < (aw + bw) / 2 + pad &&
    Math.abs(ay - by) < (ah + bh) / 2 + pad
  );
}

function truncateLabelTitle(title: string, maxLen = 10): string {
  const clean = (title || t('defaults.untitledTopic')).trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen)}…`;
}

export function isHorizontalSiblingLayout(node: LayoutNode, layout: LayoutResult): boolean {
  if (!node.parentId) return false;
  const parent = layout.nodeMap[node.parentId];
  if (!parent) return false;
  const ps = parent.effectiveStructure;
  if (ps === 'org-down' || ps === 'org-up') return true;
  if (ps === 'timeline-horizontal' && parent.depth === 0) return true;
  return false;
}

export function getChildGrowthVector(
  node: LayoutNode,
  worldX: number
): { dx: -1 | 0 | 1; dy: -1 | 0 | 1; side?: 'left' | 'right' } {
  if (node.depth === 0 && node.effectiveStructure === 'mind-map') {
    const dx: -1 | 1 = worldX < node.x ? -1 : 1;
    return { dx, dy: 0, side: dx < 0 ? 'left' : 'right' };
  }
  if (node.effectiveStructure === 'org-down') {
    return { dx: 0, dy: 1 };
  }
  if (node.effectiveStructure === 'org-up') {
    return { dx: 0, dy: -1 };
  }
  if (node.effectiveStructure === 'logic-left' || node.effectiveStructure === 'fishbone-left') {
    return { dx: -1, dy: 0 };
  }
  if (
    node.effectiveStructure === 'logic-right' ||
    node.effectiveStructure === 'tree-right' ||
    node.effectiveStructure === 'fishbone-right'
  ) {
    return { dx: 1, dy: 0 };
  }
  if (node.effectiveStructure === 'timeline-horizontal') {
    if (node.depth === 0) return { dx: 1, dy: 0 };
    return { dx: 0, dy: node.y < 0 ? -1 : 1 };
  }
  return { dx: node.side < 0 ? -1 : 1, dy: 0 };
}

function buildInsidePreview(
  target: LayoutNode,
  dx: -1 | 0 | 1,
  dy: -1 | 0 | 1,
  layout: LayoutResult,
  excludeIds: ReadonlySet<string>,
  preferredSide?: 'left' | 'right'
): DragDropPreview {
  const slotWidth = 84;
  const slotHeight = 24;
  const gap = 34;
  const growthAxis: 'horizontal' | 'vertical' = dx !== 0 ? 'horizontal' : 'vertical';

  const obstacles = layout.nodes;
  const hasCollision = (cx: number, cy: number): boolean =>
    obstacles.some((o) =>
      rectsOverlap(cx, cy, slotWidth, slotHeight, o.x, o.y, o.width, o.height, 8)
    );
  const wireCrossesObstacle = (cx: number, cy: number): boolean => {
    const midX = (parentAnchor.x + cx) / 2;
    const midY = (parentAnchor.y + cy) / 2;
    return obstacles.some(
      (o) =>
        o.id !== target.id &&
        midX >= o.x - o.width / 2 - 4 &&
        midX <= o.x + o.width / 2 + 4 &&
        midY >= o.y - o.height / 2 - 4 &&
        midY <= o.y + o.height / 2 + 4
    );
  };

  let parentAnchor: { x: number; y: number };
  let baseX: number;
  let baseY: number;

  if (dx !== 0) {
    parentAnchor = {
      x: target.x + dx * (target.width / 2),
      y: target.y
    };
    const existingChildren = layout.nodes.filter((n) => {
      if (n.parentId !== target.id || n.isDetached || n.isSummary || excludeIds.has(n.id)) {
        return false;
      }
      if (target.depth === 0 && target.effectiveStructure === 'mind-map') {
        return dx < 0 ? n.side < 0 : n.side >= 0;
      }
      return dx > 0 ? n.x >= target.x : n.x <= target.x;
    });

    if (existingChildren.length > 0) {
      if (dx > 0) {
        const colEdge = Math.min(...existingChildren.map((c) => c.x - c.width / 2));
        baseX = Math.max(parentAnchor.x + 24, colEdge) + slotWidth / 2;
      } else {
        const colEdge = Math.max(...existingChildren.map((c) => c.x + c.width / 2));
        baseX = Math.min(parentAnchor.x - 24, colEdge) - slotWidth / 2;
      }
      const maxBottom = Math.max(...existingChildren.map((c) => c.y + c.height / 2));
      baseY = maxBottom + 12 + slotHeight / 2;
    } else {
      baseX = parentAnchor.x + dx * (gap + slotWidth / 2);
      baseY = target.y;
    }
  } else {
    const dirY: -1 | 1 = dy < 0 ? -1 : 1;
    parentAnchor = {
      x: target.x,
      y: target.y + dirY * (target.height / 2)
    };
    const existingChildren = layout.nodes.filter((n) => {
      if (n.parentId !== target.id || n.isDetached || n.isSummary || excludeIds.has(n.id)) {
        return false;
      }
      return dirY > 0 ? n.y >= target.y : n.y <= target.y;
    });

    if (existingChildren.length > 0) {
      if (dirY > 0) {
        const rowEdge = Math.min(...existingChildren.map((c) => c.y - c.height / 2));
        baseY = Math.max(parentAnchor.y + 24, rowEdge) + slotHeight / 2;
      } else {
        const rowEdge = Math.max(...existingChildren.map((c) => c.y + c.height / 2));
        baseY = Math.min(parentAnchor.y - 24, rowEdge) - slotHeight / 2;
      }
      const maxRight = Math.max(...existingChildren.map((c) => c.x + c.width / 2));
      baseX = maxRight + 14 + slotWidth / 2;
    } else {
      baseX = target.x;
      baseY = parentAnchor.y + dirY * (gap + slotHeight / 2);
    }
  }

  let slotCenter = { x: baseX, y: baseY };
  if (hasCollision(slotCenter.x, slotCenter.y) || wireCrossesObstacle(slotCenter.x, slotCenter.y)) {
    let resolved: { x: number; y: number } | null = null;
    let fallbackNoOverlap: { x: number; y: number } | null = null;
    const outDirX = dx;
    const outDirY = dx === 0 ? (dy < 0 ? -1 : 1) : 0;

    const consider = (cx: number, cy: number): boolean => {
      if (hasCollision(cx, cy)) return false;
      if (!fallbackNoOverlap) fallbackNoOverlap = { x: cx, y: cy };
      if (!wireCrossesObstacle(cx, cy)) {
        resolved = { x: cx, y: cy };
        return true;
      }
      return false;
    };

    for (let ring = 0; ring <= 8 && !resolved; ring++) {
      const cxBase = baseX + outDirX * ring * 18;
      const cyBase = baseY + outDirY * ring * 18;
      if (consider(cxBase, cyBase)) break;
      for (let step = 1; step <= 22; step++) {
        const offset = step * 14;
        if (growthAxis === 'horizontal') {
          if (consider(cxBase, cyBase + offset)) break;
          if (consider(cxBase, cyBase - offset)) break;
        } else {
          if (consider(cxBase + offset, cyBase)) break;
          if (consider(cxBase - offset, cyBase)) break;
        }
      }
    }
    if (resolved) {
      slotCenter = resolved;
    } else if (fallbackNoOverlap) {
      slotCenter = fallbackNoOverlap;
    }
  }

  let label = t('dragDrop.mergeInto', { title: truncateLabelTitle(target.topic.title) });
  if (target.depth === 0 && target.effectiveStructure === 'mind-map' && preferredSide) {
    label = preferredSide === 'left' ? t('dragDrop.mergeLeft') : t('dragDrop.mergeRight');
  }

  return {
    kind: 'inside',
    growthAxis,
    parentAnchor,
    slotCenter,
    slotWidth,
    slotHeight,
    label
  };
}

function buildSiblingPreview(
  target: LayoutNode,
  mode: 'before' | 'after',
  horizontalSibling: boolean,
  layout: LayoutResult
): DragDropPreview {
  const parent = target.parentId ? layout.nodeMap[target.parentId] : undefined;
  const isMindMapRootChild = parent?.depth === 0 && parent.effectiveStructure === 'mind-map';
  const siblings = layout.nodes
    .filter(
      (n) =>
        !n.isDetached &&
        !n.isSummary &&
        n.parentId === target.parentId &&
        (!isMindMapRootChild || (n.side >= 0) === (target.side >= 0))
    )
    .sort((a, b) => (horizontalSibling ? a.x - b.x : a.y - b.y));
  const idx = siblings.findIndex((n) => n.id === target.id);
  const adj =
    idx >= 0
      ? mode === 'before'
        ? siblings[idx - 1]
        : siblings[idx + 1]
      : undefined;

  if (horizontalSibling) {
    let barX =
      mode === 'before'
        ? target.x - target.width / 2 - 8
        : target.x + target.width / 2 + 8;
    if (adj) {
      if (mode === 'before') {
        const adjEdge = adj.x + adj.width / 2;
        const targetEdge = target.x - target.width / 2;
        if (adjEdge < targetEdge) barX = (adjEdge + targetEdge) / 2;
      } else {
        const targetEdge = target.x + target.width / 2;
        const adjEdge = adj.x - adj.width / 2;
        if (targetEdge < adjEdge) barX = (targetEdge + adjEdge) / 2;
      }
    }
    const halfSpan = Math.max(18, target.height / 2 + 4);
    const lineStart = { x: barX, y: target.y - halfSpan };
    const lineEnd = { x: barX, y: target.y + halfSpan };

    let parentAnchor: { x: number; y: number } | undefined;
    if (parent) {
      const dirY = target.y >= parent.y ? 1 : -1;
      parentAnchor = {
        x: parent.x,
        y: parent.y + dirY * (parent.height / 2)
      };
    }

    return {
      kind: 'sibling',
      parentAnchor,
      lineStart,
      lineEnd,
      label: mode === 'before' ? t('dragDrop.insertLeft') : t('dragDrop.insertRight')
    };
  }

  let barY =
    mode === 'before'
      ? target.y - target.height / 2 - 7
      : target.y + target.height / 2 + 7;
  if (adj) {
    if (mode === 'before') {
      const adjEdge = adj.y + adj.height / 2;
      const targetEdge = target.y - target.height / 2;
      if (adjEdge < targetEdge) barY = (adjEdge + targetEdge) / 2;
    } else {
      const targetEdge = target.y + target.height / 2;
      const adjEdge = adj.y - adj.height / 2;
      if (targetEdge < adjEdge) barY = (targetEdge + adjEdge) / 2;
    }
  }
  const lineStart = { x: target.x - Math.max(36, target.width / 2 + 4), y: barY };
  const lineEnd = { x: target.x + Math.max(36, target.width / 2 + 4), y: barY };

  let parentAnchor: { x: number; y: number } | undefined;
  if (parent) {
    const dirX = target.x >= parent.x ? 1 : -1;
    parentAnchor = {
      x: parent.x + dirX * (parent.width / 2),
      y: parent.y
    };
  }

  return {
    kind: 'sibling',
    parentAnchor,
    lineStart,
    lineEnd,
    label: mode === 'before' ? t('dragDrop.insertAbove') : t('dragDrop.insertBelow')
  };
}

export function resolveDragTarget(
  worldPos: { x: number; y: number },
  sourceId: string,
  sourceIsDetached: boolean,
  rootTopic: Topic,
  layout: LayoutResult,
  options: ResolveDragOptions = {}
): DragDropTarget {
  const effectiveSourceIds =
    options.sourceIds && options.sourceIds.length > 0
      ? Array.from(new Set(options.sourceIds))
      : [sourceId];

  const excludeIds = new Set<string>(effectiveSourceIds);
  for (const sid of effectiveSourceIds) {
    const srcTopic = findTopicWithParent(rootTopic, sid)?.topic;
    if (srcTopic) collectSubtreeIds(srcTopic, excludeIds);
  }

  const validInsideCandidates: LayoutNode[] = [];
  const validSiblingCandidates: LayoutNode[] = [];

  for (const cand of layout.nodes) {
    if (cand.isSummary || excludeIds.has(cand.id)) continue;

    if (effectiveSourceIds.every((sid) => canMoveTopic(rootTopic, sid, cand.id))) {
      validInsideCandidates.push(cand);
    }
    if (
      !cand.isDetached &&
      cand.parentId !== null &&
      effectiveSourceIds.every((sid) => canMoveTopic(rootTopic, sid, cand.parentId!))
    ) {
      validSiblingCandidates.push(cand);
    }
  }

  // Tier 1: Direct Node Body Hit (nearest candidate by center distance)
  let bestBodyCand: LayoutNode | null = null;
  let bestBodyDist = Infinity;

  for (const cand of validInsideCandidates) {
    const left = cand.x - cand.width / 2 - 4;
    const right = cand.x + cand.width / 2 + 4;
    const top = cand.y - cand.height / 2 - 2;
    const bottom = cand.y + cand.height / 2 + 2;

    if (worldPos.x >= left && worldPos.x <= right && worldPos.y >= top && worldPos.y <= bottom) {
      const dist = Math.hypot(worldPos.x - cand.x, worldPos.y - cand.y);
      if (dist < bestBodyDist) {
        bestBodyDist = dist;
        bestBodyCand = cand;
      }
    }
  }

  if (bestBodyCand) {
    const growth = getChildGrowthVector(bestBodyCand, worldPos.x);
    if (bestBodyCand.depth === 0 || bestBodyCand.isDetached) {
      return {
        mode: 'inside',
        targetId: bestBodyCand.id,
        preferredSide: growth.side,
        preview: buildInsidePreview(bestBodyCand, growth.dx, growth.dy, layout, excludeIds, growth.side)
      };
    }

    const horizSibling = isHorizontalSiblingLayout(bestBodyCand, layout);
    const canBeSiblingTarget = validSiblingCandidates.some((s) => s.id === bestBodyCand!.id);
    if (canBeSiblingTarget) {
      if (horizSibling) {
        const leftEdge = bestBodyCand.x - bestBodyCand.width / 2;
        const rightEdge = bestBodyCand.x + bestBodyCand.width / 2;
        const strip = Math.min(14, bestBodyCand.width * 0.18);
        if (worldPos.x < leftEdge + strip) {
          return {
            mode: 'before',
            targetId: bestBodyCand.id,
            preview: buildSiblingPreview(bestBodyCand, 'before', true, layout)
          };
        }
        if (worldPos.x > rightEdge - strip) {
          return {
            mode: 'after',
            targetId: bestBodyCand.id,
            preview: buildSiblingPreview(bestBodyCand, 'after', true, layout)
          };
        }
      } else {
        const topEdge = bestBodyCand.y - bestBodyCand.height / 2;
        const bottomEdge = bestBodyCand.y + bestBodyCand.height / 2;
        const strip = Math.min(7, bestBodyCand.height * 0.18);
        if (worldPos.y < topEdge + strip) {
          return {
            mode: 'before',
            targetId: bestBodyCand.id,
            preview: buildSiblingPreview(bestBodyCand, 'before', false, layout)
          };
        }
        if (worldPos.y > bottomEdge - strip) {
          return {
            mode: 'after',
            targetId: bestBodyCand.id,
            preview: buildSiblingPreview(bestBodyCand, 'after', false, layout)
          };
        }
      }
    }

    return {
      mode: 'inside',
      targetId: bestBodyCand.id,
      preferredSide: growth.side,
      preview: buildInsidePreview(bestBodyCand, growth.dx, growth.dy, layout, excludeIds, growth.side)
    };
  }

  // Tier 2: Child-Subset Extension Zone & Sibling Gap Zone (lowest score wins)
  let bestTier2Score = Infinity;
  let bestTier2Target: DragDropTarget | null = null;

  for (const cand of validInsideCandidates) {
    const left = cand.x - cand.width / 2;
    const right = cand.x + cand.width / 2;
    const top = cand.y - cand.height / 2;
    const bottom = cand.y + cand.height / 2;

    if (cand.depth === 0 && cand.effectiveStructure === 'mind-map') {
      if (
        worldPos.x >= left - 110 &&
        worldPos.x < left - 4 &&
        worldPos.y >= top - 16 &&
        worldPos.y <= bottom + 16
      ) {
        const score = (left - worldPos.x) * 0.7 + Math.abs(worldPos.y - cand.y) * 1.45;
        if (score < bestTier2Score) {
          bestTier2Score = score;
          bestTier2Target = {
            mode: 'inside',
            targetId: cand.id,
            preferredSide: 'left',
            preview: buildInsidePreview(cand, -1, 0, layout, excludeIds, 'left')
          };
        }
      }
      if (
        worldPos.x > right + 4 &&
        worldPos.x <= right + 110 &&
        worldPos.y >= top - 16 &&
        worldPos.y <= bottom + 16
      ) {
        const score = (worldPos.x - right) * 0.7 + Math.abs(worldPos.y - cand.y) * 1.45;
        if (score < bestTier2Score) {
          bestTier2Score = score;
          bestTier2Target = {
            mode: 'inside',
            targetId: cand.id,
            preferredSide: 'right',
            preview: buildInsidePreview(cand, 1, 0, layout, excludeIds, 'right')
          };
        }
      }
      continue;
    }

    const growth = getChildGrowthVector(cand, worldPos.x);
    if (growth.dx === 1) {
      if (
        worldPos.x > right + 4 &&
        worldPos.x <= right + 108 &&
        worldPos.y >= top - 12 &&
        worldPos.y <= bottom + 12
      ) {
        const score = (worldPos.x - right) * 0.7 + Math.abs(worldPos.y - cand.y) * 1.45;
        if (score < bestTier2Score) {
          bestTier2Score = score;
          bestTier2Target = {
            mode: 'inside',
            targetId: cand.id,
            preview: buildInsidePreview(cand, 1, 0, layout, excludeIds)
          };
        }
      }
    } else if (growth.dx === -1) {
      if (
        worldPos.x >= left - 108 &&
        worldPos.x < left - 4 &&
        worldPos.y >= top - 12 &&
        worldPos.y <= bottom + 12
      ) {
        const score = (left - worldPos.x) * 0.7 + Math.abs(worldPos.y - cand.y) * 1.45;
        if (score < bestTier2Score) {
          bestTier2Score = score;
          bestTier2Target = {
            mode: 'inside',
            targetId: cand.id,
            preview: buildInsidePreview(cand, -1, 0, layout, excludeIds)
          };
        }
      }
    } else if (growth.dy === 1) {
      if (
        worldPos.x >= left - 16 &&
        worldPos.x <= right + 16 &&
        worldPos.y > bottom + 4 &&
        worldPos.y <= bottom + 98
      ) {
        const score = (worldPos.y - bottom) * 0.7 + Math.abs(worldPos.x - cand.x) * 1.45;
        if (score < bestTier2Score) {
          bestTier2Score = score;
          bestTier2Target = {
            mode: 'inside',
            targetId: cand.id,
            preview: buildInsidePreview(cand, 0, 1, layout, excludeIds)
          };
        }
      }
    } else if (growth.dy === -1) {
      if (
        worldPos.x >= left - 16 &&
        worldPos.x <= right + 16 &&
        worldPos.y >= top - 98 &&
        worldPos.y < top - 4
      ) {
        const score = (top - worldPos.y) * 0.7 + Math.abs(worldPos.x - cand.x) * 1.45;
        if (score < bestTier2Score) {
          bestTier2Score = score;
          bestTier2Target = {
            mode: 'inside',
            targetId: cand.id,
            preview: buildInsidePreview(cand, 0, -1, layout, excludeIds)
          };
        }
      }
    }
  }

  for (const cand of validSiblingCandidates) {
    const left = cand.x - cand.width / 2;
    const right = cand.x + cand.width / 2;
    const top = cand.y - cand.height / 2;
    const bottom = cand.y + cand.height / 2;
    const horizSibling = isHorizontalSiblingLayout(cand, layout);

    if (horizSibling) {
      if (worldPos.y >= top - 18 && worldPos.y <= bottom + 18) {
        if (worldPos.x >= left - 26 && worldPos.x < left - 4) {
          const score = Math.abs(worldPos.x - left) * 1.05 + Math.abs(worldPos.y - cand.y) * 0.35;
          if (score < bestTier2Score) {
            bestTier2Score = score;
            bestTier2Target = {
              mode: 'before',
              targetId: cand.id,
              preview: buildSiblingPreview(cand, 'before', true, layout)
            };
          }
        } else if (worldPos.x > right + 4 && worldPos.x <= right + 26) {
          const score = Math.abs(worldPos.x - right) * 1.05 + Math.abs(worldPos.y - cand.y) * 0.35;
          if (score < bestTier2Score) {
            bestTier2Score = score;
            bestTier2Target = {
              mode: 'after',
              targetId: cand.id,
              preview: buildSiblingPreview(cand, 'after', true, layout)
            };
          }
        }
      }
    } else if (worldPos.x >= left - 18 && worldPos.x <= right + 18) {
      if (worldPos.y >= top - 24 && worldPos.y < top - 2) {
        const score = Math.abs(worldPos.y - top) * 1.05 + Math.abs(worldPos.x - cand.x) * 0.35;
        if (score < bestTier2Score) {
          bestTier2Score = score;
          bestTier2Target = {
            mode: 'before',
            targetId: cand.id,
            preview: buildSiblingPreview(cand, 'before', false, layout)
          };
        }
      } else if (worldPos.y > bottom + 2 && worldPos.y <= bottom + 24) {
        const score = Math.abs(worldPos.y - bottom) * 1.05 + Math.abs(worldPos.x - cand.x) * 0.35;
        if (score < bestTier2Score) {
          bestTier2Score = score;
          bestTier2Target = {
            mode: 'after',
            targetId: cand.id,
            preview: buildSiblingPreview(cand, 'after', false, layout)
          };
        }
      }
    }
  }

  if (bestTier2Target) {
    return bestTier2Target;
  }

  // Tier 2.5: Existing Child-Subtree Cluster Zone (sibling gap / column envelope)
  const rootLayout = layout.nodeMap[rootTopic.id];
  const isMindMapRoot = rootLayout?.effectiveStructure === 'mind-map';
  const groups = new Map<string, LayoutNode[]>();

  for (const cand of validSiblingCandidates) {
    const sideSuffix =
      cand.parentId === rootTopic.id && isMindMapRoot ? `:${cand.side >= 0 ? 'R' : 'L'}` : '';
    const key = `${cand.parentId}${sideSuffix}`;
    const list = groups.get(key);
    if (list) list.push(cand);
    else groups.set(key, [cand]);
  }

  let bestClusterDist = Infinity;
  let bestClusterTarget: DragDropTarget | null = null;

  for (const children of groups.values()) {
    if (children.length === 0) continue;
    const parentId = children[0].parentId!;
    const parentNode = layout.nodeMap[parentId];
    const horizSibling = isHorizontalSiblingLayout(children[0], layout);

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const ch of children) {
      minX = Math.min(minX, ch.x - ch.width / 2);
      maxX = Math.max(maxX, ch.x + ch.width / 2);
      minY = Math.min(minY, ch.y - ch.height / 2);
      maxY = Math.max(maxY, ch.y + ch.height / 2);
    }

    let envMinX = minX - 22;
    let envMaxX = maxX + 22;
    let envMinY = minY - 22;
    let envMaxY = maxY + 22;

    if (parentNode) {
      if (horizSibling) {
        if (parentNode.y < minY) {
          envMinY = Math.min(envMinY, (parentNode.y + parentNode.height / 2 + minY) / 2);
        } else if (parentNode.y > maxY) {
          envMaxY = Math.max(envMaxY, (parentNode.y - parentNode.height / 2 + maxY) / 2);
        }
      } else {
        if (parentNode.x < minX) {
          envMinX = Math.min(envMinX, (parentNode.x + parentNode.width / 2 + minX) / 2);
        } else if (parentNode.x > maxX) {
          envMaxX = Math.max(envMaxX, (parentNode.x - parentNode.width / 2 + maxX) / 2);
        }
      }
    }

    if (
      worldPos.x >= envMinX &&
      worldPos.x <= envMaxX &&
      worldPos.y >= envMinY &&
      worldPos.y <= envMaxY
    ) {
      let nearestChild = children[0];
      let nearestDist = Infinity;
      for (const ch of children) {
        const d = Math.hypot(worldPos.x - ch.x, worldPos.y - ch.y);
        if (d < nearestDist) {
          nearestDist = d;
          nearestChild = ch;
        }
      }

      if (nearestDist < bestClusterDist) {
        bestClusterDist = nearestDist;
        const mode: 'before' | 'after' = horizSibling
          ? worldPos.x < nearestChild.x
            ? 'before'
            : 'after'
          : worldPos.y < nearestChild.y
            ? 'before'
            : 'after';

        bestClusterTarget = {
          mode,
          targetId: nearestChild.id,
          preview: buildSiblingPreview(nearestChild, mode, horizSibling, layout)
        };
      }
    }
  }

  if (bestClusterTarget) {
    return bestClusterTarget;
  }

  // Fallback: Far from tree
  if (sourceIsDetached || options.dragDetachEnabled !== false) {
    return {
      mode: 'detach',
      targetId: null,
      preview: {
        kind: 'detach',
        label: sourceIsDetached ? t('dragDrop.moveFloating') : t('dragDrop.dropToDetach')
      }
    };
  }

  return {
    mode: 'cancel',
    targetId: null,
    preview: {
      kind: 'cancel',
      label: t('dragDrop.cancelDrag')
    }
  };
}
