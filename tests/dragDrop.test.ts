import { describe, expect, it } from 'vitest';
import { resolveDragTarget } from '../src/core/layout/dragDropResolver';
import { computeSheetLayout } from '../src/core/layout/engine';
import { createTopic } from '../src/core/model/factory';
import { findTopicWithParent, moveTopic } from '../src/core/model/treeUtils';
import type { Sheet, Workbook } from '../src/core/model/types';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../src/store/useWorkbookStore';

function makeTestSheet(structure: Sheet['rootTopic']['structure'] = 'mind-map'): Sheet {
  const leafA1 = createTopic('子项 A1', { id: 'a1' });
  const leafA2 = createTopic('子项 A2', { id: 'a2' });
  const branchA = createTopic('分支 A', {
    id: 'branch-a',
    side: 'right',
    children: { attached: [leafA1, leafA2] }
  });
  const branchB = createTopic('分支 B', {
    id: 'branch-b',
    side: 'right'
  });
  const branchC = createTopic('分支 C', {
    id: 'branch-c',
    side: 'left'
  });
  const floating = createTopic('自由节点 F', {
    id: 'float-f',
    position: { x: -320, y: 240 }
  });

  return {
    id: 's1',
    title: '拖拽测试画布',
    themeId: 'sky-minimal',
    relationships: [],
    rootTopic: createTopic('中心主题', {
      id: 'root',
      structure,
      children: {
        attached: [branchA, branchB, branchC],
        detached: [floating]
      }
    })
  };
}

