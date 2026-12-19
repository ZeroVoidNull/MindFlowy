import type { Topic } from '../../model/types';
import { resolveSheetTheme } from '../../themes/styleResolver';
import { buildBoundaryPath } from '../boundaryLayout';
import { buildHorizEdgePath } from '../edgeRouter';
import type { MeasuredTopicBox } from '../measure';
import { buildSummaryBracePath } from '../summaryLayout';
import {
  createLayoutNode,
  resolveDensityFactors,
  scaleGap,
  type AbsBounds,
  type LayoutBuildContext,
  type LayoutCommitContext,
  type SubtreeLayout
} from './types';

export function layoutMindMapRoot(
  topic: Topic,
  box: MeasuredTopicBox,
  depth: number,
  branchIndex: number,
  ctx: LayoutBuildContext
): SubtreeLayout {
  const children = topic.folded ? [] : topic.children?.attached || [];
  const { hScale, vScale } = resolveDensityFactors(ctx.sheet.layoutDensity);
  const hGap = scaleGap(62, hScale);
  const vGap = scaleGap(24, vScale);
  const rightItems: Array<{ idx: number; tree: SubtreeLayout }> = [];
  const leftItems: Array<{ idx: number; tree: SubtreeLayout }> = [];

  let rightH = 0;
  let leftH = 0;
  const halfTarget = Math.ceil(children.length / 2);

  children.forEach((child, idx) => {
    const bIdx = depth === 0 ? idx : branchIndex;
    let chooseRight: boolean;
    if (child.side === 'right') {
      chooseRight = true;
    } else if (child.side === 'left') {
      chooseRight = false;
    } else if (children.length <= 2) {
      chooseRight = idx === 0;
    } else {
      chooseRight = rightItems.length < halfTarget && (rightH <= leftH || leftItems.length >= children.length - halfTarget);
    }

    const dir: -1 | 1 = chooseRight ? 1 : -1;
    const st = ctx.measureSubtree(child, depth + 1, bIdx, 'mind-map', dir);
    const spanH = st.maxRelY - st.minRelY + vGap;
    if (chooseRight) {
      rightItems.push({ idx, tree: st });
      rightH += spanH;
    } else {
      leftItems.push({ idx, tree: st });
      leftH += spanH;
    }
  });

  const bnds = topic.boundaries || [];
  const sums = topic.summaries || [];

  const layoutSide = (items: Array<{ idx: number; tree: SubtreeLayout }>, dir: -1 | 1) => {
    let totalH = 0;
    const centerYs: number[] = [];
    for (let i = 0; i < items.length; i++) {
      const { idx, tree } = items[i];
      const hasTopBnd = bnds.some((b) => b.range[0] === idx);
      const hasBotBnd = bnds.some((b) => b.range[1] === idx);
      const topExtra = hasTopBnd ? 22 : 0;
      const botExtra = hasBotBnd ? 12 : 0;
      if (i > 0) totalH += vGap;
      totalH += topExtra;
      centerYs.push(totalH + (-tree.minRelY));
      totalH += (tree.maxRelY - tree.minRelY) + botExtra;
    }

    const startY = -totalH / 2;
    return items.map((item, i) => {
      const cy = startY + centerYs[i];
      const backSpan =
        dir > 0
          ? Math.max(item.tree.box.width / 2, -item.tree.minRelX)
          : Math.max(item.tree.box.width / 2, item.tree.maxRelX);
      const insideBnd = bnds.some((b) => item.idx >= b.range[0] && item.idx <= b.range[1]);
      const cx = dir * (box.width / 2 + hGap + (insideBnd ? 14 : 0) + backSpan);
      return { idx: item.idx, cx, cy, dir, tree: item.tree };
    });
  };

  const placedRight = layoutSide(rightItems, 1);
  const placedLeft = layoutSide(leftItems, -1);
  const placedByOrigIdx = new Map<number, { cx: number; cy: number; dir: -1 | 1; tree: SubtreeLayout }>();
  for (const p of [...placedRight, ...placedLeft]) {
    placedByOrigIdx.set(p.idx, p);
  }

  let minRelX = -box.width / 2;
  let maxRelX = box.width / 2;
  let minRelY = -box.height / 2;
  let maxRelY = box.height / 2;

  for (const p of [...placedRight, ...placedLeft]) {
    minRelX = Math.min(minRelX, p.cx + p.tree.minRelX);
    maxRelX = Math.max(maxRelX, p.cx + p.tree.maxRelX);
    minRelY = Math.min(minRelY, p.cy + p.tree.minRelY);
    maxRelY = Math.max(maxRelY, p.cy + p.tree.maxRelY);
  }

  // Handle root-level summaries per side if any
  const summaryTopicMap = new Map((topic.children?.summary || []).map((st) => [st.id, st]));
  const placedSummaries: Array<{
    id: string;
    range: [number, number];
    topicId: string;
    braceX: number;
    minY: number;
    maxY: number;
    dir: -1 | 1;
    braceStyle?: 'curly' | 'round' | 'square';
    stroke?: string;
    sumCx: number;
    sumCy: number;
    sumTree: SubtreeLayout;
  }> = [];

  for (const s of sums) {
    const sumTopic = summaryTopicMap.get(s.topicId);
    if (!sumTopic) continue;
    const firstPlaced = placedByOrigIdx.get(s.range[0]);
    if (!firstPlaced) continue;
    const dir = firstPlaced.dir;
    let minY = Infinity;
    let maxY = -Infinity;
    let outerExtent = 0;
    for (let k = s.range[0]; k <= s.range[1]; k++) {
      const pc = placedByOrigIdx.get(k);
      if (!pc || pc.dir !== dir) continue;
      minY = Math.min(minY, pc.cy + pc.tree.minRelY);
      maxY = Math.max(maxY, pc.cy + pc.tree.maxRelY);
      const far = dir > 0 ? pc.cx + pc.tree.maxRelX : -(pc.cx + pc.tree.minRelX);
      outerExtent = Math.max(outerExtent, far);
    }
    if (!Number.isFinite(minY)) continue;
    const braceX = dir * (outerExtent + 18);
    const sumTree = ctx.measureSubtree(sumTopic, depth + 1, branchIndex, 'mind-map', dir, { isSummary: true });
    const backSpan = dir > 0 ? Math.max(sumTree.box.width / 2, -sumTree.minRelX) : Math.max(sumTree.box.width / 2, sumTree.maxRelX);
    const sumCx = braceX + dir * (16 + backSpan);
    const sumCy = (minY + maxY) / 2;
    placedSummaries.push({
      id: s.id,
      range: s.range,
      topicId: s.topicId,
      braceX,
      minY,
      maxY,
      dir,
      braceStyle: s.braceStyle,
      stroke: s.stroke,
      sumCx,
      sumCy,
      sumTree
    });
    minRelX = Math.min(minRelX, sumCx + sumTree.minRelX);
    maxRelX = Math.max(maxRelX, sumCx + sumTree.maxRelX);
    minRelY = Math.min(minRelY, sumCy + sumTree.minRelY);
    maxRelY = Math.max(maxRelY, sumCy + sumTree.maxRelY);
  }

  return {
    box,
    minRelX,
    maxRelX,
    minRelY,
    maxRelY,
    commit(absX, absY, parentNode, side, cctx: LayoutCommitContext, overrideEdge) {
      const node = createLayoutNode(box, absX, absY, parentNode?.id ?? null, side);
      cctx.nodes.push(node);
      cctx.nodeMap[node.id] = node;

      if (parentNode && overrideEdge) {
        overrideEdge(parentNode, node);
      }

      const boundsByOrigIdx = new Map<number, AbsBounds>();
      for (const p of [...placedRight, ...placedLeft]) {
        const cb = p.tree.commit(absX + p.cx, absY + p.cy, node, p.dir, cctx, (from, to) => {
          const x1 = from.x + p.dir * (from.width / 2);
          const y1 = from.y;
          const x2 = to.x - p.dir * (to.width / 2);
          const y2 = to.y;
          const hasExplicitLineStyle = Boolean(to.topic.style?.lineStyle || cctx.sheet.lineStyle);
          const isTaperedRoot = Boolean(
            cctx.sheet.taperedLines && from.depth === 0 && !hasExplicitLineStyle
          );
          const { path, isFilledTapered, strokeDasharray } = buildHorizEdgePath(
            x1,
            y1,
            x2,
            y2,
            to.style.lineStyle,
            isTaperedRoot
          );
          cctx.edges.push({
            id: `edge-${from.id}-${to.id}`,
            fromId: from.id,
            toId: to.id,
            path,
            isFilledTapered,
            color: to.style.lineColor,
            width: to.style.lineWidth,
            strokeDasharray
          });
        });
        boundsByOrigIdx.set(p.idx, cb);
      }

      const theme = resolveSheetTheme(cctx.sheet, { adaptDark: cctx.adaptDarkCanvas });
      for (const b of bnds) {
        const sidesToWrap: Array<-1 | 1> = [1, -1];
        for (const sDir of sidesToWrap) {
          let bMinX = Infinity;
          let bMaxX = -Infinity;
          let bMinY = Infinity;
          let bMaxY = -Infinity;
          for (let k = b.range[0]; k <= b.range[1]; k++) {
            const p = placedByOrigIdx.get(k);
            const cb = boundsByOrigIdx.get(k);
            if (!p || !cb || p.dir !== sDir) continue;
            bMinX = Math.min(bMinX, cb.minX);
            bMaxX = Math.max(bMaxX, cb.maxX);
            bMinY = Math.min(bMinY, cb.minY);
            bMaxY = Math.max(bMaxY, cb.maxY);
          }
          if (!Number.isFinite(bMinX)) continue;
          const bx = bMinX - 12;
          const by = bMinY - (b.title ? 24 : 12);
          const bw = bMaxX - bMinX + 24;
          const bh = bMaxY - bMinY + (b.title ? 36 : 24);
          cctx.boundaries.push({
            id: `${b.id}-${sDir}`,
            parentId: node.id,
            range: b.range,
            title: b.title,
            x: bx,
            y: by,
            width: bw,
            height: bh,
            path: buildBoundaryPath(bx, by, bw, bh, b.shape || 'rounded-rect'),
            fill: b.fill || theme.boundaryFill,
            stroke: b.stroke || theme.boundaryStroke,
            strokeDasharray: b.strokeDasharray ?? '6 4'
          });
        }
      }

      for (const ps of placedSummaries) {
        const { bracePath } = buildSummaryBracePath(
          absX + ps.braceX,
          absY + ps.minY,
          absY + ps.maxY,
          ps.dir,
          ps.braceStyle || 'curly'
        );
        cctx.summaries.push({
          id: ps.id,
          parentId: node.id,
          range: ps.range,
          topicId: ps.topicId,
          bracePath,
          stroke: ps.stroke || node.style.branchColor
        });
        ps.sumTree.commit(absX + ps.sumCx, absY + ps.sumCy, null, ps.dir, cctx);
      }

      let aMinX = absX - box.width / 2;
      let aMaxX = absX + box.width / 2;
      let aMinY = absY - box.height / 2;
      let aMaxY = absY + box.height / 2;
      for (const cb of boundsByOrigIdx.values()) {
        aMinX = Math.min(aMinX, cb.minX);
        aMaxX = Math.max(aMaxX, cb.maxX);
        aMinY = Math.min(aMinY, cb.minY);
        aMaxY = Math.max(aMaxY, cb.maxY);
      }
      return { minX: aMinX, maxX: aMaxX, minY: aMinY, maxY: aMaxY };
    }
  };
}
