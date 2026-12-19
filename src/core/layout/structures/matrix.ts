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

interface MeasuredMatrixRow {
  rowBox: MeasuredTopicBox;
  cells: SubtreeLayout[];
}

/**
 * Matrix (`matrix`) 2D tabular layout structure.
 * Places the root topic as a centered top title, arranges depth-1 branches as rows in the left
 * header column, and aligns depth-2 children into uniform-width columns across rows with crisp
 * grid borders and row/column dividers drawn via `cctx.edges`.
 */
export function layoutMatrixSubtree(
  topic: Topic,
  box: MeasuredTopicBox,
  depth: number,
  branchIndex: number,
  ctx: LayoutBuildContext
): SubtreeLayout {
  const rows = topic.folded ? [] : topic.children?.attached || [];

  if (rows.length === 0) {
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
  const headerGap = scaleGap(28, vScale);
  const cellPadX = scaleGap(18, hScale, 10);
  const cellPadY = scaleGap(14, vScale, 8);
  const minRowHeaderW = 140;
  const minDataColW = 148;
  const minRowH = 54;

  const measuredRows: MeasuredMatrixRow[] = rows.map((rowTopic, rIdx) => {
    const bIdx = depth === 0 ? rIdx : branchIndex;
    const rowBox = ctx.measureBox(rowTopic, depth + 1, bIdx, 'matrix');
    const rowChildren = rowTopic.folded ? [] : rowTopic.children?.attached || [];
    const cells = rowChildren.map((cellTopic) =>
      ctx.measureSubtree(cellTopic, depth + 2, bIdx, 'tree-right', 1)
    );
    return { rowBox, cells };
  });

  let maxCols = 0;
  let rowHeaderColW = minRowHeaderW;
  let dataColW = minDataColW;

  for (const row of measuredRows) {
    rowHeaderColW = Math.max(rowHeaderColW, row.rowBox.width + cellPadX * 2);
    maxCols = Math.max(maxCols, row.cells.length);
    for (const ct of row.cells) {
      dataColW = Math.max(dataColW, ct.maxRelX - ct.minRelX + cellPadX * 2);
    }
  }

  const rowHeights: number[] = measuredRows.map((row) => {
    let maxH = row.rowBox.height;
    for (const ct of row.cells) {
      maxH = Math.max(maxH, ct.maxRelY - ct.minRelY);
    }
    return Math.max(minRowH, maxH + cellPadY * 2);
  });

  const gridWidth = rowHeaderColW + maxCols * dataColW;
  const gridHeight = rowHeights.reduce((sum, h) => sum + h, 0);
  const tableWidth = Math.max(box.width + 24, gridWidth);
  const gridTop = box.height / 2 + headerGap;

  const minRelX = -tableWidth / 2 - 4;
  const maxRelX = tableWidth / 2 + 4;
  const minRelY = -box.height / 2;
  const maxRelY = gridTop + gridHeight + 6;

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

      const borderColor = rootNode.style.stroke || rootNode.style.branchColor;
      const absGridLeft = absX - gridWidth / 2;
      const absGridRight = absX + gridWidth / 2;
      const absGridTop = absY + gridTop;
      const absGridBottom = absGridTop + gridHeight;

      // Spine from root title down to top of matrix frame
      cctx.edges.push({
        id: `matrix-spine-${rootNode.id}`,
        fromId: rootNode.id,
        toId: rootNode.id,
        path: `M ${absX} ${absY + box.height / 2} L ${absX} ${absGridTop}`,
        isFilledTapered: false,
        color: borderColor,
        width: 2
      });

      // Outer matrix border rectangle
      cctx.edges.push({
        id: `matrix-frame-${rootNode.id}`,
        fromId: rootNode.id,
        toId: rootNode.id,
        path: `M ${absGridLeft} ${absGridTop} L ${absGridRight} ${absGridTop} L ${absGridRight} ${absGridBottom} L ${absGridLeft} ${absGridBottom} Z`,
        isFilledTapered: false,
        color: borderColor,
        width: 1.6
      });

      // Vertical divider between row header column and data columns
      if (maxCols > 0) {
        const headerSepX = absGridLeft + rowHeaderColW;
        cctx.edges.push({
          id: `matrix-header-sep-${rootNode.id}`,
          fromId: rootNode.id,
          toId: rootNode.id,
          path: `M ${headerSepX} ${absGridTop} L ${headerSepX} ${absGridBottom}`,
          isFilledTapered: false,
          color: borderColor,
          width: 1.5
        });

        // Uniform column vertical dividers
        for (let c = 1; c < maxCols; c++) {
          const sepX = headerSepX + c * dataColW;
          cctx.edges.push({
            id: `matrix-col-sep-${rootNode.id}-${c}`,
            fromId: rootNode.id,
            toId: rootNode.id,
            path: `M ${sepX} ${absGridTop} L ${sepX} ${absGridBottom}`,
            isFilledTapered: false,
            color: borderColor,
            width: 1.1
          });
        }
      }

      // Horizontal row dividers & row/cell node commits
      let curRowTop = absGridTop;
      for (let r = 0; r < measuredRows.length; r++) {
        const row = measuredRows[r];
        const rowH = rowHeights[r];

        if (r > 0) {
          cctx.edges.push({
            id: `matrix-row-sep-${rootNode.id}-${r}`,
            fromId: rootNode.id,
            toId: rootNode.id,
            path: `M ${absGridLeft} ${curRowTop} L ${absGridRight} ${curRowTop}`,
            isFilledTapered: false,
            color: borderColor,
            width: 1.1
          });
        }

        // Row header node centered in column 0
        const rowHeaderX = absGridLeft + rowHeaderColW / 2;
        const rowHeaderY = curRowTop + rowH / 2;
        const rowHeaderNode = createLayoutNode(row.rowBox, rowHeaderX, rowHeaderY, rootNode.id, 1);
        cctx.nodes.push(rowHeaderNode);
        cctx.nodeMap[rowHeaderNode.id] = rowHeaderNode;

        // Data cells aligned in uniform-width columns
        for (let c = 0; c < row.cells.length; c++) {
          const ct = row.cells[c];
          const cellLeft = absGridLeft + rowHeaderColW + c * dataColW;
          const cellW = ct.maxRelX - ct.minRelX;
          const cellH = ct.maxRelY - ct.minRelY;

          const cellAbsX = cellLeft + (dataColW - cellW) / 2 - ct.minRelX;
          const cellAbsY = curRowTop + (rowH - cellH) / 2 - ct.minRelY;

          ct.commit(cellAbsX, cellAbsY, rowHeaderNode, 1, cctx, () => {
            // Grid borders visually connect row headers and cells without cluttering crossing edges
          });
        }

        curRowTop += rowH;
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
