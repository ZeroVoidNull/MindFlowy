import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeFloatingAlignment,
  type FloatingAlignItem
} from '../src/core/layout/floatingAlign';
import { createEmptyWorkbook, createTopic } from '../src/core/model/factory';
import { findTopicWithParent } from '../src/core/model/treeUtils';
import {
  formatShortcutLabel,
  matchesShortcutKey,
  parseShortcutTokens
} from '../src/hooks/useKeyboardShortcuts';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../src/store/useWorkbookStore';
import { InvalidPathError, listWorkspaceEntries, renameMindmapEntry } from '../server/storage';

function createDeepWorkbook() {
  const wb = createEmptyWorkbook('Root');
  const root = wb.sheets[0].rootTopic;

  const b1 = createTopic('L1-A');
  const b1c1 = createTopic('L2-A1');
  const b1c1g1 = createTopic('L3-A1a');
  const b1c1g1d1 = createTopic('L4-A1a1');
  const b1c1g1d1e1 = createTopic('L5-A1a1i');
  b1c1g1d1.children.attached.push(b1c1g1d1e1);
  b1c1g1.children.attached.push(b1c1g1d1);
  b1c1.children.attached.push(b1c1g1);

  const b1c2Leaf = createTopic('L2-A2-Leaf');
  b1.children.attached.push(b1c1, b1c2Leaf);

  const b2Leaf = createTopic('L1-B-Leaf');

  root.children.attached = [b1, b2Leaf];

  return {
    wb,
    ids: {
      root: root.id,
      b1: b1.id,
      b2Leaf: b2Leaf.id,
      b1c1: b1c1.id,
      b1c2Leaf: b1c2Leaf.id,
      b1c1g1: b1c1g1.id,
      b1c1g1d1: b1c1g1d1.id,
      b1c1g1d1e1: b1c1g1d1e1.id
    }
  };
}

describe('1. Fold to depth (1–5) & shortcuts', () => {
  it('folds nodes at target depth with children, expands shallower nodes, leaves leaf nodes unfolded, and undoes in one step', () => {
    const { wb, ids } = createDeepWorkbook();
    useWorkbookStore.getState().loadWorkbook(wb, 'Deep Fold Test');

    const getTopic = (id: string) =>
      findTopicWithParent(getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic, id)!
        .topic;

    // Fold to level 1: depth 0 stays expanded, depth 1 with children folds, depth 1 leaf stays unfolded
    useWorkbookStore.getState().foldToLevel(1);
    expect(getTopic(ids.root).folded).toBeFalsy();
    expect(getTopic(ids.b1).folded).toBe(true);
    expect(getTopic(ids.b2Leaf).folded).toBeFalsy();
    expect(getTopic(ids.b1c1).folded).toBeFalsy();

    // Fold to level 2: expands depth 1 (b1), folds depth 2 with children (b1c1), leaves depth 2 leaf unfolded
    useWorkbookStore.getState().foldToLevel(2);
    expect(getTopic(ids.b1).folded).toBe(false);
    expect(getTopic(ids.b1c1).folded).toBe(true);
    expect(getTopic(ids.b1c2Leaf).folded).toBeFalsy();

    // Fold to level 3: expands depth 1 & 2, folds depth 3 (b1c1g1)
    useWorkbookStore.getState().foldToLevel(3);
    expect(getTopic(ids.b1).folded).toBe(false);
    expect(getTopic(ids.b1c1).folded).toBe(false);
    expect(getTopic(ids.b1c1g1).folded).toBe(true);

    // Single undo restores previous state (level 2)
    useWorkbookStore.getState().undo();
    expect(getTopic(ids.b1).folded).toBe(false);
    expect(getTopic(ids.b1c1).folded).toBe(true);
    expect(getTopic(ids.b1c1g1).folded).toBeFalsy();

    // Second undo restores level 1
    useWorkbookStore.getState().undo();
    expect(getTopic(ids.b1).folded).toBe(true);
    expect(getTopic(ids.b1c1).folded).toBeFalsy();

    // Third undo restores initial completely unfolded tree
    useWorkbookStore.getState().undo();
    expect(getTopic(ids.b1).folded).toBeFalsy();
    expect(useWorkbookStore.getState().canUndo).toBe(false);
  });

  it('clamps values below 1 or non-finite inputs to level 1 without folding root', () => {
    const { wb, ids } = createDeepWorkbook();
    useWorkbookStore.getState().loadWorkbook(wb, 'Clamp Fold Test');

    useWorkbookStore.getState().foldToLevel(0);
    let sheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    expect(sheet.rootTopic.folded).toBeFalsy();
    expect(findTopicWithParent(sheet.rootTopic, ids.b1)!.topic.folded).toBe(true);

    useWorkbookStore.getState().undo();
    useWorkbookStore.getState().foldToLevel(Number.NaN);
    sheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    expect(sheet.rootTopic.folded).toBeFalsy();
    expect(findTopicWithParent(sheet.rootTopic, ids.b1)!.topic.folded).toBe(true);
  });

  it('matches macOS Option+Digit e.code fallback and tokenizes Mod+Alt+1–5 across platforms', () => {
    expect(matchesShortcutKey({ key: '¡', code: 'Digit1' }, '1', 'Digit1')).toBe(true);
    expect(matchesShortcutKey({ key: '™', code: 'Digit2' }, '2', 'Digit2')).toBe(true);
    expect(matchesShortcutKey({ key: '∞', code: 'Digit5' }, '5', 'Digit5')).toBe(true);
    expect(matchesShortcutKey({ key: '1', code: 'Digit1' }, '2', 'Digit2')).toBe(false);

    expect(formatShortcutLabel('Mod+Alt+1–5', 'darwin')).toBe('⌘⌥1–5');
    expect(formatShortcutLabel('Mod+Alt+1–5', 'win32')).toBe('Ctrl+Alt+1–5');

    expect(parseShortcutTokens('Mod+Alt+1–5', 'darwin')).toEqual([
      { kind: 'key', label: '⌘' },
      { kind: 'key', label: '⌥' },
      { kind: 'key', label: '1–5' }
    ]);
    expect(parseShortcutTokens('Mod+Alt+1–5', 'win32')).toEqual([
      { kind: 'key', label: 'Ctrl' },
      { kind: 'key', label: 'Alt' },
      { kind: 'key', label: '1–5' }
    ]);
  });
});

