import type { Topic } from '../../model/types';
import { resolveSheetTheme } from '../../themes/styleResolver';
import { buildBoundaryPath } from '../boundaryLayout';
import type { MeasuredTopicBox } from '../measure';
import { buildSummaryBracePath } from '../summaryLayout';
import {
  createLayoutNode,
  resolveDensityFactors,
  scaleGap,
  type LayoutBuildContext,
  type LayoutCommitContext,
  type SubtreeLayout
} from './types';

function buildCurlyBracePath(xLeft: number, xRight: number, yTop: number, yBottom: number, yMid: number): string {
  const xMid = (xLeft + xRight) / 2;
  const span = Math.max(8, yBottom - yTop);
  const r = Math.min(12, span / 4, Math.abs(xRight - xLeft) / 2);
  return [
    `M ${xRight} ${yTop}`,
    `Q ${xMid} ${yTop} ${xMid} ${yTop + r}`,
    `L ${xMid} ${yMid - r}`,
    `Q ${xMid} ${yMid} ${xLeft} ${yMid}`,
    `Q ${xMid} ${yMid} ${xMid} ${yMid + r}`,
    `L ${xMid} ${yBottom - r}`,
    `Q ${xMid} ${yBottom} ${xRight} ${yBottom}`
  ].join(' ');
}

/**
 * Brace Map (`brace-right`) layout: connects each parent to its children via a clean curly brace `{`.
 */
