import type { ActiveModalKind, ModalKind } from '../../store/useUIStore';

export type ResizablePanelId = 'workspaceSidebar' | 'inspector' | 'aiPanel';

export type DetachableModalKind =
  | 'settings'
  | 'shortcuts'
  | 'licenses'
  | 'pluginManager'
  | 'markerStudio'
  | 'home';

export const DETACHABLE_MODAL_KINDS: readonly DetachableModalKind[] = [
  'settings',
  'shortcuts',
  'licenses',
  'pluginManager',
  'markerStudio',
  'home'
] as const;

export const DETACHABLE_MODAL_SET: ReadonlySet<string> = new Set(DETACHABLE_MODAL_KINDS);

export function isDetachableModal(modal: ModalKind): modal is DetachableModalKind {
  return DETACHABLE_MODAL_SET.has(modal);
}

export interface PanelWidthSpec {
  defaultWidth: number;
  minWidth: number;
  maxWidth: number;
  maxViewportRatio: number;
  storageKey: string;
}

export const PANEL_WIDTH_SPECS: Record<ResizablePanelId, PanelWidthSpec> = {
  workspaceSidebar: {
    defaultWidth: 288,
    minWidth: 220,
    maxWidth: 480,
    maxViewportRatio: 0.42,
    storageKey: 'mf_sidebar_width'
  },
  inspector: {
    defaultWidth: 312,
    minWidth: 260,
    maxWidth: 520,
    maxViewportRatio: 0.42,
    storageKey: 'mf_inspector_width'
  },
  aiPanel: {
    defaultWidth: 376,
    minWidth: 300,
    maxWidth: 680,
    maxViewportRatio: 0.5,
    storageKey: 'mf_ai_panel_width'
  }
};

export const NOTE_POPOVER_SIZE_SPEC = {
  defaultWidth: 332,
  defaultHeight: 268,
  minWidth: 260,
  minHeight: 200,
  maxWidth: 680,
  maxHeight: 620,
  storageKey: 'mf_note_popover_size'
} as const;

export const FLOATING_MODAL_SIZE_STORAGE_PREFIX = 'mf_modal_size_';

export interface PanelLayoutSnapshot {
  workspaceSidebarOpen: boolean;
  inspectorOpen: boolean;
  aiPanelOpen: boolean;
  workspaceSidebarWidth: number;
  inspectorWidth: number;
  aiPanelWidth: number;
  zenMode?: boolean;
  viewMode?: 'mindmap' | 'split' | 'outline' | 'gantt' | 'kanban';
  documentTabBarVisible?: boolean;
}

export const TITLE_BAR_HEIGHT = 52;
export const DOCUMENT_TAB_BAR_HEIGHT = 36;
export const DOCK_EDGE_GAP = 8;
export const DOCK_TOOLBAR_GAP = 8;
export const WIDE_LAYOUT_BREAKPOINT = 920;

export function computeTopChromeOffset(documentTabBarVisible: boolean, zenMode = false): number {
  return !zenMode && documentTabBarVisible ? DOCUMENT_TAB_BAR_HEIGHT : 0;
}

export interface OutlineIndentMetrics {
  /** Margin-left for the nested children rail (aligns 1px guide line under parent disclosure icon). */
  guideMarginLeft: number;
  /** Padding-left inside the nested children rail before child rows begin. */
  childrenPaddingLeft: number;
  /** Effective linear horizontal indentation added per nesting level (guideMarginLeft + 1px border + childrenPaddingLeft). */
  stepPx: number;
}

export const OUTLINE_INDENT_METRICS: Record<'embedded' | 'full', OutlineIndentMetrics> = {
  embedded: {
    guideMarginLeft: 13,
    childrenPaddingLeft: 2,
    stepPx: 16
  },
  full: {
    guideMarginLeft: 17,
    childrenPaddingLeft: 4,
    stepPx: 22
  }
};