describe('2. Multi-select batch task editing (setTopicsTask)', () => {
  beforeEach(() => {
    const wb = createEmptyWorkbook('Task Root');
    useWorkbookStore.getState().loadWorkbook(wb, 'Batch Task Test');
  });

  it('applies task patches across multiple topics in a single undoable mutation and clears with null', () => {
    const sheet0 = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    const ids = sheet0.rootTopic.children.attached.map((c) => c.id);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    const batchIds = [ids[0], ids[1]];

    // Batch enable / set fields (with duplicate ID safely ignored)
    useWorkbookStore.getState().setTopicsTask([...batchIds, ids[0]], {
      status: 'in-progress',
      priority: 1,
      assignee: 'Alice',
      startDate: '2026-05-01',
      dueDate: '2026-05-10',
      effortHours: 6.5
    });

    let sheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    for (const id of batchIds) {
      const task = findTopicWithParent(sheet.rootTopic, id)!.topic.task;
      expect(task).toEqual({
        status: 'in-progress',
        progress: 50,
        priority: 1,
        assignee: 'Alice',
        startDate: '2026-05-01',
        dueDate: '2026-05-10',
        effortHours: 6.5
      });
    }

    // Batch update progress to 100 auto-normalizes status to done while preserving other fields
    useWorkbookStore.getState().setTopicsTask(batchIds, { progress: 100 });
    sheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    for (const id of batchIds) {
      const task = findTopicWithParent(sheet.rootTopic, id)!.topic.task;
      expect(task?.progress).toBe(100);
      expect(task?.status).toBe('done');
      expect(task?.assignee).toBe('Alice');
      expect(task?.priority).toBe(1);
    }

    // Batch clear priority by setting undefined
    useWorkbookStore.getState().setTopicsTask(batchIds, { priority: undefined });
    sheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    for (const id of batchIds) {
      const task = findTopicWithParent(sheet.rootTopic, id)!.topic.task;
      expect(task?.priority).toBeUndefined();
      expect('priority' in (task || {})).toBe(false);
    }

    // Batch clear all tasks with null in single undoable step
    useWorkbookStore.getState().setTopicsTask(batchIds, null);
    sheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    for (const id of batchIds) {
      expect(findTopicWithParent(sheet.rootTopic, id)!.topic.task).toBeUndefined();
    }

    // Undo restores all topics' tasks at once
    useWorkbookStore.getState().undo();
    sheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    for (const id of batchIds) {
      expect(findTopicWithParent(sheet.rootTopic, id)!.topic.task?.status).toBe('done');
    }
  });

  it('is a no-op when topicIds is empty or patch leaves tasks unchanged', () => {
    useWorkbookStore.getState().setTopicsTask([], { status: 'done' });
    expect(useWorkbookStore.getState().canUndo).toBe(false);

    const sheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    const id = sheet.rootTopic.children.attached[0].id;
    useWorkbookStore.getState().setTopicsTask([id], { status: 'done' });
    expect(useWorkbookStore.getState().canUndo).toBe(true);

    // Repeating the exact same patch should not add another undo entry
    useWorkbookStore.getState().setTopicsTask([id], { status: 'done' });
    useWorkbookStore.getState().undo();
    expect(useWorkbookStore.getState().canUndo).toBe(false);
  });
});