export function layoutBraceMapSubtree(
  topic: Topic,
  box: MeasuredTopicBox,
  depth: number,
  branchIndex: number,
  ctx: LayoutBuildContext
): SubtreeLayout {
  const children = topic.folded ? [] : topic.children?.attached || [];
  const { hScale, vScale } = resolveDensityFactors(ctx.sheet.layoutDensity);
  const braceGap = scaleGap(38, hScale, 20);
  const vGap = scaleGap(depth === 0 ? 18 : 11, vScale);

  const childTrees: SubtreeLayout[] = children.map((child, idx) => {
    const bIdx = depth === 0 ? idx : branchIndex;
    return ctx.measureSubtree(child, depth + 1, bIdx, 'brace-right', 1);
  });

  const childOffsetsY: number[] = [];
  let totalH = 0;
  for (let i = 0; i < childTrees.length; i++) {
    const h = childTrees[i].maxRelY - childTrees[i].minRelY;
    totalH += h + (i > 0 ? vGap : 0);
  }
  let curY = -totalH / 2;
  for (let i = 0; i < childTrees.length; i++) {
    const t = childTrees[i];
    childOffsetsY.push(curY - t.minRelY);
    curY += t.maxRelY - t.minRelY + vGap;
  }

  let minRelX = -box.width / 2;
  let maxRelX = box.width / 2;
  let minRelY = -box.height / 2;
  let maxRelY = box.height / 2;

  for (let i = 0; i < childTrees.length; i++) {
    const t = childTrees[i];
    const cx = box.width / 2 + braceGap + (-t.minRelX);
    const cy = childOffsetsY[i];
    minRelX = Math.min(minRelX, cx + t.minRelX);
    maxRelX = Math.max(maxRelX, cx + t.maxRelX);
    minRelY = Math.min(minRelY, cy + t.minRelY);
    maxRelY = Math.max(maxRelY, cy + t.maxRelY);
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

      const childBoxes: Array<{ minX: number; maxX: number; minY: number; maxY: number }> = [];
      const childCentersY: number[] = [];
      const childLeftXs: number[] = [];

      for (let i = 0; i < childTrees.length; i++) {
        const t = childTrees[i];
        const cx = absX + box.width / 2 + braceGap + (-t.minRelX);
        const cy = absY + childOffsetsY[i];
        const b = t.commit(cx, cy, node, 1, cctx, () => {
          // Brace curve handles parent->children connection collectively below
        });
        childBoxes.push(b);
        childCentersY.push(cy);
        childLeftXs.push(cx - t.box.width / 2);
      }

      if (childTrees.length === 1) {
        const x1 = absX + box.width / 2;
        const x2 = childLeftXs[0];
        const y2 = childCentersY[0];
        cctx.edges.push({
          id: `brace-single-${node.id}`,
          fromId: node.id,
          toId: childTrees[0].box.id,
          path: `M ${x1} ${absY} L ${x2} ${y2}`,
          isFilledTapered: false,
          color: childTrees[0].box.style.lineColor,
          width: Math.max(1.8, node.style.lineWidth)
        });
      } else if (childTrees.length > 1) {
        const xLeft = absX + box.width / 2 + 4;
        const xRight = Math.min(...childLeftXs) - 4;
        const yTop = childCentersY[0];
        const yBottom = childCentersY[childCentersY.length - 1];
        cctx.edges.push({
          id: `brace-group-${node.id}`,
          fromId: node.id,
          toId: childTrees[0].box.id,
          path: buildCurlyBracePath(xLeft, xRight, yTop, yBottom, absY),
          isFilledTapered: false,
          color: node.style.branchColor,
          width: Math.max(2, node.style.lineWidth)
        });
      }

      let bMinX = absX - box.width / 2;
      let bMaxX = absX + box.width / 2;
      let bMinY = absY - box.height / 2;
      let bMaxY = absY + box.height / 2;
      for (const cb of childBoxes) {
        bMinX = Math.min(bMinX, cb.minX);
        bMaxX = Math.max(bMaxX, cb.maxX);
        bMinY = Math.min(bMinY, cb.minY);
        bMaxY = Math.max(bMaxY, cb.maxY);
      }

      const theme = resolveSheetTheme(cctx.sheet, { adaptDark: cctx.adaptDarkCanvas });
      for (const boundary of topic.boundaries || []) {
        const [start, end] = boundary.range;
        const slice = childBoxes.slice(Math.max(0, start), Math.min(childBoxes.length, end + 1));
        if (slice.length === 0) continue;
        const pad = 10;
        const bx = Math.min(...slice.map((s) => s.minX)) - pad;
        const by = Math.min(...slice.map((s) => s.minY)) - pad;
        const bw = Math.max(...slice.map((s) => s.maxX)) - bx + pad;
        const bh = Math.max(...slice.map((s) => s.maxY)) - by + pad;
        cctx.boundaries.push({
          id: boundary.id,
          parentId: node.id,
          range: boundary.range,
          title: boundary.title,
          x: bx,
          y: by,
          width: bw,
          height: bh,
          path: buildBoundaryPath(bx, by, bw, bh, boundary.shape),
          fill: boundary.fill || theme.boundaryFill,
          stroke: boundary.stroke || theme.boundaryStroke,
          strokeDasharray: boundary.strokeDasharray
        });
      }

      for (const summary of topic.summaries || []) {
        const sumTopic = topic.children?.summary?.find((s) => s.id === summary.topicId);
        if (!sumTopic) continue;
        const [start, end] = summary.range;
        const slice = childBoxes.slice(Math.max(0, start), Math.min(childBoxes.length, end + 1));
        if (slice.length === 0) continue;
        const braceX = Math.max(...slice.map((s) => s.maxX)) + 16;
        const sMinY = Math.min(...slice.map((s) => s.minY));
        const sMaxY = Math.max(...slice.map((s) => s.maxY));
        const { bracePath, tipX, midY } = buildSummaryBracePath(braceX, sMinY, sMaxY, 1, summary.braceStyle);
        cctx.summaries.push({
          id: summary.id,
          parentId: node.id,
          range: summary.range,
          topicId: summary.topicId,
          bracePath,
          stroke: summary.stroke || theme.relationshipStroke
        });
        const sumTree = ctx.measureSubtree(sumTopic, depth + 1, branchIndex, 'logic-right', 1, {
          isSummary: true
        });
        const sb = sumTree.commit(tipX + 10 + sumTree.box.width / 2, midY, null, 1, cctx);
        bMaxX = Math.max(bMaxX, sb.maxX);
        bMinY = Math.min(bMinY, sb.minY);
        bMaxY = Math.max(bMaxY, sb.maxY);
      }

      return { minX: bMinX, maxX: bMaxX, minY: bMinY, maxY: bMaxY };
    }
  };
}
