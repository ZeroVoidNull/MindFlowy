import type { LayoutEdge, LayoutNode, LayoutResult } from '../model/types';

export interface ViewportRectWorld {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ViewportCullingOptions {
  /** Minimum node count before culling activates (small maps render directly without overhead). */
  threshold?: number;
  /** World-space buffer margin (px) around the screen viewport to prevent pop-in during fast panning. */
  bufferPx?: number;
  /** Topic IDs that must always remain mounted (e.g., selected, editing, dragging sources). */
  pinnedIds?: ReadonlySet<string>;
}

export function computeWorldViewportRect(
  viewport: { panX: number; panY: number; scale: number },
  containerSize: { width: number; height: number },
  uiOffset: number,
  bufferPx = 280
): ViewportRectWorld {
  const safeScale = Math.max(0.1, viewport.scale);
  const originX = containerSize.width / 2 + viewport.panX + uiOffset;
  const originY = containerSize.height / 2 + viewport.panY;
  const padWorld = bufferPx / safeScale;

  return {
    minX: (0 - originX) / safeScale - padWorld,
    maxX: (containerSize.width - originX) / safeScale + padWorld,
    minY: (0 - originY) / safeScale - padWorld,
    maxY: (containerSize.height - originY) / safeScale + padWorld
  };
}

/**
 * Virtualizes large mind maps by culling off-screen SVG nodes and edges outside the visible world rect.
 * Always retains pinned IDs (selected/editing/dragging) and edges connected to any visible node.
 */
export function cullLayoutToViewport(
  layout: LayoutResult,
  viewport: { panX: number; panY: number; scale: number },
  containerSize: { width: number; height: number },
  uiOffset: number,
  options: ViewportCullingOptions = {}
): {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  culledCount: number;
  isVirtualizing: boolean;
} {
  const threshold = options.threshold ?? 120;
  if (layout.nodes.length <= threshold || containerSize.width <= 0 || containerSize.height <= 0) {
    return {
      nodes: layout.nodes,
      edges: layout.edges,
      culledCount: 0,
      isVirtualizing: false
    };
  }

  const rect = computeWorldViewportRect(
    viewport,
    containerSize,
    uiOffset,
    options.bufferPx ?? 280
  );
  const pinned = options.pinnedIds;
  const visibleNodeIds = new Set<string>();
  const visibleNodes: LayoutNode[] = [];

  for (const n of layout.nodes) {
    const halfW = n.width / 2;
    const halfH = n.height / 2;
    const intersects =
      n.x + halfW >= rect.minX &&
      n.x - halfW <= rect.maxX &&
      n.y + halfH >= rect.minY &&
      n.y - halfH <= rect.maxY;

    if (intersects || pinned?.has(n.id)) {
      visibleNodes.push(n);
      visibleNodeIds.add(n.id);
    }
  }

  const visibleEdges = layout.edges.filter(
    (e) => visibleNodeIds.has(e.fromId) || visibleNodeIds.has(e.toId)
  );

  return {
    nodes: visibleNodes,
    edges: visibleEdges,
    culledCount: layout.nodes.length - visibleNodes.length,
    isVirtualizing: true
  };
}