describe('Drag-and-Drop Subset Resolution & Reparenting', () => {
  it('merges into target node body for both branch and leaf nodes', () => {
    const sheet = makeTestSheet('mind-map');
    const layout = computeSheetLayout(sheet);
    const branchNode = layout.nodeMap['branch-a'];
    const leafNode = layout.nodeMap['branch-b'];

    const resOnBranch = resolveDragTarget(
      { x: branchNode.x, y: branchNode.y },
      'branch-c',
      false,
      sheet.rootTopic,
      layout
    );
    expect(resOnBranch.mode).toBe('inside');
    expect(resOnBranch.targetId).toBe('branch-a');
    expect(resOnBranch.preview.kind).toBe('inside');

    const resOnLeaf = resolveDragTarget(
      { x: leafNode.x, y: leafNode.y },
      'branch-c',
      false,
      sheet.rootTopic,
      layout
    );
    expect(resOnLeaf.mode).toBe('inside');
    expect(resOnLeaf.targetId).toBe('branch-b');
  });

  it('resolves child-side extension zone beside leaf nodes (right, left, org-down)', () => {
    // Mind-map: right-side leaf B extends rightward, left-side leaf C extends leftward
    const mmSheet = makeTestSheet('mind-map');
    const mmLayout = computeSheetLayout(mmSheet);
    const rightLeaf = mmLayout.nodeMap['branch-b'];
    const leftLeaf = mmLayout.nodeMap['branch-c'];

    const extRight = resolveDragTarget(
      { x: rightLeaf.x + rightLeaf.width / 2 + 48, y: rightLeaf.y },
      'a2',
      false,
      mmSheet.rootTopic,
      mmLayout
    );
    expect(extRight.mode).toBe('inside');
    expect(extRight.targetId).toBe('branch-b');

    const extLeft = resolveDragTarget(
      { x: leftLeaf.x - leftLeaf.width / 2 - 48, y: leftLeaf.y },
      'a2',
      false,
      mmSheet.rootTopic,
      mmLayout
    );
    expect(extLeft.mode).toBe('inside');
    expect(extLeft.targetId).toBe('branch-c');

    // Org-down: leaf extends downward
    const orgSheet = makeTestSheet('org-down');
    const orgLayout = computeSheetLayout(orgSheet);
    const orgLeaf = orgLayout.nodeMap['branch-b'];

    const extDown = resolveDragTarget(
      { x: orgLeaf.x, y: orgLeaf.y + orgLeaf.height / 2 + 42 },
      'branch-c',
      false,
      orgSheet.rootTopic,
      orgLayout
    );
    expect(extDown.mode).toBe('inside');
    expect(extDown.targetId).toBe('branch-b');
  });

  it('distinguishes sibling before/after strips and vertical gap between siblings', () => {
    const sheet = makeTestSheet('mind-map');
    const layout = computeSheetLayout(sheet);
    const a1 = layout.nodeMap['a1'];
    const a2 = layout.nodeMap['a2'];

    // Top edge strip -> before
    const topEdge = resolveDragTarget(
      { x: a1.x, y: a1.y - a1.height / 2 + 2 },
      'branch-b',
      false,
      sheet.rootTopic,
      layout
    );
    expect(topEdge.mode).toBe('before');
    expect(topEdge.targetId).toBe('a1');
    expect(topEdge.preview.kind).toBe('sibling');

    // Bottom edge strip -> after
    const bottomEdge = resolveDragTarget(
      { x: a2.x, y: a2.y + a2.height / 2 - 2 },
      'branch-b',
      false,
      sheet.rootTopic,
      layout
    );
    expect(bottomEdge.mode).toBe('after');
    expect(bottomEdge.targetId).toBe('a2');

    // Vertical gap midpoint between a1 and a2 -> snaps to sibling reorder
    const midY = (a1.y + a2.y) / 2;
    const gapRes = resolveDragTarget(
      { x: a1.x, y: midY },
      'branch-b',
      false,
      sheet.rootTopic,
      layout
    );
    expect(['before', 'after']).toContain(gapRes.mode);
    expect(['a1', 'a2']).toContain(gapRes.targetId);
  });

  it('snaps into existing child-subtree cluster envelope', () => {
    const sheet = makeTestSheet('mind-map');
    const layout = computeSheetLayout(sheet);
    const a2 = layout.nodeMap['a2'];

    // Slightly below the last child in branch-a's child column (inside cluster envelope)
    const clusterBelow = resolveDragTarget(
      { x: a2.x, y: a2.y + a2.height / 2 + 16 },
      'branch-c',
      false,
      sheet.rootTopic,
      layout
    );
    expect(clusterBelow.mode).toBe('after');
    expect(clusterBelow.targetId).toBe('a2');
  });

  it('sets left/right preferredSide on mind-map root drops and persists side in moveTopic', () => {
    const sheet = makeTestSheet('mind-map');
    const layout = computeSheetLayout(sheet);
    const rootNode = layout.nodeMap['root'];

    const dropLeftOfRoot = resolveDragTarget(
      { x: rootNode.x - rootNode.width / 2 - 42, y: rootNode.y },
      'a1',
      false,
      sheet.rootTopic,
      layout
    );
    expect(dropLeftOfRoot.mode).toBe('inside');
    expect(dropLeftOfRoot.targetId).toBe('root');
    expect(dropLeftOfRoot.preferredSide).toBe('left');

    const dropRightOfRoot = resolveDragTarget(
      { x: rootNode.x + rootNode.width / 2 + 42, y: rootNode.y },
      'a1',
      false,
      sheet.rootTopic,
      layout
    );
    expect(dropRightOfRoot.mode).toBe('inside');
    expect(dropRightOfRoot.targetId).toBe('root');
    expect(dropRightOfRoot.preferredSide).toBe('right');

    // Execute moveTopic with preferredSide and verify persistence
    const moved = moveTopic(sheet.rootTopic, 'a1', 'root', 'inside', 'left');
    expect(moved).toBe(true);
    const a1Topic = findTopicWithParent(sheet.rootTopic, 'a1')?.topic;
    expect(a1Topic?.side).toBe('left');
    expect(sheet.rootTopic.children.attached.some((c) => c.id === 'a1')).toBe(true);
  });

  it('prevents cyclic drops onto own descendants', () => {
    const sheet = makeTestSheet('mind-map');
    const layout = computeSheetLayout(sheet);
    const a1Node = layout.nodeMap['a1'];

    const cyclicAttempt = resolveDragTarget(
      { x: a1Node.x, y: a1Node.y },
      'branch-a',
      false,
      sheet.rootTopic,
      layout
    );
    expect(cyclicAttempt.targetId).not.toBe('a1');
    expect(cyclicAttempt.targetId).not.toBe('a2');
    expect(cyclicAttempt.targetId).not.toBe('branch-a');
  });

  it('handles far-from-tree detach toggle vs cancel cleanly', () => {
    const sheet = makeTestSheet('mind-map');
    const layout = computeSheetLayout(sheet);

    const farDetach = resolveDragTarget(
      { x: 900, y: 900 },
      'a1',
      false,
      sheet.rootTopic,
      layout,
      { dragDetachEnabled: true }
    );
    expect(farDetach.mode).toBe('detach');
    expect(farDetach.targetId).toBeNull();

    const farCancel = resolveDragTarget(
      { x: 900, y: 900 },
      'a1',
      false,
      sheet.rootTopic,
      layout,
      { dragDetachEnabled: false }
    );
    expect(farCancel.mode).toBe('cancel');
    expect(farCancel.targetId).toBeNull();
  });

  it('merges attached or detached nodes inside a detached floating topic without sibling reorder', () => {
    const sheet = makeTestSheet('mind-map');
    const layout = computeSheetLayout(sheet);
    const floatNode = layout.nodeMap['float-f'];

    // Even near top edge of floating topic, mode must be 'inside' (floating has no attached siblings)
    const onFloatTop = resolveDragTarget(
      { x: floatNode.x, y: floatNode.y - floatNode.height / 2 + 1 },
      'a1',
      false,
      sheet.rootTopic,
      layout
    );
    expect(onFloatTop.mode).toBe('inside');
    expect(onFloatTop.targetId).toBe('float-f');

    const ok = moveTopic(sheet.rootTopic, 'a1', 'float-f', 'inside');
    expect(ok).toBe(true);
    const floatTopic = findTopicWithParent(sheet.rootTopic, 'float-f')?.topic;
    expect(floatTopic?.children.attached.some((c) => c.id === 'a1')).toBe(true);
  });

  it('blocks cyclic/self drops for any node or descendant when multi-dragging', () => {
    const sheet = makeTestSheet('mind-map');
    const layout = computeSheetLayout(sheet);
    const a1Node = layout.nodeMap['a1'];
    const branchB = layout.nodeMap['branch-b'];
    const branchC = layout.nodeMap['branch-c'];

    const onA1 = resolveDragTarget(
      { x: a1Node.x, y: a1Node.y },
      'branch-a',
      false,
      sheet.rootTopic,
      layout,
      { sourceIds: ['branch-a', 'branch-b'] }
    );
    expect(onA1.targetId).not.toBe('a1');
    expect(onA1.targetId).not.toBe('branch-a');
    expect(onA1.targetId).not.toBe('branch-b');

    const onB = resolveDragTarget(
      { x: branchB.x, y: branchB.y },
      'branch-a',
      false,
      sheet.rootTopic,
      layout,
      { sourceIds: ['branch-a', 'branch-b'] }
    );
    expect(onB.targetId).not.toBe('branch-b');

    const onC = resolveDragTarget(
      { x: branchC.x, y: branchC.y },
      'branch-a',
      false,
      sheet.rootTopic,
      layout,
      { sourceIds: ['branch-a', 'branch-b'] }
    );
    expect(onC.mode).toBe('inside');
    expect(onC.targetId).toBe('branch-c');
  });

  it('places inside merge preview slot without intruding into existing child or neighbor nodes', () => {
    for (const structure of ['mind-map', 'org-down'] as const) {
      const sheet = makeTestSheet(structure);
      const layout = computeSheetLayout(sheet);
      const branchA = layout.nodeMap['branch-a'];

      const res = resolveDragTarget(
        { x: branchA.x, y: branchA.y },
        'branch-c',
        false,
        sheet.rootTopic,
        layout,
        { sourceIds: ['branch-c'] }
      );
      expect(res.mode).toBe('inside');
      expect(res.preview.kind).toBe('inside');
      if (res.preview.kind === 'inside') {
        const { slotCenter, slotWidth, slotHeight } = res.preview;
        for (const n of layout.nodes) {
          const overlapX = Math.abs(slotCenter.x - n.x) < (slotWidth + n.width) / 2;
          const overlapY = Math.abs(slotCenter.y - n.y) < (slotHeight + n.height) / 2;
          expect(overlapX && overlapY).toBe(false);
        }
      }
    }
  });

  it('moves and detaches multiple selected topics atomically in a single undoable mutation', () => {
    const sheet = makeTestSheet('mind-map');
    const wb: Workbook = {
      id: 'wb-drag-multi',
      sourceFormat: 'mm',
      activeSheetId: sheet.id,
      sheets: [sheet],
      resources: {},
      embeddedCustomMarkers: []
    };
    const store = useWorkbookStore.getState();
    store.loadWorkbook(wb, 'Multi Drag Test');

    // Batch move inside branch-b
    const movedInside = store.moveNodes(['a1', 'a2'], 'branch-b', 'inside');
    expect(movedInside).toBe(true);
    let active = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    let branchB = findTopicWithParent(active.rootTopic, 'branch-b')?.topic;
    let branchA = findTopicWithParent(active.rootTopic, 'branch-a')?.topic;
    expect(branchB?.children.attached.map((c) => c.id)).toEqual(['a1', 'a2']);
    expect(branchA?.children.attached).toHaveLength(0);
    expect(useWorkbookStore.getState().selectedTopicIds).toEqual(['a1', 'a2']);

    // Batch move after branch-b preserving order [branch-b, a1, a2]
    const movedAfter = store.moveNodes(['a1', 'a2'], 'branch-b', 'after');
    expect(movedAfter).toBe(true);
    active = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    const rootIdsAfter = active.rootTopic.children.attached.map((c) => c.id);
    const bIdx = rootIdsAfter.indexOf('branch-b');
    expect(rootIdsAfter.slice(bIdx, bIdx + 3)).toEqual(['branch-b', 'a1', 'a2']);

    // Single undo restores both back into branch-b
    store.undo();
    active = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    branchB = findTopicWithParent(active.rootTopic, 'branch-b')?.topic;
    expect(branchB?.children.attached.map((c) => c.id)).toEqual(['a1', 'a2']);

    // Batch detach multiple attached nodes
    store.detachNodesToFloating([
      { id: 'a1', position: { x: 400, y: 300 } },
      { id: 'a2', position: { x: 400, y: 360 } }
    ]);
    active = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    expect(active.rootTopic.children.detached?.map((d) => d.id)).toEqual(['float-f', 'a1', 'a2']);

    // Single undo reattaches both
    store.undo();
    active = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    expect(active.rootTopic.children.detached?.map((d) => d.id)).toEqual(['float-f']);
  });
});