export function getOutlineIndentMetrics(embedded: boolean): OutlineIndentMetrics {
  return embedded ? OUTLINE_INDENT_METRICS.embedded : OUTLINE_INDENT_METRICS.full;
}

/**
 * Computes total horizontal indentation for an outline topic at a given tree depth.
 * Strictly linear O(depth) per level (never quadratic nested accumulation).
 */
export function computeOutlineCumulativeIndentPx(depth: number, embedded: boolean): number {
  const safeDepth = Number.isFinite(depth) ? Math.max(0, Math.floor(depth)) : 0;
  return safeDepth * getOutlineIndentMetrics(embedded).stepPx;
}

export interface SplitLayoutGeometry {
  /** Left offset reserved so the split outline pane does not sit behind a docked WorkspaceSidebar on wide viewports. */
  leftOffset: number;
  /** Clamped split outline pane width ensuring the mind-map canvas retains usable room. */
  outlineWidth: number;
}

export function computeSplitLayoutGeometry(
  state: {
    workspaceSidebarOpen: boolean;
    workspaceSidebarWidth: number;
    splitOutlineWidth: number;
    zenMode?: boolean;
  },
  viewportWidth: number
): SplitLayoutGeometry {
  const vw = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280;
  const leftOffset =
    !state.zenMode && state.workspaceSidebarOpen && vw > WIDE_LAYOUT_BREAKPOINT
      ? clampPanelWidth('workspaceSidebar', state.workspaceSidebarWidth, vw) +
        DOCK_EDGE_GAP +
        DOCK_TOOLBAR_GAP
      : 0;
  const available = Math.max(360, vw - leftOffset);
  const minCanvasRoom = available >= 760 ? 360 : Math.floor(available * 0.45);
  const maxOutline = Math.max(220, Math.min(640, available - minCanvasRoom));
  const rawOutline = Number.isFinite(state.splitOutlineWidth) ? state.splitOutlineWidth : 340;
  const outlineWidth = Math.round(Math.max(220, Math.min(maxOutline, rawOutline)));
  return { leftOffset, outlineWidth };
}

export function clampPanelWidth(
  panel: ResizablePanelId,
  width: number,
  viewportWidth?: number
): number {
  const spec = PANEL_WIDTH_SPECS[panel];
  if (!Number.isFinite(width)) return spec.defaultWidth;
  const maxByViewport =
    typeof viewportWidth === 'number' && viewportWidth > 0
      ? Math.max(spec.minWidth, Math.floor(viewportWidth * spec.maxViewportRatio))
      : spec.maxWidth;
  const effectiveMax = Math.min(spec.maxWidth, maxByViewport);
  return Math.round(Math.max(spec.minWidth, Math.min(effectiveMax, width)));
}

export function computeEffectiveSideWidths(
  state: PanelLayoutSnapshot,
  containerWidth: number
): {
  leftPanelWidth: number;
  rightPanelWidth: number;
  leftDockedWidth: number;
  rightDockedWidth: number;
} {
  if (state.zenMode) {
    return {
      leftPanelWidth: 0,
      rightPanelWidth: 0,
      leftDockedWidth: 0,
      rightDockedWidth: 0
    };
  }
  const leftPanelWidth =
    state.workspaceSidebarOpen && state.viewMode !== 'split'
      ? clampPanelWidth('workspaceSidebar', state.workspaceSidebarWidth, containerWidth)
      : 0;
  const rightPanelWidth = state.aiPanelOpen
    ? clampPanelWidth('aiPanel', state.aiPanelWidth, containerWidth)
    : state.inspectorOpen
      ? clampPanelWidth('inspector', state.inspectorWidth, containerWidth)
      : 0;

  if (containerWidth <= WIDE_LAYOUT_BREAKPOINT) {
    return {
      leftPanelWidth,
      rightPanelWidth,
      leftDockedWidth: 0,
      rightDockedWidth: 0
    };
  }

  return {
    leftPanelWidth,
    rightPanelWidth,
    leftDockedWidth: leftPanelWidth > 0 ? leftPanelWidth + DOCK_EDGE_GAP : 0,
    rightDockedWidth: rightPanelWidth > 0 ? rightPanelWidth + DOCK_EDGE_GAP : 0
  };
}

