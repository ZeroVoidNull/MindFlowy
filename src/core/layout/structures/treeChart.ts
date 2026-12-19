import type { StructureType, Topic } from '../../model/types';
import { resolveSheetTheme } from '../../themes/styleResolver';
import { buildBoundaryPath } from '../boundaryLayout';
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

export function layoutTreeChartSubtree(
  topic: Topic,
  box: MeasuredTopicBox,
  depth: number,
  branchIndex: number,
  structure: StructureType,
  ctx: LayoutBuildContext
): SubtreeLayout {
  const children = topic.folded ? [] : topic.children?.attached || [];
  const childTrees = children.map((c, idx) =>
    ctx.measureSubtree(c, depth + 1, depth === 0 ? idx : branchIndex, structure, 1)
  );

  const bnds = topic.boundaries || [];
  const { hScale, vScale } = resolveDensityFactors(ctx.sheet.layoutDensity);
  const vGap = scaleGap(14, vScale);
  const indentX = -box.width / 2 + scaleGap(34, hScale, 18);

  let curY = box.height / 2 + scaleGap(16, vScale);
  const placedChildren: Array<{ cx: number; cy: number; tree: SubtreeLayout }> = [];

  for (let i = 0; i < childTrees.length; i++) {
    const ct = childTrees[i];
    const hasTopBnd = bnds.some((b) => b.range[0] === i);
    const hasBotBnd = bnds.some((b) => b.range[1] === i);
    if (hasTopBnd) curY += 22;
    const cy = curY + (-ct.minRelY);
    const cx = indentX + (-ct.minRelX);
    placedChildren.push({ cx, cy, tree: ct });
    curY += (ct.maxRelY - ct.minRelY) + vGap + (hasBotBnd ? 14 : 0);
  }

  let minRelX = -box.width / 2;
  let maxRelX = box.width / 2;
  const minRelY = -box.height / 2;
  let maxRelY = box.height / 2;

  for (const pc of placedChildren) {
    minRelX = Math.min(minRelX, pc.cx + pc.tree.minRelX);
    maxRelX = Math.max(maxRelX, pc.cx + pc.tree.maxRelX);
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

      if (parentNode && overrideEdge) {
        overrideEdge(parentNode, node);
      }

      const spineX = absX - box.width / 2 + 16;
      const spineStartY = absY + box.height / 2;

      const childBoundsList: AbsBounds[] = [];
      for (const pc of placedChildren) {
        const cb = pc.tree.commit(absX + pc.cx, absY + pc.cy, node, 1, cctx, (from, to) => {
          const endX = to.x - to.width / 2;
          const endY = to.y;
          const r = 6;
          const d = `M ${spineX} ${spineStartY} L ${spineX} ${endY - r} Q ${spineX} ${endY} ${spineX + r} ${endY} L ${endX} ${endY}`;
          cctx.edges.push({
            id: `edge-${from.id}-${to.id}`,
            fromId: from.id,
            toId: to.id,
            path: d,
            isFilledTapered: false,
            color: to.style.lineColor,
            width: to.style.lineWidth
          });
        });
        childBoundsList.push(cb);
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
        const bx = bMinX - 10;
        const by = bMinY - (b.title ? 22 : 10);
        const bw = bMaxX - bMinX + 20;
        const bh = bMaxY - bMinY + (b.title ? 32 : 20);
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
      const aMinY = absY - box.height / 2;
      let aMaxY = absY + box.height / 2;
      for (const cb of childBoundsList) {
        aMinX = Math.min(aMinX, cb.minX);
        aMaxX = Math.max(aMaxX, cb.maxX);
        aMaxY = Math.max(aMaxY, cb.maxY);
      }
      return { minX: aMinX, maxX: aMaxX, minY: aMinY, maxY: aMaxY };
    }
  };
}
