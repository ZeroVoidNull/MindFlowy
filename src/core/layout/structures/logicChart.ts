import type { LayoutNode, StructureType, Topic } from '../../model/types';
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

export function layoutHorizontalSubtree(
  topic: Topic,
  box: MeasuredTopicBox,
  depth: number,
  branchIndex: number,
  direction: -1 | 1,
  structure: StructureType,
  ctx: LayoutBuildContext
): SubtreeLayout {
  const children = topic.folded ? [] : topic.children?.attached || [];
  const childTrees = children.map((c, idx) =>
    ctx.measureSubtree(
      c,
      depth + 1,
      depth === 0 ? idx : branchIndex,
      structure,
      direction
    )
  );

  const bnds = topic.boundaries || [];
  const sums = topic.summaries || [];
  const { hScale, vScale } = resolveDensityFactors(ctx.sheet.layoutDensity);
  const hGap = scaleGap(depth === 0 ? 58 : 42, hScale);
  const vGap = scaleGap(depth === 0 ? 20 : 14, vScale);

  // Calculate vertical stack offsets including boundary padding
  let totalChildrenH = 0;
  const childCenterYList: number[] = [];
  for (let i = 0; i < childTrees.length; i++) {
    const ct = childTrees[i];
    const hasTopBnd = bnds.some((b) => b.range[0] === i);
    const hasBotBnd = bnds.some((b) => b.range[1] === i);
    const topExtra = hasTopBnd ? (bnds.find((b) => b.range[0] === i)?.title ? 26 : 16) : 0;
    const botExtra = hasBotBnd ? 14 : 0;
    if (i > 0) totalChildrenH += vGap;
    totalChildrenH += topExtra;
    const childSpanTop = totalChildrenH;
    const centerRelTop = childSpanTop + (-ct.minRelY);
    childCenterYList.push(centerRelTop);
    totalChildrenH += (ct.maxRelY - ct.minRelY) + botExtra;
  }

  const startY = -totalChildrenH / 2;
  const placedChildren: Array<{ cx: number; cy: number; tree: SubtreeLayout }> = [];

  for (let i = 0; i < childTrees.length; i++) {
    const ct = childTrees[i];
    const cy = startY + childCenterYList[i];
    const insideBnd = bnds.some((b) => i >= b.range[0] && i <= b.range[1]);
    const bndPad = insideBnd ? 14 : 0;
    // Prevent child subtree extending backward into parent
    const backwardSpan = direction > 0 ? Math.max(ct.box.width / 2, -ct.minRelX) : Math.max(ct.box.width / 2, ct.maxRelX);
    const cx = direction * (box.width / 2 + hGap + bndPad + backwardSpan);
    placedChildren.push({ cx, cy, tree: ct });
  }

  // Summary placements
  const placedSummaries: Array<{
    id: string;
    range: [number, number];
    topicId: string;
    braceX: number;
    minY: number;
    maxY: number;
    braceStyle?: 'curly' | 'round' | 'square';
    stroke?: string;
    sumCx: number;
    sumCy: number;
    sumTree: SubtreeLayout;
  }> = [];

  const summaryTopicMap = new Map((topic.children?.summary || []).map((st) => [st.id, st]));
  for (const s of sums) {
    const sumTopic = summaryTopicMap.get(s.topicId);
    if (!sumTopic || placedChildren.length === 0) continue;
    const r0 = Math.max(0, s.range[0]);
    const r1 = Math.min(placedChildren.length - 1, s.range[1]);
    if (r0 > r1) continue;

    let minY = Infinity;
    let maxY = -Infinity;
    let outerExtent = 0;
    for (let k = r0; k <= r1; k++) {
      const pc = placedChildren[k];
      minY = Math.min(minY, pc.cy + pc.tree.minRelY);
      maxY = Math.max(maxY, pc.cy + pc.tree.maxRelY);
      const far = direction > 0 ? pc.cx + pc.tree.maxRelX : -(pc.cx + pc.tree.minRelX);
      outerExtent = Math.max(outerExtent, far);
    }

    const braceX = direction * (outerExtent + 18);
    const sumTree = ctx.measureSubtree(sumTopic, depth + 1, branchIndex, structure, direction, {
      isSummary: true
    });
    const backSpan = direction > 0 ? Math.max(sumTree.box.width / 2, -sumTree.minRelX) : Math.max(sumTree.box.width / 2, sumTree.maxRelX);
    const sumCx = braceX + direction * (16 + backSpan);
    const sumCy = (minY + maxY) / 2;

    placedSummaries.push({
      id: s.id,
      range: [r0, r1],
      topicId: s.topicId,
      braceX,
      minY,
      maxY,
      braceStyle: s.braceStyle,
      stroke: s.stroke,
      sumCx,
      sumCy,
      sumTree
    });
  }

  // Overall relative bounding box
  let minRelX = -box.width / 2;
  let maxRelX = box.width / 2;
  let minRelY = -box.height / 2;
  let maxRelY = box.height / 2;

  for (const pc of placedChildren) {
    minRelX = Math.min(minRelX, pc.cx + pc.tree.minRelX);
    maxRelX = Math.max(maxRelX, pc.cx + pc.tree.maxRelX);
    minRelY = Math.min(minRelY, pc.cy + pc.tree.minRelY);
    maxRelY = Math.max(maxRelY, pc.cy + pc.tree.maxRelY);
  }
  for (const ps of placedSummaries) {
    minRelX = Math.min(minRelX, ps.sumCx + ps.sumTree.minRelX);
    maxRelX = Math.max(maxRelX, ps.sumCx + ps.sumTree.maxRelX);
    minRelY = Math.min(minRelY, ps.sumCy + ps.sumTree.minRelY, ps.minY);
    maxRelY = Math.max(maxRelY, ps.sumCy + ps.sumTree.maxRelY, ps.maxY);
  }
  for (const b of bnds) {
    const r0 = Math.max(0, b.range[0]);
    const r1 = Math.min(placedChildren.length - 1, b.range[1]);
    if (r0 <= r1) {
      let bMinX = Infinity;
      let bMaxX = -Infinity;
      let bMinY = Infinity;
      let bMaxY = -Infinity;
      for (let k = r0; k <= r1; k++) {
        const pc = placedChildren[k];
        bMinX = Math.min(bMinX, pc.cx + pc.tree.minRelX);
        bMaxX = Math.max(bMaxX, pc.cx + pc.tree.maxRelX);
        bMinY = Math.min(bMinY, pc.cy + pc.tree.minRelY);
        bMaxY = Math.max(bMaxY, pc.cy + pc.tree.maxRelY);
      }
      minRelX = Math.min(minRelX, bMinX - 12);
      maxRelX = Math.max(maxRelX, bMaxX + 12);
      minRelY = Math.min(minRelY, bMinY - (b.title ? 24 : 14));
      maxRelY = Math.max(maxRelY, bMaxY + 12);
    }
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

      if (parentNode) {
        if (overrideEdge) {
          overrideEdge(parentNode, node);
        } else {
          const x1 = parentNode.x + direction * (parentNode.width / 2);
          const y1 = parentNode.y;
          const x2 = node.x - direction * (node.width / 2);
          const y2 = node.y;
          const hasExplicitLineStyle = Boolean(node.topic.style?.lineStyle || cctx.sheet.lineStyle);
          const isTaperedRoot = Boolean(
            cctx.sheet.taperedLines && parentNode.depth === 0 && !hasExplicitLineStyle
          );
          const { path, isFilledTapered, strokeDasharray } = buildHorizEdgePath(
            x1,
            y1,
            x2,
            y2,
            node.style.lineStyle,
            isTaperedRoot
          );
          cctx.edges.push({
            id: `edge-${parentNode.id}-${node.id}`,
            fromId: parentNode.id,
            toId: node.id,
            path,
            isFilledTapered,
            color: node.style.lineColor,
            width: node.style.lineWidth,
            strokeDasharray
          });
        }
      }

      const childBoundsList: AbsBounds[] = [];
      for (const pc of placedChildren) {
        childBoundsList.push(pc.tree.commit(absX + pc.cx, absY + pc.cy, node, direction, cctx));
      }

      const theme = resolveSheetTheme(cctx.sheet, { adaptDark: cctx.adaptDarkCanvas });
      for (const b of bnds) {
        const r0 = Math.max(0, b.range[0]);
        const r1 = Math.min(childBoundsList.length - 1, b.range[1]);
        if (r0 > r1) continue;
        let bMinX = Infinity;
        let bMaxX = -Infinity;
        let bMinY = Infinity;
        let bMaxY = -Infinity;
        for (let k = r0; k <= r1; k++) {
          const cb = childBoundsList[k];
          bMinX = Math.min(bMinX, cb.minX);
          bMaxX = Math.max(bMaxX, cb.maxX);
          bMinY = Math.min(bMinY, cb.minY);
          bMaxY = Math.max(bMaxY, cb.maxY);
        }
        const bx = bMinX - 12;
        const by = bMinY - (b.title ? 24 : 12);
        const bw = bMaxX - bMinX + 24;
        const bh = bMaxY - bMinY + (b.title ? 36 : 24);
        cctx.boundaries.push({
          id: b.id,
          parentId: node.id,
          range: [r0, r1],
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

      for (const ps of placedSummaries) {
        const braceAbsX = absX + ps.braceX;
        const minYAbs = absY + ps.minY;
        const maxYAbs = absY + ps.maxY;
        const { bracePath } = buildSummaryBracePath(
          braceAbsX,
          minYAbs,
          maxYAbs,
          direction,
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
        ps.sumTree.commit(absX + ps.sumCx, absY + ps.sumCy, null, direction, cctx);
      }

      let aMinX = absX - box.width / 2;
      let aMaxX = absX + box.width / 2;
      let aMinY = absY - box.height / 2;
      let aMaxY = absY + box.height / 2;
      for (const cb of childBoundsList) {
        aMinX = Math.min(aMinX, cb.minX);
        aMaxX = Math.max(aMaxX, cb.maxX);
        aMinY = Math.min(aMinY, cb.minY);
        aMaxY = Math.max(aMaxY, cb.maxY);
      }
      return { minX: aMinX, maxX: aMaxX, minY: aMinY, maxY: aMaxY };
    }
  };
}