/**
 * Horizontal center shift for the mind map canvas so the logical center aligns
 * with the unobstructed viewport between left & right docked glass drawers.
 */
export function computeHorizontalUiOffset(
  state: PanelLayoutSnapshot,
  containerWidth: number
): number {
  const { leftDockedWidth, rightDockedWidth } = computeEffectiveSideWidths(state, containerWidth);
  return Math.round((leftDockedWidth - rightDockedWidth) / 2);
}

/**
 * Dynamic layout insets for Toolbar, SheetTabs, OutlineView, Popovers and viewport fitting.
 */
export function computeLayoutInsets(state: PanelLayoutSnapshot, containerWidth: number): {
  toolbarLeft: number;
  toolbarRight: number;
  sheetLeft: number;
  sheetMaxWidthPx: number;
  popoverRight: number;
  outlinePaddingLeft: number;
  outlinePaddingRight: number;
  safeLeft: number;
  safeRight: number;
  safeTop: number;
  topOffset: number;
  fitRightDeduction: number;
  fitLeftDeduction: number;
  fitTopDeduction: number;
} {
  const { leftPanelWidth, rightPanelWidth } = computeEffectiveSideWidths(state, containerWidth);
  const isWide = containerWidth > WIDE_LAYOUT_BREAKPOINT;
  const topOffset = computeTopChromeOffset(Boolean(state.documentTabBarVisible), Boolean(state.zenMode));

  const leftOccupied = isWide && leftPanelWidth > 0 ? leftPanelWidth + DOCK_EDGE_GAP + DOCK_TOOLBAR_GAP : DOCK_EDGE_GAP;
  const rightOccupied = isWide && rightPanelWidth > 0 ? rightPanelWidth + DOCK_EDGE_GAP + DOCK_TOOLBAR_GAP : DOCK_EDGE_GAP;

  const rightOutlineWidth =
    isWide && state.aiPanelOpen
      ? clampPanelWidth('aiPanel', state.aiPanelWidth, containerWidth) + DOCK_EDGE_GAP + DOCK_TOOLBAR_GAP
      : 16;

  // Reserve room on the right for the bottom MiniMap dock (~352px) so SheetTabs never collides
  const sheetLeft = leftOccupied;
  const sheetMaxWidthPx = Math.max(180, containerWidth - sheetLeft - 356);

  return {
    toolbarLeft: leftOccupied,
    toolbarRight: rightOccupied,
    sheetLeft,
    sheetMaxWidthPx,
    popoverRight: rightPanelWidth > 0 ? rightPanelWidth + DOCK_EDGE_GAP + DOCK_TOOLBAR_GAP : 12,
    outlinePaddingLeft: isWide && leftPanelWidth > 0 ? leftOccupied : 16,
    outlinePaddingRight: rightOutlineWidth,
    safeLeft: isWide && leftPanelWidth > 0 ? leftOccupied : 24,
    safeRight: isWide && rightPanelWidth > 0 ? rightOccupied : 24,
    safeTop: 134 + topOffset,
    topOffset,
    fitLeftDeduction: isWide && leftPanelWidth > 0 ? leftOccupied : 16,
    fitRightDeduction: isWide && rightPanelWidth > 0 ? rightOccupied : 16,
    fitTopDeduction: 186 + topOffset
  };
}

export interface FloatingRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FloatingBounds {
  minWidth: number;
  minHeight: number;
  maxWidth?: number;
  maxHeight?: number;
  margin?: number;
  minVisibleHeaderPx?: number;
}

