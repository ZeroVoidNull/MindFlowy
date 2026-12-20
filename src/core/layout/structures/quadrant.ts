import type { Topic } from '../../model/types';
import { resolveSheetTheme } from '../../themes/styleResolver';
import { buildBoundaryPath } from '../boundaryLayout';
import type { MeasuredTopicBox } from '../measure';
import {
  createLayoutNode,
  resolveDensityFactors,
  scaleGap,
  type LayoutBuildContext,
  type LayoutCommitContext,
  type SubtreeLayout
} from './types';

function hexToRgba(hex: string, alpha: number, fallback: string): string {
  const clean = hex.trim();
  const shortMatch = /^#([0-9a-fA-F]{3})$/.exec(clean);
  if (shortMatch) {
    const s = shortMatch[1];
    const r = parseInt(s[0] + s[0], 16);
    const g = parseInt(s[1] + s[1], 16);
    const b = parseInt(s[2] + s[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const fullMatch = /^#([0-9a-fA-F]{6})$/.exec(clean);
  if (fullMatch) {
    const s = fullMatch[1];
    const r = parseInt(s.slice(0, 2), 16);
    const g = parseInt(s.slice(2, 4), 16);
    const b = parseInt(s.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return fallback;
}

/**
 * Quadrant (`quadrant`) 2D layout structure.
 * Places the root topic as a top header and arranges the first 4 primary branches into a 2x2
 * quadrant grid (Q1 top-left, Q2 top-right, Q3 bottom-left, Q4 bottom-right). Any additional
 * branches (>4) extend downward cleanly in 2-column rows so no node is dropped.
 * Draws subtle quadrant background frames via `cctx.boundaries` and crisp cross axes via `cctx.edges`.
 */
export function layoutQuadrantSubtree(
  topic: Topic,
  box: MeasuredTopicBox,
  depth: number,
  branchIndex: number,
  ctx: LayoutBuildContext
): SubtreeLayout {
  const children = topic.folded ? [] : topic.children?.attached || [];

  if (children.length === 0) {
    const minRelX = -box.width / 2;
    const maxRelX = box.width / 2;
    const minRelY = -box.height / 2;
    const maxRelY = box.height / 2;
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
        return {
          minX: absX + minRelX,
          maxX: absX + maxRelX,
          minY: absY + minRelY,
          maxY: absY + maxRelY
        };
      }
    };
  }

  const { hScale, vScale } = resolveDensityFactors(ctx.sheet.layoutDensity);
  const headerGap = scaleGap(30, vScale);
  const axisGap = scaleGap(20, Math.min(hScale, vScale));
  const axisOverhang = 8;
  const cellPadX = scaleGap(18, hScale, 10);
  const cellPadY = scaleGap(16, vScale, 10);
  const minCellW = 190;
  const minCellH = 96;

  // Each quadrant stacks its sub-items cleanly using tree-right
  const cellTrees: SubtreeLayout[] = children.map((child, idx) => {
    const bIdx = depth === 0 ? idx : branchIndex;
    return ctx.measureSubtree(child, depth + 1, bIdx, 'tree-right', 1);
  });

  // Equal column width and equal row height across the 2-column quadrant grid
  let colWidth = minCellW;
  let rowHeight = minCellH;
  for (const t of cellTrees) {
    const contentW = t.maxRelX - t.minRelX;
    const contentH = t.maxRelY - t.minRelY;
    colWidth = Math.max(colWidth, contentW + cellPadX * 2);
    rowHeight = Math.max(rowHeight, contentH + cellPadY * 2);
  }

  const numRows = Math.ceil(cellTrees.length / 2);
  const gridWidth = colWidth * 2 + axisGap;
  const gridHeight = numRows * rowHeight + Math.max(0, numRows - 1) * axisGap;
  const gridTop = box.height / 2 + headerGap;

  const minRelX = Math.min(-box.width / 2, -gridWidth / 2 - axisOverhang);
  const maxRelX = Math.max(box.width / 2, gridWidth / 2 + axisOverhang);
  const minRelY = -box.height / 2;
  const maxRelY = gridTop + gridHeight + axisOverhang;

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

      const theme = resolveSheetTheme(cctx.sheet, { adaptDark: cctx.adaptDarkCanvas });
      const axisColor = rootNode.style.stroke || rootNode.style.branchColor;
      const absGridLeft = absX - gridWidth / 2;
      const absGridRight = absX + gridWidth / 2;
      const absGridTop = absY + gridTop;
      const absGridBottom = absGridTop + gridHeight;

      // Connector spine from root header down to vertical axis top
      cctx.edges.push({
        id: `quadrant-spine-${rootNode.id}`,
        fromId: rootNode.id,
        toId: rootNode.id,
        path: `M ${absX} ${absY + box.height / 2} L ${absX} ${absGridTop - axisOverhang}`,
        isFilledTapered: false,
        color: axisColor,
        width: 1.8
      });

      // Vertical central axis
      cctx.edges.push({
        id: `quadrant-axis-v-${rootNode.id}`,
        fromId: rootNode.id,
        toId: rootNode.id,
        path: `M ${absX} ${absGridTop - axisOverhang} L ${absX} ${absGridBottom + axisOverhang}`,
        isFilledTapered: false,
        color: axisColor,
        width: 1.8
      });

      // Primary horizontal cross axis & optional overflow row dividers
      if (numRows >= 2) {
        for (let r = 0; r < numRows - 1; r++) {
          const axisY = absGridTop + (r + 1) * rowHeight + r * axisGap + axisGap / 2;
          const isPrimaryAxis = r === 0;
          cctx.edges.push({
            id: `quadrant-axis-h-${rootNode.id}-${r}`,
            fromId: rootNode.id,
            toId: rootNode.id,
            path: `M ${absGridLeft - axisOverhang} ${axisY} L ${absGridRight + axisOverhang} ${axisY}`,
            isFilledTapered: false,
            color: axisColor,
            width: isPrimaryAxis ? 1.8 : 1.2,
            ...(isPrimaryAxis
              ? { markerDot: { x: absX, y: axisY, r: 4, color: axisColor } }
              : { strokeDasharray: '5 4' })
          });
        }
      } else {
        // Single-row (1-2 branches): draw subtle bottom baseline to complete the cross axes
        const axisY = absGridBottom + axisOverhang / 2;
        cctx.edges.push({
          id: `quadrant-axis-h-${rootNode.id}-0`,
          fromId: rootNode.id,
          toId: rootNode.id,
          path: `M ${absGridLeft - axisOverhang} ${axisY} L ${absGridRight + axisOverhang} ${axisY}`,
          isFilledTapered: false,
          color: axisColor,
          width: 1.6,
          markerDot: { x: absX, y: axisY, r: 3.5, color: axisColor }
        });
      }

      // Place each quadrant cell and draw subtle quadrant background frames via boundaries
      for (let i = 0; i < cellTrees.length; i++) {
        const t = cellTrees[i];
        const row = Math.floor(i / 2);
        const col = i % 2;

        const cellLeft = absGridLeft + col * (colWidth + axisGap);
        const cellTop = absGridTop + row * (rowHeight + axisGap);
        const accent = t.box.style.branchColor || axisColor;

        cctx.boundaries.push({
          id: `quadrant-cell-${rootNode.id}-${i}`,
          parentId: rootNode.id,
          range: [i, i],
          decorative: true,
          x: cellLeft,
          y: cellTop,
          width: colWidth,
          height: rowHeight,
          path: buildBoundaryPath(cellLeft, cellTop, colWidth, rowHeight, 'rounded-rect'),
          fill: hexToRgba(accent, theme.isDarkCanvas ? 0.12 : 0.07, theme.boundaryFill),
          stroke: hexToRgba(accent, theme.isDarkCanvas ? 0.42 : 0.3, theme.boundaryStroke),
          strokeDasharray: 'none'
        });

        const childAbsX = cellLeft + cellPadX - t.minRelX;
        const childAbsY = cellTop + cellPadY - t.minRelY;

        t.commit(childAbsX, childAbsY, rootNode, 1, cctx, () => {
          // Quadrant frame & cross axes visually connect the primary branches to the root header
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
