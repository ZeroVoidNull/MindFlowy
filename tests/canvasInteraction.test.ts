import { beforeEach, describe, expect, it } from 'vitest';
import { createTopic, createWorkbookFromTemplate } from '../src/core/model/factory';
import { findTopicWithParent, pruneDescendantTopicIds } from '../src/core/model/treeUtils';
import {
  computeContextMenuPosition,
  computeEdgeAutoPanVelocity,
  computeSubmenuPosition,
  findNodesInMarquee,
  hasMovedBeyondTolerance,
  MARQUEE_DRAG_THRESHOLD,
  MARQUEE_EDGE_PAN_MAX_SPEED,
  mergeMarqueeSelection,
  normalizeMarqueeRect,
  resolveCanvasPointerIntent
} from '../src/core/viewport/canvasInteraction';
import { useUIStore } from '../src/store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../src/store/useWorkbookStore';

describe('Canvas Interaction: Marquee Geometry, Edge Auto-Pan & Context Menu Positioning', () => {
  const sampleNodes = [
    { id: 'n1', x: 0, y: 0, width: 100, height: 40 },
    { id: 'n2', x: 200, y: 80, width: 80, height: 40 },
    { id: 'n3', x: -180, y: -120, width: 120, height: 50 }
  ];

  it('finds intersecting nodes accurately for normal, reversed, partial, edge-touch, and empty marquees', () => {
    // Normal top-left -> bottom-right covering n1 and n2
    expect(findNodesInMarquee(sampleNodes, { x1: -60, y1: -30, x2: 250, y2: 110 })).toEqual([
      'n1',
      'n2'
    ]);

    // Reversed bottom-right -> top-left drag covering n3 and n1
    const norm = normalizeMarqueeRect({ x1: 60, y1: 30, x2: -250, y2: -150 });
    expect(norm.minX).toBe(-250);
    expect(norm.maxX).toBe(60);
    expect(findNodesInMarquee(sampleNodes, { x1: 60, y1: 30, x2: -250, y2: -150 })).toEqual([
      'n1',
      'n3'
    ]);

    // Partial overlap with n2 (n2 spans x: 160..240, y: 60..100)
    expect(findNodesInMarquee(sampleNodes, { x1: 230, y1: 95, x2: 300, y2: 140 })).toEqual([
      'n2'
    ]);

    // Exact boundary touch on n1 right edge (x = 50)
    expect(findNodesInMarquee(sampleNodes, { x1: 50, y1: 0, x2: 120, y2: 10 })).toEqual(['n1']);

    // Zero hits
    expect(findNodesInMarquee(sampleNodes, { x1: 400, y1: 400, x2: 500, y2: 500 })).toEqual([]);
  });

  it('merges marquee selection with deduplication for replace and additive modes', () => {
    expect(mergeMarqueeSelection(['n1', 'n2'], ['n2', 'n3', 'n2'], false)).toEqual(['n2', 'n3']);
    expect(mergeMarqueeSelection(['n1', 'n2'], ['n2', 'n3', 'n1'], true)).toEqual([
      'n1',
      'n2',
      'n3'
    ]);
  });

  it('detects movement beyond drag threshold cleanly', () => {
    expect(hasMovedBeyondTolerance(100, 100, 102, 103)).toBe(false); // dist ≈ 3.61 <= 4
    expect(hasMovedBeyondTolerance(100, 100, 104, 100)).toBe(false); // dist = 4 <= 4
    expect(hasMovedBeyondTolerance(100, 100, 105, 100)).toBe(true); // dist = 5 > 4
    expect(
      hasMovedBeyondTolerance(100, 100, 100 + MARQUEE_DRAG_THRESHOLD, 101)
    ).toBe(true);
  });

  it('computes smooth edge auto-pan velocities within edge margins and zero in center', () => {
    const rect = { left: 0, top: 0, right: 1000, bottom: 700, width: 1000, height: 700 };

    expect(computeEdgeAutoPanVelocity(500, 350, rect)).toEqual({ dx: 0, dy: 0 });
    expect(computeEdgeAutoPanVelocity(36, 36, rect)).toEqual({ dx: 0, dy: 0 });

    const nearLeftTop = computeEdgeAutoPanVelocity(18, 0, rect, 36, 14);
    expect(nearLeftTop.dx).toBeCloseTo(7, 5);
    expect(nearLeftTop.dy).toBeCloseTo(14, 5);

    const pastRightBottom = computeEdgeAutoPanVelocity(1020, 740, rect, 36, MARQUEE_EDGE_PAN_MAX_SPEED);
    expect(pastRightBottom.dx).toBe(-MARQUEE_EDGE_PAN_MAX_SPEED);
    expect(pastRightBottom.dy).toBe(-MARQUEE_EDGE_PAN_MAX_SPEED);
  });

  it('computes flipped and viewport-clamped positions for context menus and AI flyout submenus', () => {
    // Normal top-left placement
    expect(computeContextMenuPosition(120, 140, 268, 360, 1280, 800)).toEqual({
      left: 120,
      top: 140
    });

    // Near bottom-right flips left and up
    expect(computeContextMenuPosition(1200, 720, 268, 360, 1280, 800)).toEqual({
      left: 932,
      top: 360
    });

    // Tiny viewport clamps safely within margin
    expect(computeContextMenuPosition(5, 5, 268, 500, 320, 420, 10)).toEqual({
      left: 10,
      top: 10
    });

    // Submenu opens right when space permits
    expect(
      computeSubmenuPosition(
        { left: 200, right: 468, top: 240, bottom: 276 },
        236,
        280,
        1280,
        800
      )
    ).toEqual({
      left: 472,
      top: 240,
      side: 'right'
    });

    // Submenu flips left near right edge and clamps vertically
    expect(
      computeSubmenuPosition(
        { left: 960, right: 1228, top: 600, bottom: 636 },
        236,
        280,
        1280,
        800
      )
    ).toEqual({
      left: 720,
      top: 510,
      side: 'left'
    });
  });
});