describe('3. Floating topic alignment & distribution geometry', () => {
  const items: FloatingAlignItem[] = [
    // left=50, right=150 (w=100), top=80, bottom=120 (h=40)
    { id: 'a', x: 100, y: 100, width: 100, height: 40 },
    // left=180, right=260 (w=80), top=190, bottom=250 (h=60)
    { id: 'b', x: 220, y: 220, width: 80, height: 60 },
    // left=390, right=510 (w=120), top=340, bottom=380 (h=40)
    { id: 'c', x: 450, y: 360, width: 120, height: 40 }
  ];

  it('aligns left edges (mode = left)', () => {
    const res = computeFloatingAlignment(items, 'left');
    // minLeft = 50
    expect(res.a).toEqual({ x: 100, y: 100 }); // 50 + 50
    expect(res.b).toEqual({ x: 90, y: 220 }); // 50 + 40
    expect(res.c).toEqual({ x: 110, y: 360 }); // 50 + 60
  });

  it('aligns horizontal centers (mode = center-x)', () => {
    const res = computeFloatingAlignment(items, 'center-x');
    // minLeft=50, maxRight=510 -> midX=280
    expect(res.a).toEqual({ x: 280, y: 100 });
    expect(res.b).toEqual({ x: 280, y: 220 });
    expect(res.c).toEqual({ x: 280, y: 360 });
  });

  it('aligns right edges (mode = right)', () => {
    const res = computeFloatingAlignment(items, 'right');
    // maxRight = 510
    expect(res.a).toEqual({ x: 460, y: 100 }); // 510 - 50
    expect(res.b).toEqual({ x: 470, y: 220 }); // 510 - 40
    expect(res.c).toEqual({ x: 450, y: 360 }); // 510 - 60
  });

  it('aligns top edges (mode = top)', () => {
    const res = computeFloatingAlignment(items, 'top');
    // minTop = 80
    expect(res.a).toEqual({ x: 100, y: 100 }); // 80 + 20
    expect(res.b).toEqual({ x: 220, y: 110 }); // 80 + 30
    expect(res.c).toEqual({ x: 450, y: 100 }); // 80 + 20
  });

  it('aligns vertical centers (mode = center-y)', () => {
    const res = computeFloatingAlignment(items, 'center-y');
    // minTop=80, maxBottom=380 -> midY=230
    expect(res.a).toEqual({ x: 100, y: 230 });
    expect(res.b).toEqual({ x: 220, y: 230 });
    expect(res.c).toEqual({ x: 450, y: 230 });
  });

  it('aligns bottom edges (mode = bottom)', () => {
    const res = computeFloatingAlignment(items, 'bottom');
    // maxBottom = 380
    expect(res.a).toEqual({ x: 100, y: 360 }); // 380 - 20
    expect(res.b).toEqual({ x: 220, y: 350 }); // 380 - 30
    expect(res.c).toEqual({ x: 450, y: 360 }); // 380 - 20
  });

  it('distributes horizontally with equal edge-to-edge gaps (mode = distribute-h)', () => {
    const res = computeFloatingAlignment(items, 'distribute-h');
    // firstLeft=50, lastRight=510 -> span=460; totalWidths=100+80+120=300; gap=160/2=80
    // a: anchored at x=100 (right=150)
    // b: left=150+80=230 -> x=230+40=270 (right=310)
    // c: left=310+80=390 -> anchored at x=450
    expect(res.a).toEqual({ x: 100, y: 100 });
    expect(res.b).toEqual({ x: 270, y: 220 });
    expect(res.c).toEqual({ x: 450, y: 360 });

    const gapAB = (res.b.x - 40) - (res.a.x + 50);
    const gapBC = (res.c.x - 60) - (res.b.x + 40);
    expect(gapAB).toBe(gapBC);
  });

  it('distributes vertically with equal edge-to-edge gaps (mode = distribute-v)', () => {
    const res = computeFloatingAlignment(items, 'distribute-v');
    // firstTop=80, lastBottom=380 -> span=300; totalHeights=40+60+40=140; gap=160/2=80
    // a: anchored at y=100 (bottom=120)
    // b: top=120+80=200 -> y=200+30=230 (bottom=260)
    // c: top=260+80=340 -> anchored at y=360
    expect(res.a).toEqual({ x: 100, y: 100 });
    expect(res.b).toEqual({ x: 220, y: 230 });
    expect(res.c).toEqual({ x: 450, y: 360 });

    const gapAB = (res.b.y - 30) - (res.a.y + 20);
    const gapBC = (res.c.y - 20) - (res.b.y + 30);
    expect(gapAB).toBe(gapBC);
  });

  it('handles fewer than required items gracefully without throwing', () => {
    expect(computeFloatingAlignment([], 'left')).toEqual({});
    expect(computeFloatingAlignment([items[0]], 'right')).toEqual({
      a: { x: 100, y: 100 }
    });
    expect(computeFloatingAlignment([items[0], items[2]], 'distribute-h')).toEqual({
      a: { x: 100, y: 100 },
      c: { x: 450, y: 360 }
    });
  });

  it('alignFloatingTopics updates detached topics in store as a single undoable mutation', () => {
    const wb = createEmptyWorkbook('Align Root');
    useWorkbookStore.getState().loadWorkbook(wb, 'Align Store Test');

    const f1 = useWorkbookStore.getState().addFloatingTopic({ x: 100, y: 120 }, false);
    const f2 = useWorkbookStore.getState().addFloatingTopic({ x: 340, y: 260 }, false);
    const f3 = useWorkbookStore.getState().addFloatingTopic({ x: 220, y: 400 }, false);
    const attachedId = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook)
      .rootTopic.children.attached[0].id;

    // Pass mixed attached + detached IDs; only detached topics are aligned
    const alignedCount = useWorkbookStore.getState().alignFloatingTopics(
      [attachedId, f1, f2, f3],
      'center-x'
    );
    expect(alignedCount).toBe(3);

    const after = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    const detached = after.rootTopic.children.detached || [];
    const xs = detached.map((d) => d.position?.x);
    expect(xs[0]).toBe(xs[1]);
    expect(xs[1]).toBe(xs[2]);

    // Single undo restores all 3 floating positions
    useWorkbookStore.getState().undo();
    const restored = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook)
      .rootTopic.children.detached || [];
    expect(restored.find((d) => d.id === f1)?.position).toEqual({ x: 100, y: 120 });
    expect(restored.find((d) => d.id === f2)?.position).toEqual({ x: 340, y: 260 });
    expect(restored.find((d) => d.id === f3)?.position).toEqual({ x: 220, y: 400 });
  });
});

