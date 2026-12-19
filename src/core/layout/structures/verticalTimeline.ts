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
 * Vertical Timeline (`timeline-vertical`) layout:
 * Places root at top, draws a vertical downward timeline spine, and alternates milestones left & right.
 */
export function layoutVerticalTimelineSubtree(
  topic: Topic,
  box: MeasuredTopicBox,
  depth: number,
  branchIndex: number,
  ctx: LayoutBuildContext
): SubtreeLayout {
  const children = topic.folded ? [] : topic.children?.attached || [];
  const { hScale, vScale } = resolveDensityFactors(ctx.sheet.layoutDensity);
  const vGap = scaleGap(28, vScale);
  const stemWidth = scaleGap(48, hScale);

  interface MilestoneRow {
    dirX: -1 | 1;
    rowY: number;
    mainCx: number;
    tree: SubtreeLayout;
  }

  const rows: MilestoneRow[] = [];
  let curY = box.height / 2 + scaleGap(48, vScale);

  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    const dirX: -1 | 1 = i % 2 === 0 ? 1 : -1;
    const bIdx = depth === 0 ? i : branchIndex;
    const subDefault = dirX > 0 ? 'logic-right' : 'logic-left';
    const childTree = ctx.measureSubtree(child, depth + 1, bIdx, subDefault, dirX);

    const rowY = curY + (-childTree.minRelY);
    const innerSpanX =
      dirX > 0
        ? Math.max(childTree.box.width / 2, -childTree.minRelX)
        : Math.max(childTree.box.width / 2, childTree.maxRelX);
    const mainCx = dirX * (stemWidth + innerSpanX);

    rows.push({ dirX, rowY, mainCx, tree: childTree });
    curY += childTree.maxRelY - childTree.minRelY + vGap;
  }

  const axisEndY = rows.length > 0 ? rows[rows.length - 1].rowY + 56 : box.height / 2 + 120;
  let minRelX = -box.width / 2;
  let maxRelX = box.width / 2;
  const minRelY = -box.height / 2;
  let maxRelY = axisEndY;

  for (const row of rows) {
    minRelX = Math.min(minRelX, row.mainCx + row.tree.minRelX);
    maxRelX = Math.max(maxRelX, row.mainCx + row.tree.maxRelX);
    maxRelY = Math.max(maxRelY, row.rowY + row.tree.maxRelY);
  }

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

      // Vertical spine arrow
      cctx.edges.push({
        id: `vtimeline-axis-${rootNode.id}`,
        fromId: rootNode.id,
        toId: rootNode.id,
        path: `M ${absX} ${absY + box.height / 2} L ${absX} ${absY + axisEndY}`,
        isFilledTapered: false,
        color:
          rootNode.style.fill !== 'transparent' ? rootNode.style.fill : rootNode.style.branchColor,
        width: 3,
        markerEndArrow: true
      });

      for (const row of rows) {
        row.tree.commit(absX + row.mainCx, absY + row.rowY, rootNode, row.dirX, cctx, (from, to) => {
          const stemEndX = to.x - row.dirX * (to.width / 2);
          cctx.edges.push({
            id: `vtimeline-stem-${to.id}`,
            fromId: from.id,
            toId: to.id,
            path: `M ${absX} ${absY + row.rowY} L ${stemEndX} ${absY + row.rowY}`,
            isFilledTapered: false,
            color: to.style.branchColor,
            width: 2,
            markerDot: {
              x: absX,
              y: absY + row.rowY,
              r: 5,
              color: to.style.branchColor
            }
          });
        });
      }

      return {
        minX: absX + minRelX,
        maxX: absX + maxRelX,
        minY: absY + minRelY,
        maxY: absY + maxRelY
      };
    }
  };
}
