import type { StructureType, Topic } from '../../model/types';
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

/**
 * Fishbone layout:
 * - fishbone-left: head on LEFT, spine runs RIGHT (+1)
 * - fishbone-right: head on RIGHT, spine runs LEFT (-1)
 */
export function layoutFishboneSubtree(
  topic: Topic,
  box: MeasuredTopicBox,
  depth: number,
  branchIndex: number,
  structure: StructureType,
  ctx: LayoutBuildContext
): SubtreeLayout {
  // Spine runs away from the head
  const spineDir: -1 | 1 = structure === 'fishbone-right' ? -1 : 1;
  const subLogicStructure: StructureType = spineDir > 0 ? 'logic-right' : 'logic-left';
  const children = topic.folded ? [] : topic.children?.attached || [];

  interface PlacedSubBone {
    cy: number;
    anchorX: number;
    subCx: number;
    tree: SubtreeLayout;
  }

  interface RibPlan {
    dirY: -1 | 1;
    spineX: number;
    tipX: number;
    tipY: number;
    mainBox: MeasuredTopicBox;
    mainNodeCy: number;
    subs: PlacedSubBone[];
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  }

  const { hScale, vScale } = resolveDensityFactors(ctx.sheet.layoutDensity);
  const ribPlans: RibPlan[] = [];
  let topCursorX = spineDir * (box.width / 2 + scaleGap(56, hScale));
  let botCursorX = spineDir * (box.width / 2 + scaleGap(104, hScale));

  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    const dirY: -1 | 1 = i % 2 === 0 ? -1 : 1;
    const bIdx = depth === 0 ? i : branchIndex;
    const mainTree = ctx.measureSubtree(child, depth + 1, bIdx, subLogicStructure, spineDir);
    const grandChildren = child.folded ? [] : child.children?.attached || [];

    const subTrees = grandChildren.map((gc) =>
      ctx.measureSubtree(gc, depth + 2, bIdx, subLogicStructure, spineDir)
    );

    const subGap = scaleGap(14, vScale);
    const totalSubsH = subTrees.reduce((sum, st, idx) => sum + (st.maxRelY - st.minRelY) + (idx > 0 ? subGap : 0), 0);
    const ribLenY = Math.max(scaleGap(104, vScale, 68), totalSubsH + mainTree.box.height + scaleGap(44, vScale));
    const slopeDx = ribLenY * 0.46;

    // Max horizontal footprint along spineDir
    let maxSubExtent = 0;
    for (const st of subTrees) {
      const span = st.maxRelX - st.minRelX;
      maxSubExtent = Math.max(maxSubExtent, span + 26);
    }

    const spineX = dirY < 0 ? topCursorX : botCursorX;
    const tipX = spineX + spineDir * slopeDx;
    const tipY = dirY * ribLenY;
    const mainNodeCy = tipY + dirY * (mainTree.box.height / 2 + 6);

    const placedSubs: PlacedSubBone[] = [];
    let curY = dirY * 32;
    for (const st of subTrees) {
      const spanHalf = dirY > 0 ? -st.minRelY : st.maxRelY;
      const cy = curY + dirY * spanHalf;
      const frac = Math.min(0.92, Math.abs(cy) / ribLenY);
      const anchorX = spineX + spineDir * slopeDx * frac;
      const backSpan = spineDir > 0 ? Math.max(st.box.width / 2, -st.minRelX) : Math.max(st.box.width / 2, st.maxRelX);
      const subCx = anchorX + spineDir * (22 + backSpan);
      placedSubs.push({ cy, anchorX, subCx, tree: st });
      curY += dirY * ((st.maxRelY - st.minRelY) + subGap);
    }

    const stepAlongSpine = Math.max(
      scaleGap(135, hScale, 90),
      slopeDx + maxSubExtent * 0.85,
      mainTree.box.width + scaleGap(44, hScale)
    );
    if (dirY < 0) {
      topCursorX += spineDir * stepAlongSpine;
    } else {
      botCursorX += spineDir * stepAlongSpine;
    }

    let rMinX = Math.min(spineX, tipX - mainTree.box.width / 2);
    let rMaxX = Math.max(spineX, tipX + mainTree.box.width / 2);
    let rMinY = Math.min(0, mainNodeCy - mainTree.box.height / 2);
    let rMaxY = Math.max(0, mainNodeCy + mainTree.box.height / 2);
    for (const ps of placedSubs) {
      rMinX = Math.min(rMinX, ps.subCx + ps.tree.minRelX);
      rMaxX = Math.max(rMaxX, ps.subCx + ps.tree.maxRelX);
      rMinY = Math.min(rMinY, ps.cy + ps.tree.minRelY);
      rMaxY = Math.max(rMaxY, ps.cy + ps.tree.maxRelY);
    }

    ribPlans.push({
      dirY,
      spineX,
      tipX,
      tipY,
      mainBox: mainTree.box,
      mainNodeCy,
      subs: placedSubs,
      minX: rMinX,
      maxX: rMaxX,
      minY: rMinY,
      maxY: rMaxY
    });
  }

  let tailEndX = spineDir * (box.width / 2 + 120);
  if (ribPlans.length > 0) {
    tailEndX = ribPlans.reduce((ext, r) => (spineDir > 0 ? Math.max(ext, r.spineX + 60) : Math.min(ext, r.spineX - 60)), tailEndX);
  }

  let minRelX = Math.min(-box.width / 2, tailEndX);
  let maxRelX = Math.max(box.width / 2, tailEndX);
  let minRelY = -box.height / 2;
  let maxRelY = box.height / 2;

  for (const r of ribPlans) {
    minRelX = Math.min(minRelX, r.minX);
    maxRelX = Math.max(maxRelX, r.maxX);
    minRelY = Math.min(minRelY, r.minY);
    maxRelY = Math.max(maxRelY, r.maxY);
  }

  return {
    box,
    minRelX,
    maxRelX,
    minRelY,
    maxRelY,
    commit(absX, absY, parentNode, side, cctx: LayoutCommitContext, overrideEdge) {
      const headNode = createLayoutNode(box, absX, absY, parentNode?.id ?? null, side);
      cctx.nodes.push(headNode);
      cctx.nodeMap[headNode.id] = headNode;

      if (parentNode && overrideEdge) {
        overrideEdge(parentNode, headNode);
      }

      // Main spine from tail to head
      const spineStartX = absX + tailEndX;
      const spineHeadX = absX + spineDir * (box.width / 2 + 6);
      cctx.edges.push({
        id: `fish-spine-${headNode.id}`,
        fromId: headNode.id,
        toId: headNode.id,
        path: `M ${spineStartX} ${absY} L ${spineHeadX} ${absY}`,
        isFilledTapered: false,
        color: headNode.style.fill !== 'transparent' ? headNode.style.fill : headNode.style.branchColor,
        width: 3.2,
        markerEndArrow: true
      });

      const boundsList: AbsBounds[] = [];
      for (const r of ribPlans) {
        const mainNode = createLayoutNode(
          r.mainBox,
          absX + r.tipX,
          absY + r.mainNodeCy,
          headNode.id,
          spineDir
        );
        cctx.nodes.push(mainNode);
        cctx.nodeMap[mainNode.id] = mainNode;

        cctx.edges.push({
          id: `fish-rib-${mainNode.id}`,
          fromId: headNode.id,
          toId: mainNode.id,
          path: `M ${absX + r.spineX} ${absY} L ${absX + r.tipX} ${absY + r.tipY}`,
          isFilledTapered: false,
          color: mainNode.style.branchColor,
          width: 2.3
        });

        for (const ps of r.subs) {
          const sb = ps.tree.commit(absX + ps.subCx, absY + ps.cy, mainNode, spineDir, cctx, (from, to) => {
            const x1 = absX + ps.anchorX;
            const y1 = absY + ps.cy;
            const x2 = to.x - spineDir * (to.width / 2);
            const y2 = to.y;
            cctx.edges.push({
              id: `fish-sub-${from.id}-${to.id}`,
              fromId: from.id,
              toId: to.id,
              path: `M ${x1} ${y1} L ${x2} ${y2}`,
              isFilledTapered: false,
              color: mainNode.style.branchColor,
              width: 1.5
            });
          });
          boundsList.push(sb);
        }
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