describe('4. Sheet tab reordering (reorderSheet) & workspace cross-folder move', () => {
  beforeEach(() => {
    const wb = createEmptyWorkbook('Sheet Root');
    useWorkbookStore.getState().loadWorkbook(wb, 'Sheet Reorder Test');
  });

  it('rejects invalid indices and single-sheet workbooks without polluting undo history', () => {
    expect(useWorkbookStore.getState().reorderSheet(0, 0)).toBe(false);
    expect(useWorkbookStore.getState().reorderSheet(0, 1)).toBe(false);
    expect(useWorkbookStore.getState().canUndo).toBe(false);

    useWorkbookStore.getState().addSheet();
    useWorkbookStore.getState().addSheet();
    const beforeIds = useWorkbookStore.getState().workbook.sheets.map((s) => s.id);
    expect(beforeIds.length).toBe(3);

    expect(useWorkbookStore.getState().reorderSheet(-1, 1)).toBe(false);
    expect(useWorkbookStore.getState().reorderSheet(0, 3)).toBe(false);
    expect(useWorkbookStore.getState().reorderSheet(1, 1)).toBe(false);
    expect(useWorkbookStore.getState().reorderSheet(0.5, 2)).toBe(false);
    expect(useWorkbookStore.getState().workbook.sheets.map((s) => s.id)).toEqual(beforeIds);
  });

  it('reorders sheets forward and backward while preserving activeSheetId and supporting undo/redo', () => {
    useWorkbookStore.getState().addSheet();
    useWorkbookStore.getState().addSheet();
    const [s0, s1, s2] = useWorkbookStore.getState().workbook.sheets.map((s) => s.id);
    useWorkbookStore.getState().switchSheet(s1);

    // Move first sheet to end (0 -> 2): [s1, s2, s0]
    expect(useWorkbookStore.getState().reorderSheet(0, 2)).toBe(true);
    expect(useWorkbookStore.getState().workbook.sheets.map((s) => s.id)).toEqual([s1, s2, s0]);
    expect(useWorkbookStore.getState().workbook.activeSheetId).toBe(s1);

    // Move last sheet to front (2 -> 0): [s0, s1, s2]
    expect(useWorkbookStore.getState().reorderSheet(2, 0)).toBe(true);
    expect(useWorkbookStore.getState().workbook.sheets.map((s) => s.id)).toEqual([s0, s1, s2]);

    // Undo restores [s1, s2, s0]
    useWorkbookStore.getState().undo();
    expect(useWorkbookStore.getState().workbook.sheets.map((s) => s.id)).toEqual([s1, s2, s0]);

    // Redo reapplies [s0, s1, s2]
    useWorkbookStore.getState().redo();
    expect(useWorkbookStore.getState().workbook.sheets.map((s) => s.id)).toEqual([s0, s1, s2]);
  });

  it('supports moving workspace files into folders and back to root via renameMindmapEntry while blocking overwrites, traversal, and self/descendant moves', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'mf-dnd-move-'));
    try {
      const mindmapsDir = path.join(tmpDir, 'mindmaps');
      await mkdir(path.join(mindmapsDir, 'FolderA', 'SubB'), { recursive: true });
      await writeFile(path.join(mindmapsDir, 'note.mm'), '<map version="1.0.1"><node TEXT="N"/></map>');
      await writeFile(
        path.join(mindmapsDir, 'FolderA', 'existing.mm'),
        '<map version="1.0.1"><node TEXT="Existing"/></map>'
      );

      // Move root file into FolderA
      const movedIn = await renameMindmapEntry(tmpDir, 'note.mm', 'FolderA/note.mm');
      expect(movedIn.newPath).toBe('FolderA/note.mm');

      // Reject overwriting an existing target file
      await expect(
        renameMindmapEntry(tmpDir, 'FolderA/note.mm', 'FolderA/existing.mm')
      ).rejects.toBeInstanceOf(InvalidPathError);

      // Reject ../ path traversal outside workspace root
      await expect(
        renameMindmapEntry(tmpDir, 'FolderA/note.mm', '../escape.mm')
      ).rejects.toBeInstanceOf(InvalidPathError);

      // Move file back to workspace root via leading slash
      const movedToRoot = await renameMindmapEntry(tmpDir, 'FolderA/note.mm', '/note.mm');
      expect(movedToRoot.newPath).toBe('note.mm');

      // Reject moving FolderA into its own descendant FolderA/SubB/FolderA
      await expect(
        renameMindmapEntry(tmpDir, 'FolderA', 'FolderA/SubB/FolderA')
      ).rejects.toBeInstanceOf(InvalidPathError);

      const entries = await listWorkspaceEntries(tmpDir);
      expect(entries.some((e) => e.relPath === 'note.mm')).toBe(true);
      expect(entries.some((e) => e.relPath === 'FolderA/existing.mm')).toBe(true);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