describe('Tree Descendant Pruning & Multi-Select Store Operations', () => {
  beforeEach(() => {
    const wb = createWorkbookFromTemplate('product-roadmap');
    useWorkbookStore.getState().loadWorkbook(wb, '交互测试');
    useUIStore.getState().resetPreferences();
    useUIStore.getState().setContextMenu(null);
  });

  it('prunes selected descendants when their ancestor is also selected', () => {
    const sheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    const root = sheet.rootTopic;
    const b0 = root.children.attached[0];
    const b0c0 = b0.children.attached[0];
    const b1 = root.children.attached[1];
    const b1c0 = b1.children.attached[0];

    expect(pruneDescendantTopicIds(root, [b0c0.id, b0.id, b1c0.id, b1.id])).toEqual([
      b0.id,
      b1.id
    ]);
    expect(pruneDescendantTopicIds(root, [b0.id, b1.id])).toEqual([b0.id, b1.id]);
    expect(pruneDescendantTopicIds(root, [b0c0.id])).toEqual([b0c0.id]);
  });

  it('avoids duplicating descendants when copying & pasting a marquee-selected parent + children', () => {
    const wb = useWorkbookStore.getState();
    const sheet = getActiveSheetFromWorkbook(wb.workbook);
    const b0 = sheet.rootTopic.children.attached[0];
    const childCount = b0.children.attached.length;
    const targetLeaf = sheet.rootTopic.children.attached[1];

    expect(childCount).toBeGreaterThan(0);

    wb.selectMultiple([b0.id, ...b0.children.attached.map((c) => c.id)]);
    wb.copySelected();
    wb.selectTopic(targetLeaf.id);
    wb.pasteToSelected();

    const updatedSheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    const updatedTarget = findTopicWithParent(updatedSheet.rootTopic, targetLeaf.id)!.topic;
    const pastedBranches = updatedTarget.children.attached.filter((c) => c.title === b0.title);
    expect(pastedBranches.length).toBe(1);
    expect(pastedBranches[0].children.attached.length).toBe(childCount);
  });

  it('falls back safely when deleting multiple siblings or parent + child together', () => {
    const wb = useWorkbookStore.getState();
    const sheet = getActiveSheetFromWorkbook(wb.workbook);
    const root = sheet.rootTopic;
    const b0 = root.children.attached[0];
    const b0c0 = b0.children.attached[0];
    const b1 = root.children.attached[1];

    wb.selectMultiple([b0c0.id, b0.id, b1.id]);
    wb.deleteSelected();

    const state = useWorkbookStore.getState();
    const updatedSheet = getActiveSheetFromWorkbook(state.workbook);
    expect(findTopicWithParent(updatedSheet.rootTopic, b0.id)).toBeNull();
    expect(findTopicWithParent(updatedSheet.rootTopic, b1.id)).toBeNull();
    expect(state.selectedTopicIds.length).toBe(1);
    expect(findTopicWithParent(updatedSheet.rootTopic, state.selectedTopicIds[0])).not.toBeNull();
  });

  it('creates sibling-range boundary and summary cleanly when descendants are also marquee-selected', () => {
    const wb = useWorkbookStore.getState();
    const sheet = getActiveSheetFromWorkbook(wb.workbook);
    const root = sheet.rootTopic;
    root.boundaries = [];
    root.summaries = [];
    root.children.summary = [];

    const b0 = root.children.attached[0];
    const b1 = root.children.attached[1];
    const b0c0 = b0.children.attached[0];

    wb.selectMultiple([b0.id, b0c0.id, b1.id]);
    wb.toggleBoundaryOnSelected();
    wb.toggleSummaryOnSelected();

    const updatedRoot = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic;
    expect(updatedRoot.boundaries?.length).toBe(1);
    expect(updatedRoot.boundaries?.[0].range).toEqual([0, 1]);
    expect(updatedRoot.summaries?.length).toBe(1);
    expect(updatedRoot.summaries?.[0].range).toEqual([0, 1]);
  });

  it('selects all visible topics while skipping folded subtrees and batch-folds/unfolds branches', () => {
    const wb = useWorkbookStore.getState();
    const sheet = getActiveSheetFromWorkbook(wb.workbook);
    const root = sheet.rootTopic;
    const b0 = root.children.attached[0];
    const b1 = root.children.attached[1];
    const hiddenChild = b0.children.attached[0];

    // Ensure b0 is unfolded first, then batch-fold b0 and b1
    wb.setFoldOnTopics([root.id, b0.id, b1.id], true);
    let curRoot = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic;
    expect(curRoot.folded).toBeFalsy();
    expect(curRoot.children.attached[0].folded).toBe(true);
    expect(curRoot.children.attached[1].folded).toBe(true);

    // Select all visible topics: folded children must not be included
    const visibleIds = useWorkbookStore.getState().selectAllTopics();
    expect(visibleIds).toContain(root.id);
    expect(visibleIds).toContain(b0.id);
    expect(visibleIds).not.toContain(hiddenChild.id);

    // Unfold b0 and verify hiddenChild becomes selectable
    useWorkbookStore.getState().setFoldOnTopics([b0.id], false);
    const expandedIds = useWorkbookStore.getState().selectAllTopics();
    expect(expandedIds).toContain(hiddenChild.id);
  });

  it('resolves canvas pointer intents accurately across left, middle, and right mouse button configurations', () => {
    const base = {
      button: 0,
      isOnNode: false,
      shiftKey: false,
      metaKey: false,
      ctrlKey: false,
      leftDragMode: 'marquee' as const,
      middleDragMode: 'pan' as const,
      rightClickMode: 'menu' as const
    };

    // Left button defaults to marquee on empty canvas, ignored on nodes
    expect(resolveCanvasPointerIntent(base)).toEqual({ kind: 'marquee', additive: false });
    expect(resolveCanvasPointerIntent({ ...base, shiftKey: true })).toEqual({
      kind: 'marquee',
      additive: true
    });
    expect(resolveCanvasPointerIntent({ ...base, isOnNode: true })).toEqual({ kind: 'ignore' });

    // Left pan & pan-longpress modes
    expect(resolveCanvasPointerIntent({ ...base, leftDragMode: 'pan' })).toEqual({ kind: 'pan' });
    expect(resolveCanvasPointerIntent({ ...base, leftDragMode: 'pan', shiftKey: true })).toEqual({
      kind: 'marquee',
      additive: false
    });
    expect(resolveCanvasPointerIntent({ ...base, leftDragMode: 'pan-longpress' })).toEqual({
      kind: 'pan-longpress',
      additive: false
    });
    expect(
      resolveCanvasPointerIntent({ ...base, leftDragMode: 'pan-longpress', metaKey: true })
    ).toEqual({
      kind: 'pan-longpress',
      additive: true
    });

    // Middle button works everywhere (even over nodes) across pan / marquee / none
    expect(resolveCanvasPointerIntent({ ...base, button: 1, isOnNode: true })).toEqual({
      kind: 'pan'
    });
    expect(
      resolveCanvasPointerIntent({
        ...base,
        button: 1,
        isOnNode: true,
        middleDragMode: 'marquee',
        ctrlKey: true
      })
    ).toEqual({
      kind: 'marquee',
      additive: true
    });
    expect(
      resolveCanvasPointerIntent({ ...base, button: 1, middleDragMode: 'none' })
    ).toEqual({ kind: 'ignore' });

    // Right button: pan-or-menu intercepts mousedown everywhere; menu/native leave it to contextmenu
    expect(resolveCanvasPointerIntent({ ...base, button: 2, rightClickMode: 'menu' })).toEqual({
      kind: 'ignore'
    });
    expect(resolveCanvasPointerIntent({ ...base, button: 2, rightClickMode: 'native' })).toEqual({
      kind: 'ignore'
    });
    expect(
      resolveCanvasPointerIntent({
        ...base,
        button: 2,
        isOnNode: true,
        rightClickMode: 'pan-or-menu'
      })
    ).toEqual({ kind: 'right-pan-or-menu' });
  });

  it('defaults wheelMode to zoom, leftDrag to marquee, middleDrag to pan, rightClick to menu, persists toggles, and resets cleanly', () => {
    const ui = useUIStore.getState();
    expect(ui.wheelMode).toBe('zoom');
    expect(ui.canvasLeftDragMode).toBe('marquee');
    expect(ui.canvasMiddleDragMode).toBe('pan');
    expect(ui.canvasRightClickMode).toBe('menu');

    ui.setWheelMode('scroll');
    ui.setCanvasLeftDragMode('pan-longpress');
    ui.setCanvasMiddleDragMode('marquee');
    ui.setCanvasRightClickMode('pan-or-menu');
    expect(useUIStore.getState().wheelMode).toBe('scroll');
    expect(useUIStore.getState().canvasLeftDragMode).toBe('pan-longpress');
    expect(useUIStore.getState().canvasMiddleDragMode).toBe('marquee');
    expect(useUIStore.getState().canvasRightClickMode).toBe('pan-or-menu');

    ui.setCanvasLeftDragMode('pan');
    ui.setCanvasMiddleDragMode('none');
    ui.setCanvasRightClickMode('native');
    expect(useUIStore.getState().canvasLeftDragMode).toBe('pan');
    expect(useUIStore.getState().canvasMiddleDragMode).toBe('none');
    expect(useUIStore.getState().canvasRightClickMode).toBe('native');

    ui.resetPreferences();
    expect(useUIStore.getState().wheelMode).toBe('zoom');
    expect(useUIStore.getState().canvasLeftDragMode).toBe('marquee');
    expect(useUIStore.getState().canvasMiddleDragMode).toBe('pan');
    expect(useUIStore.getState().canvasRightClickMode).toBe('menu');

    const targets: Array<NonNullable<ReturnType<typeof useUIStore.getState>['contextMenu']>> = [
      { kind: 'topic', x: 100, y: 120, topicId: 't1' },
      { kind: 'multi-topic', x: 140, y: 160, topicIds: ['t1', 't2'], primaryTopicId: 't1' },
      { kind: 'canvas', x: 200, y: 220, worldX: 50, worldY: -40 },
      { kind: 'boundary', x: 240, y: 260, parentId: 'root', id: 'bnd-1' },
      { kind: 'summary', x: 280, y: 300, parentId: 'root', id: 'sum-1' },
      { kind: 'relationship', x: 320, y: 340, id: 'rel-1' }
    ];

    for (const target of targets) {
      useUIStore.getState().setContextMenu(target);
      expect(useUIStore.getState().contextMenu).toEqual(target);
    }

    // Adding non-UI helper usage check for createTopic to keep imports exercised
    const extra = createTopic('extra');
    expect(extra.title).toBe('extra');
  });
});
