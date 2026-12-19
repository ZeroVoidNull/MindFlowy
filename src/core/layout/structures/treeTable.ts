import type { Topic } from '../../model/types';
import type { MeasuredTopicBox } from '../measure';
import {
  createLayoutNode,
  resolveDensityFactors,
  scaleGap,
  type LayoutBuildContext,
  type LayoutCommitContext,
  type SubtreeLayout
} from './types';

/**
 * Tree Table (`tree-table`) layout — XMind signature commercial matrix/columnar structure.
 * Places the root header at the top and arranges primary branches as clean tabular columns below,
 * with crisp grid framing lines and indented stacked child rows.
 */
export function layoutTreeTableSubtree(
  topic: Topic,
  box: MeasuredTopicBox,
  depth: number,
  branchIndex: number,
  ctx: LayoutBuildContext
): SubtreeLayout {
  const children = topic.folded ? [] : topic.children?.attached || [];
  const { hScale, vScale } = resolveDensityFactors(ctx.sheet.layoutDensity);
  const colGap = scaleGap(16, hScale);
  const headerGap = scaleGap(26, vScale);

  // Each column uses vertical tree-right layout for deep rows
  const colTrees: SubtreeLayout[] = children.map((child, idx) => {
    const bIdx = depth === 0 ? idx : branchIndex;
    return ctx.measureSubtree(child, depth + 1, bIdx, 'tree-right', 1);
  });

  const colWidths = colTrees.map((t) => Math.max(150, t.maxRelX - t.minRelX + 20));
  const totalColsW =
    colWidths.reduce((sum, w) => sum + w, 0) + Math.max(0, colWidths.length - 1) * colGap;
  const tableWidth = Math.max(box.width + 24, totalColsW);

  const colCentersX: number[] = [];
  let curX = -totalColsW / 2;
  for (let i = 0; i < colTrees.length; i++) {
    const w = colWidths[i];
    colCentersX.push(curX + w / 2);
    curX += w + colGap;
  }

  let maxColHeight = 0;
  for (const t of colTrees) {
    maxColHeight = Math.max(maxColHeight, t.maxRelY - t.minRelY);
  }

  const minRelX = -tableWidth / 2;
  const maxRelX = tableWidth / 2;
  const minRelY = -box.height / 2;
  const maxRelY =
    colTrees.length > 0 ? box.height / 2 + headerGap + maxColHeight + 16 : box.height / 2;

  return {
    box,
    minRelX,
    maxRelX,
    minRelY,
    maxRelY,
    commit(absX, absY, parentNode, side, cctx: LayoutCommitContext, overrideEdge) {
      const rootNode = createLayoutNode(box, absX, absY, parentNode?.id ?? null, side);
      cctx.nodes.push(rootNode);
      cctx.nodeMap[rootNode.id] = rootNode;

      if (parentNode && overrideEdge) {
        overrideEdge(parentNode, rootNode);
      }

      const topBarY = absY + box.height / 2 + headerGap / 2;
      const colTopY = absY + box.height / 2 + headerGap;
      const frameBottomY = absY + maxRelY;

      // Table frame border & column dividers
      if (colTrees.length > 0) {
        const frameLeft = absX - totalColsW / 2 - 8;
        const frameRight = absX + totalColsW / 2 + 8;
        const frameTop = colTopY - 10;
        const borderColor = rootNode.style.stroke || rootNode.style.branchColor;

        // Spine from root down to table top bar
        cctx.edges.push({
          id: `treetable-spine-${rootNode.id}`,
          fromId: rootNode.id,
          toId: rootNode.id,
          path: `M ${absX} ${absY + box.height / 2} L ${absX} ${frameTop}`,
          isFilledTapered: false,
          color: borderColor,
          width: 2
        });

        // Outer table rectangle
        cctx.edges.push({
          id: `treetable-frame-${rootNode.id}`,
          fromId: rootNode.id,
          toId: rootNode.id,
          path: `M ${frameLeft} ${frameTop} L ${frameRight} ${frameTop} L ${frameRight} ${frameBottomY} L ${frameLeft} ${frameBottomY} Z`,
          isFilledTapered: false,
          color: borderColor,
          width: 1.5
        });

        // Column vertical separators
        let sepX = absX - totalColsW / 2;
        for (let i = 0; i < colTrees.length - 1; i++) {
          sepX += colWidths[i] + colGap / 2;
          cctx.edges.push({
            id: `treetable-sep-${rootNode.id}-${i}`,
            fromId: rootNode.id,
            toId: rootNode.id,
            path: `M ${sepX} ${frameTop} L ${sepX} ${frameBottomY}`,
            isFilledTapered: false,
            color: borderColor,
            width: 1.1
          });
          sepX += colGap / 2;
        }
      }

      for (let i = 0; i < colTrees.length; i++) {
        const t = colTrees[i];
        const colLeft = absX + colCentersX[i] - colWidths[i] / 2 + 10;
        const childAbsX = colLeft - t.minRelX;
        const childAbsY = colTopY - t.minRelY;
        t.commit(childAbsX, childAbsY, rootNode, 1, cctx, () => {
          // Table frame visually groups columns; subtle header connector tick
          cctx.edges.push({
            id: `treetable-col-${t.box.id}`,
            fromId: rootNode.id,
            toId: t.box.id,
            path: `M ${childAbsX} ${topBarY} L ${childAbsX} ${colTopY - 10}`,
            isFilledTapered: false,
            color: t.box.style.branchColor,
            width: 1.5
          });
        });
      }

      return {
        minX: absX + minRelX - 10,
        maxX: absX + maxRelX + 10,
        minY: absY + minRelY,
        maxY: absY + maxRelY + 6
      };
    }
  };
}
