import type { StructureType, Topic } from '../../model/types';
import { resolveSheetTheme } from '../../themes/styleResolver';
import { buildBoundaryPath } from '../boundaryLayout';
import { buildVerticalEdgePath } from '../edgeRouter';
import type { MeasuredTopicBox } from '../measure';
import {
  createLayoutNode,
  resolveDensityFactors,
  scaleGap,
  type AbsBounds,
  type LayoutBuildContext,
  type LayoutCommitContext,
  type SubtreeLayout
} from './types';

export function layoutOrgChartSubtree(
  topic: Topic,
  box: MeasuredTopicBox,
  depth: number,
  branchIndex: number,
  dirY: -1 | 1,
  structure: StructureType,
  ctx: LayoutBuildContext
): SubtreeLayout {
  const children = topic.folded ? [] : topic.children?.attached || [];
  const childTrees = children.map((c, idx) =>
    ctx.measureSubtree(c, depth + 1, depth === 0 ? idx : branchIndex, structure, 1)
  );

  const bnds = topic.boundaries || [];
  const { hScale, vScale } = resolveDensityFactors(ctx.sheet.layoutDensity);
  const hGap = scaleGap(24, hScale);
  const vGap = scaleGap(52, vScale);

  let totalChildrenW = 0;
  const childCenterXOffsets: number[] = [];
  for (let i = 0; i < childTrees.length; i++) {
    const ct = childTrees[i];
    const hasLeftBnd = bnds.some((b) => b.range[0] === i);
    const hasRightBnd = bnds.some((b) => b.range[1] === i);
    const leftExtra = hasLeftBnd ? 14 : 0;
    const rightExtra = hasRightBnd ? 14 : 0;
    if (i > 0) totalChildrenW += hGap;
    totalChildrenW += leftExtra;
    childCenterXOffsets.push(totalChildrenW + (-ct.minRelX));
    totalChildrenW += (ct.maxRelX - ct.minRelX) + rightExtra;
  }

  const startX = -totalChildrenW / 2;
  const placedChildren: Array<{ cx: number; cy: number; tree: SubtreeLayout }> = [];

  for (let i = 0; i < childTrees.length; i++) {
    const ct = childTrees[i];
    const cx = startX + childCenterXOffsets[i];
    const insideBnd = bnds.some((b) => i >= b.range[0] && i <= b.range[1]);
    const bndPadY = insideBnd ? 18 : 0;
    const vertInnerSpan = dirY > 0 ? Math.max(ct.box.height / 2, -ct.minRelY) : Math.max(ct.box.height / 2, ct.maxRelY);
    const cy = dirY * (box.height / 2 + vGap + bndPadY + vertInnerSpan);
    placedChildren.push({ cx, cy, tree: ct });
  }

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
          const x1 = parentNode.x;
          const y1 = parentNode.y + dirY * (parentNode.height / 2);
          const x2 = node.x;
          const y2 = node.y - dirY * (node.height / 2);
          const hasExplicitLineStyle = Boolean(node.topic.style?.lineStyle || cctx.sheet.lineStyle);
          const effectiveLineStyle =
            !hasExplicitLineStyle && node.style.lineStyle === 'bezier'
              ? 'rounded-elbow'
              : node.style.lineStyle;
          const isTaperedRoot = Boolean(cctx.sheet.taperedLines && parentNode.depth === 0);
          const { path, isFilledTapered, strokeDasharray } = buildVerticalEdgePath(
            x1,
            y1,
            x2,
            y2,
            effectiveLineStyle,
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
        childBoundsList.push(pc.tree.commit(absX + pc.cx, absY + pc.cy, node, 1, cctx));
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
