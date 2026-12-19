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

export function layoutTimelineSubtree(
  topic: Topic,
  box: MeasuredTopicBox,
  depth: number,
  branchIndex: number,
  ctx: LayoutBuildContext
): SubtreeLayout {
  const children = topic.folded ? [] : topic.children?.attached || [];
  const { hScale, vScale } = resolveDensityFactors(ctx.sheet.layoutDensity);
  const hGap = scaleGap(36, hScale);
  const stemHeight = scaleGap(42, vScale);

  interface MilestoneCol {
    dirY: -1 | 1;
    colX: number;
    mainCy: number;
    tree: SubtreeLayout;
  }

  const cols: MilestoneCol[] = [];
  let curX = box.width / 2 + scaleGap(54, hScale);

  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    const dirY: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const bIdx = depth === 0 ? i : branchIndex;
    const subDefault = dirY > 0 ? 'org-down' : 'org-up';
    const childTree = ctx.measureSubtree(child, depth + 1, bIdx, subDefault, 1);

    const colX = curX + (-childTree.minRelX);
    const innerSpanY = dirY > 0 ? Math.max(childTree.box.height / 2, -childTree.minRelY) : Math.max(childTree.box.height / 2, childTree.maxRelY);
    const mainCy = dirY * (stemHeight + innerSpanY);

    cols.push({ dirY, colX, mainCy, tree: childTree });
    curX += (childTree.maxRelX - childTree.minRelX) + hGap;
  }

  const axisEndX = cols.length > 0 ? cols[cols.length - 1].colX + 64 : box.width / 2 + 120;
  const minRelX = -box.width / 2;
  let maxRelX = axisEndX;
  let minRelY = -box.height / 2;
  let maxRelY = box.height / 2;

  for (const col of cols) {
    maxRelX = Math.max(maxRelX, col.colX + col.tree.maxRelX);
    minRelY = Math.min(minRelY, col.mainCy + col.tree.minRelY);
    maxRelY = Math.max(maxRelY, col.mainCy + col.tree.maxRelY);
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

      cctx.edges.push({
        id: `timeline-axis-${rootNode.id}`,
        fromId: rootNode.id,
        toId: rootNode.id,
        path: `M ${absX + box.width / 2} ${absY} L ${absX + axisEndX} ${absY}`,
        isFilledTapered: false,
        color: rootNode.style.fill !== 'transparent' ? rootNode.style.fill : rootNode.style.branchColor,
        width: 3,
        markerEndArrow: true
      });

      for (const col of cols) {
        col.tree.commit(absX + col.colX, absY + col.mainCy, rootNode, 1, cctx, (from, to) => {
          const stemEndY = to.y - col.dirY * (to.height / 2);
          cctx.edges.push({
            id: `timeline-stem-${to.id}`,
            fromId: from.id,
            toId: to.id,
            path: `M ${absX + col.colX} ${absY} L ${absX + col.colX} ${stemEndY}`,
            isFilledTapered: false,
            color: to.style.branchColor,
            width: 2,
            markerDot: {
              x: absX + col.colX,
              y: absY,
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