/**
 * Clamps a floating panel or modal rectangle so it stays reachable inside the viewport
 * during drags, resizes, or browser/Electron window shrinks.
 */
export function clampFloatingRect(
  rect: FloatingRect,
  viewport: { width: number; height: number },
  bounds: FloatingBounds
): FloatingRect {
  const margin = bounds.margin ?? 8;
  const minHeader = bounds.minVisibleHeaderPx ?? 48;
  const vw = Math.max(320, viewport.width);
  const vh = Math.max(240, viewport.height);

  const maxW = Math.min(bounds.maxWidth ?? vw - margin * 2, vw - margin * 2);
  const maxH = Math.min(bounds.maxHeight ?? vh - margin * 2, vh - margin * 2);

  const effMinW = Math.min(bounds.minWidth, maxW);
  const effMinH = Math.min(bounds.minHeight, maxH);

  const width = Math.round(Math.max(effMinW, Math.min(maxW, rect.width)));
  const height = Math.round(Math.max(effMinH, Math.min(maxH, rect.height)));

  const minX = Math.min(margin, vw - Math.min(width, 120));
  const maxX = Math.max(margin, vw - Math.min(width, 120));
  const clampedX = Math.round(Math.max(margin - width + Math.min(width, 140), Math.min(vw - Math.min(width, 140), rect.x)));
  const safeX = Number.isFinite(clampedX) ? clampedX : Math.round((vw - width) / 2);

  const maxY = Math.max(margin, vh - minHeader);
  const clampedY = Math.round(Math.max(margin, Math.min(maxY, rect.y)));

  // Keep inside viewport margins cleanly when width fits
  const finalX =
    rect.x >= margin && rect.x + width <= vw - margin
      ? Math.round(rect.x)
      : Math.max(Math.min(minX, safeX), Math.min(Math.max(maxX, safeX), safeX));

  return {
    x: finalX,
    y: clampedY,
    width,
    height
  };
}

export function isStandaloneModalWindowContext(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('window') === 'modal';
  } catch {
    return false;
  }
}

export function readStoredPanelWidth(panel: ResizablePanelId): number {
  const spec = PANEL_WIDTH_SPECS[panel];
  try {
    if (typeof localStorage === 'undefined') return spec.defaultWidth;
    const raw = localStorage.getItem(spec.storageKey);
    if (!raw) return spec.defaultWidth;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return spec.defaultWidth;
    return clampPanelWidth(panel, parsed);
  } catch {
    return spec.defaultWidth;
  }
}

export function writeStoredPanelWidth(panel: ResizablePanelId, width: number): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PANEL_WIDTH_SPECS[panel].storageKey, String(Math.round(width)));
    }
  } catch {
    // ignore storage errors
  }
}

export function readStoredFloatingSize(
  storageKey: string
): { width: number; height: number } | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { width?: unknown; height?: unknown };
    if (
      typeof parsed?.width === 'number' &&
      Number.isFinite(parsed.width) &&
      typeof parsed?.height === 'number' &&
      Number.isFinite(parsed.height)
    ) {
      return { width: Math.round(parsed.width), height: Math.round(parsed.height) };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeStoredFloatingSize(
  storageKey: string,
  size: { width: number; height: number }
): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ width: Math.round(size.width), height: Math.round(size.height) })
      );
    }
  } catch {
    // ignore storage errors
  }
}

export function clearStoredFloatingGeometry(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(PANEL_WIDTH_SPECS.workspaceSidebar.storageKey);
    localStorage.removeItem(PANEL_WIDTH_SPECS.inspector.storageKey);
    localStorage.removeItem(PANEL_WIDTH_SPECS.aiPanel.storageKey);
    localStorage.removeItem(NOTE_POPOVER_SIZE_SPEC.storageKey);
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(FLOATING_MODAL_SIZE_STORAGE_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }
}

export type ModalSizeKey = ActiveModalKind;
