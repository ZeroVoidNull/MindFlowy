import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findMatchingTabId,
  getAdjacentDocumentTabId,
  isReusableBlankTab,
  reorderDocumentTabs,
  resolveNextActiveTabIdAfterClose,
  type DocumentTabMeta
} from '../src/core/model/documentTabs';
import { createEmptyWorkbook } from '../src/core/model/factory';
import {
  computeLayoutInsets,
  computeTopChromeOffset,
  DOCUMENT_TAB_BAR_HEIGHT
} from '../src/core/ui/panelLayout';
import {
  formatShortcutLabel,
  parseShortcutTokens
} from '../src/hooks/useKeyboardShortcuts';
import { getPlatformAdapter } from '../src/platform';
import { useUIStore } from '../src/store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../src/store/useWorkbookStore';

function resetTabsToEmpty(): void {
  let guard = 0;
  while (useWorkbookStore.getState().tabs.length > 0 && guard < 20) {
    const id = useWorkbookStore.getState().tabs[0].tabId;
    useWorkbookStore.getState().closeDocumentTab(id);
    guard += 1;
  }
  useUIStore.getState().setViewport({ panX: 0, panY: 0, scale: 1 });
  useUIStore.getState().setDrillRootTopicId(null);
}

describe('1. Pure TS document tab model (src/core/model/documentTabs.ts)', () => {
  const sampleTabs: DocumentTabMeta[] = [
    {
      tabId: 'tab-1',
      docTitle: 'Roadmap',
      filePath: '/workspace/roadmap.mm',
      dirty: false,
      docOrigin: { scope: 'local' },
      lastSavedAt: null
    },
    {
      tabId: 'tab-2',
      docTitle: 'Roadmap Cloud',
      filePath: '/workspace/roadmap.mm',
      dirty: true,
      docOrigin: { scope: 'remote', serverId: 'srv-1', spaceId: null },
      lastSavedAt: null
    },
    {
      tabId: 'tab-3',
      docTitle: 'Team Plan',
      filePath: 'team/roadmap.mm',
      dirty: false,
      docOrigin: { scope: 'remote', serverId: 'srv-1', spaceId: 'space-a' },
      lastSavedAt: null
    },
    {
      tabId: 'tab-4',
      docTitle: 'Untitled',
      filePath: undefined,
      dirty: false,
      docOrigin: { scope: 'local' },
      lastSavedAt: null
    }
  ];

  it('deduplicates tabs by filePath + scope + spaceId (and normalizes slashes)', () => {
    expect(
      findMatchingTabId(sampleTabs, { filePath: '/workspace/roadmap.mm', scope: 'local' })
    ).toBe('tab-1');
    expect(
      findMatchingTabId(sampleTabs, { filePath: '\\workspace\\roadmap.mm', scope: 'local' })
    ).toBe('tab-1');
    expect(
      findMatchingTabId(sampleTabs, {
        filePath: '/workspace/roadmap.mm',
        scope: 'remote',
        spaceId: null
      })
    ).toBe('tab-2');
    expect(
      findMatchingTabId(sampleTabs, {
        filePath: 'team/roadmap.mm',
        scope: 'remote',
        spaceId: 'space-a'
      })
    ).toBe('tab-3');
    // Different spaceId should NOT match
    expect(
      findMatchingTabId(sampleTabs, {
        filePath: 'team/roadmap.mm',
        scope: 'remote',
        spaceId: 'space-b'
      })
    ).toBeNull();
    // Untitled (empty filePath) never matches
    expect(findMatchingTabId(sampleTabs, { filePath: '', scope: 'local' })).toBeNull();
    expect(findMatchingTabId(sampleTabs, { filePath: undefined, scope: 'local' })).toBeNull();
  });

  it('reorders tabs purely without mutating input array and handles edge bounds', () => {
    const ids = ['a', 'b', 'c', 'd'];
    expect(reorderDocumentTabs(ids, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(reorderDocumentTabs(ids, 3, 1)).toEqual(['a', 'd', 'b', 'c']);
    expect(ids).toEqual(['a', 'b', 'c', 'd']);
    // Out-of-bounds or equal index returns unchanged copy
    expect(reorderDocumentTabs(ids, 1, 1)).toEqual(ids);
    expect(reorderDocumentTabs(ids, -1, 2)).toEqual(ids);
    expect(reorderDocumentTabs(ids, 0, 99)).toEqual(ids);
  });

  it('resolves next active tab after close cleanly for active, inactive, rightmost, and final tabs', () => {
    const list = [{ tabId: 'a' }, { tabId: 'b' }, { tabId: 'c' }];
    // Closing inactive keeps active
    expect(resolveNextActiveTabIdAfterClose(list, 'c', 'a')).toBe('a');
    // Closing active middle slides right neighbor into place
    expect(resolveNextActiveTabIdAfterClose(list, 'b', 'b')).toBe('c');
    // Closing active rightmost falls back to left neighbor
    expect(resolveNextActiveTabIdAfterClose(list, 'c', 'c')).toBe('b');
    // Closing active first selects new first
    expect(resolveNextActiveTabIdAfterClose(list, 'a', 'a')).toBe('b');
    // Closing the only remaining tab returns null
    expect(resolveNextActiveTabIdAfterClose([{ tabId: 'only' }], 'only', 'only')).toBeNull();
  });

  it('cycles adjacent tabs wrapping around and detects reusable blank tabs', () => {
    const list = [{ tabId: 'a' }, { tabId: 'b' }, { tabId: 'c' }];
    expect(getAdjacentDocumentTabId(list, 'a', -1)).toBe('c');
    expect(getAdjacentDocumentTabId(list, 'c', 1)).toBe('a');
    expect(getAdjacentDocumentTabId(list, 'b', 1)).toBe('c');
    expect(getAdjacentDocumentTabId([{ tabId: 'only' }], 'only', 1)).toBeNull();

    expect(isReusableBlankTab({ dirty: false, filePath: undefined }, false, false)).toBe(true);
    expect(isReusableBlankTab({ dirty: true, filePath: undefined }, false, false)).toBe(false);
    expect(isReusableBlankTab({ dirty: false, filePath: '/a.mm' }, false, false)).toBe(false);
    expect(isReusableBlankTab({ dirty: false, filePath: undefined }, true, false)).toBe(false);
  });
});

describe('2. Multi-document tabs store integration', () => {
  beforeEach(() => {
    resetTabsToEmpty();
  });

  afterEach(() => {
    resetTabsToEmpty();
    // Restore single clean document so subsequent test suites start from expected default
    useWorkbookStore.getState().loadWorkbook(createEmptyWorkbook('Central Topic'), 'Untitled');
  });

  it('reuses a single unmodified blank untitled tab, then deduplicates and opens distinct tabs', () => {
    const store = useWorkbookStore.getState();
    // Start with one unmodified blank untitled tab
    const blankId = store.openTabFromWorkbook(createEmptyWorkbook('Blank'), 'Untitled');
    expect(useWorkbookStore.getState().tabs).toHaveLength(1);
    expect(useWorkbookStore.getState().activeTabId).toBe(blankId);

    // Opening a real file reuses the unmodified blank tab
    const wbA = createEmptyWorkbook('Doc A');
    wbA.filePath = '/ws/doc-a.mm';
    const tabA = useWorkbookStore.getState().openTabFromWorkbook(wbA, 'Doc A', { scope: 'local' });
    expect(tabA).toBe(blankId);
    expect(useWorkbookStore.getState().tabs).toHaveLength(1);
    expect(useWorkbookStore.getState().docTitle).toBe('Doc A');

    // Opening a second distinct file opens a new tab
    const wbB = createEmptyWorkbook('Doc B');
    wbB.filePath = '/ws/doc-b.mm';
    const tabB = useWorkbookStore.getState().openTabFromWorkbook(wbB, 'Doc B', { scope: 'local' });
    expect(tabB).not.toBe(tabA);
    expect(useWorkbookStore.getState().tabs).toHaveLength(2);
    expect(useWorkbookStore.getState().activeTabId).toBe(tabB);

    // Opening Doc A again deduplicates and activates tabA instead of creating a 3rd tab
    const wbADup = createEmptyWorkbook('Doc A Reloaded');
    wbADup.filePath = '/ws/doc-a.mm';
    const dedupId = useWorkbookStore
      .getState()
      .openTabFromWorkbook(wbADup, 'Doc A', { scope: 'local' });
    expect(dedupId).toBe(tabA);
    expect(useWorkbookStore.getState().tabs).toHaveLength(2);
    expect(useWorkbookStore.getState().activeTabId).toBe(tabA);

    // Same filePath under a different remote spaceId opens as a separate tab
    const wbARemote = createEmptyWorkbook('Doc A Remote');
    wbARemote.filePath = '/ws/doc-a.mm';
    const tabARemote = useWorkbookStore.getState().openTabFromWorkbook(wbARemote, 'Doc A', {
      scope: 'remote',
      spaceId: 'team-1'
    });
    expect(tabARemote).not.toBe(tabA);
    expect(useWorkbookStore.getState().tabs).toHaveLength(3);
  });

  it('isolates undo/redo history stacks across tabs and cleans up on tab close', () => {
    const wb1 = createEmptyWorkbook('Alpha Root');
    wb1.filePath = '/ws/alpha.mm';
    const wb2 = createEmptyWorkbook('Beta Root');
    wb2.filePath = '/ws/beta.mm';

    const tab1 = useWorkbookStore.getState().openTabFromWorkbook(wb1, 'Alpha', { scope: 'local' });
    const root1 = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.id;
    const child1 = useWorkbookStore.getState().addChildTopic(root1, false);
    expect(child1).toBeTruthy();
    expect(useWorkbookStore.getState().canUndo).toBe(true);
    expect(useWorkbookStore.getState().dirty).toBe(true);

    // Open Tab 2 — fresh empty undo/redo stack
    const tab2 = useWorkbookStore.getState().openTabFromWorkbook(wb2, 'Beta', { scope: 'local' });
    expect(useWorkbookStore.getState().canUndo).toBe(false);
    expect(useWorkbookStore.getState().canRedo).toBe(false);
    expect(useWorkbookStore.getState().dirty).toBe(false);

    // Make 2 edits in Tab 2, undo 1 -> both canUndo and canRedo are true
    const root2 = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.id;
    useWorkbookStore.getState().addChildTopic(root2, false);
    useWorkbookStore.getState().addChildTopic(root2, false);
    useWorkbookStore.getState().undo();
    expect(useWorkbookStore.getState().canUndo).toBe(true);
    expect(useWorkbookStore.getState().canRedo).toBe(true);
    const betaChildCountAfterUndo = getActiveSheetFromWorkbook(
      useWorkbookStore.getState().workbook
    ).rootTopic.children.attached.length;

    // Switch back to Tab 1 — Tab 1 still has its own undo stack (canUndo=true, canRedo=false)
    expect(useWorkbookStore.getState().switchDocumentTab(tab1)).toBe(true);
    expect(useWorkbookStore.getState().docTitle).toBe('Alpha');
    expect(useWorkbookStore.getState().canUndo).toBe(true);
    expect(useWorkbookStore.getState().canRedo).toBe(false);

    // Undo in Tab 1 does not affect Tab 2
    useWorkbookStore.getState().undo();
    expect(useWorkbookStore.getState().canUndo).toBe(false);
    expect(useWorkbookStore.getState().canRedo).toBe(true);

    // Switch back to Tab 2 — Tab 2's undo/redo state and content are completely intact
    expect(useWorkbookStore.getState().switchDocumentTab(tab2)).toBe(true);
    expect(useWorkbookStore.getState().canUndo).toBe(true);
    expect(useWorkbookStore.getState().canRedo).toBe(true);
    expect(
      getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.children.attached
        .length
    ).toBe(betaChildCountAfterUndo);

    // Redo in Tab 2 works independently
    useWorkbookStore.getState().redo();
    expect(
      getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.children.attached
        .length
    ).toBe(betaChildCountAfterUndo + 1);
  });

  it('supports cross-tab clipboard copy/paste without leaking undo history across tabs', () => {
    const wbSrc = createEmptyWorkbook('Source Map');
    wbSrc.filePath = '/ws/source.mm';
    const wbDst = createEmptyWorkbook('Target Map');
    wbDst.filePath = '/ws/target.mm';

    const srcTab = useWorkbookStore.getState().openTabFromWorkbook(wbSrc, 'Source');
    const srcRoot = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic;
    const srcChildId = useWorkbookStore.getState().addChildTopic(srcRoot.id, false)!;
    useWorkbookStore.getState().updateTopicTitle(srcChildId, 'Reusable Branch');
    useWorkbookStore.getState().selectTopic(srcChildId);
    useWorkbookStore.getState().copySelected();

    const dstTab = useWorkbookStore.getState().openTabFromWorkbook(wbDst, 'Target');
    const dstRoot = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic;
    const beforeCount = dstRoot.children.attached.length;
    useWorkbookStore.getState().selectTopic(dstRoot.id);
    useWorkbookStore.getState().pasteToSelected();

    const afterDstRoot = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic;
    expect(afterDstRoot.children.attached.length).toBe(beforeCount + 1);
    const pasted = afterDstRoot.children.attached[afterDstRoot.children.attached.length - 1];
    expect(pasted.title).toBe('Reusable Branch');
    expect(pasted.id).not.toBe(srcChildId);

    // Undo in Target removes pasted node without affecting Source
    useWorkbookStore.getState().undo();
    expect(
      getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.children.attached
        .length
    ).toBe(beforeCount);

    useWorkbookStore.getState().switchDocumentTab(srcTab);
    expect(
      getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.children.attached.some(
        (c) => c.title === 'Reusable Branch'
      )
    ).toBe(true);
    expect(dstTab).not.toBe(srcTab);
  });

  it('preserves viewport and drillRootTopicId per tab across switches', () => {
    const wb1 = createEmptyWorkbook('Map 1');
    wb1.filePath = '/ws/map1.mm';
    const wb2 = createEmptyWorkbook('Map 2');
    wb2.filePath = '/ws/map2.mm';

    const tab1 = useWorkbookStore.getState().openTabFromWorkbook(wb1, 'Map 1');
    const map1BranchId = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic
      .children.attached[0].id;
    useUIStore.getState().setViewport({ panX: 140, panY: -80, scale: 1.45 });
    useUIStore.getState().setDrillRootTopicId(map1BranchId);

    const tab2 = useWorkbookStore.getState().openTabFromWorkbook(wb2, 'Map 2');
    // Newly opened tab resets viewport & drill root
    expect(useUIStore.getState().viewport).toEqual({ panX: 0, panY: 0, scale: 1 });
    expect(useUIStore.getState().drillRootTopicId).toBeNull();
    useUIStore.getState().setViewport({ panX: -220, panY: 95, scale: 0.75 });

    // Switching back to tab1 restores tab1's viewport & drillRootTopicId
    useWorkbookStore.getState().switchDocumentTab(tab1);
    expect(useUIStore.getState().viewport).toEqual({ panX: 140, panY: -80, scale: 1.45 });
    expect(useUIStore.getState().drillRootTopicId).toBe(map1BranchId);
    expect(useWorkbookStore.getState().activeTabViewportPreserved).toBe(true);

    // Switching back to tab2 restores tab2's viewport & null drillRootTopicId
    useWorkbookStore.getState().switchDocumentTab(tab2);
    expect(useUIStore.getState().viewport).toEqual({ panX: -220, panY: 95, scale: 0.75 });
    expect(useUIStore.getState().drillRootTopicId).toBeNull();
  });

  it('supports tab reordering, close-other, close-right, hasAnyDirtyTabs, and closing final tab to empty state', () => {
    const mk = (name: string) => {
      const wb = createEmptyWorkbook(name);
      wb.filePath = `/ws/${name}.mm`;
      return wb;
    };

    const t1 = useWorkbookStore.getState().openTabFromWorkbook(mk('one'), 'One');
    const t2 = useWorkbookStore.getState().openTabFromWorkbook(mk('two'), 'Two');
    const t3 = useWorkbookStore.getState().openTabFromWorkbook(mk('three'), 'Three');
    const t4 = useWorkbookStore.getState().openTabFromWorkbook(mk('four'), 'Four');

    expect(useWorkbookStore.getState().tabs.map((t) => t.tabId)).toEqual([t1, t2, t3, t4]);
    expect(useWorkbookStore.getState().hasAnyDirtyTabs()).toBe(false);

    // Make t2 dirty, then switch to clean t4 -> hasAnyDirtyTabs must still be true!
    useWorkbookStore.getState().switchDocumentTab(t2);
    const root2 = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.id;
    useWorkbookStore.getState().addChildTopic(root2, false);
    expect(useWorkbookStore.getState().dirty).toBe(true);
    useWorkbookStore.getState().switchDocumentTab(t4);
    expect(useWorkbookStore.getState().dirty).toBe(false);
    expect(useWorkbookStore.getState().hasAnyDirtyTabs()).toBe(true);
    expect(useWorkbookStore.getState().getDirtyTabs().map((t) => t.tabId)).toEqual([t2]);

    // Reorder t4 (index 3) to index 1 -> [t1, t4, t2, t3]
    expect(useWorkbookStore.getState().reorderDocumentTab(3, 1)).toBe(true);
    expect(useWorkbookStore.getState().tabs.map((t) => t.tabId)).toEqual([t1, t4, t2, t3]);
    expect(useWorkbookStore.getState().reorderDocumentTab(1, 1)).toBe(false);

    // Close right of t4 -> removes t2 and t3, leaving [t1, t4] and clearing dirty status
    useWorkbookStore.getState().closeRightDocumentTabs(t4);
    expect(useWorkbookStore.getState().tabs.map((t) => t.tabId)).toEqual([t1, t4]);
    expect(useWorkbookStore.getState().hasAnyDirtyTabs()).toBe(false);

    // Open another tab t5, then closeOtherDocumentTabs(t1) -> only t1 remains and becomes active
    const t5 = useWorkbookStore.getState().openTabFromWorkbook(mk('five'), 'Five');
    expect(useWorkbookStore.getState().tabs.map((t) => t.tabId)).toEqual([t1, t4, t5]);
    useWorkbookStore.getState().closeOtherDocumentTabs(t1);
    expect(useWorkbookStore.getState().tabs.map((t) => t.tabId)).toEqual([t1]);
    expect(useWorkbookStore.getState().activeTabId).toBe(t1);
    expect(useWorkbookStore.getState().docTitle).toBe('One');

    // Close the final tab via closeCurrentDocument -> transitions to EmptyDocumentState
    useWorkbookStore.getState().closeCurrentDocument();
    const emptyState = useWorkbookStore.getState();
    expect(emptyState.hasOpenDocument).toBe(false);
    expect(emptyState.tabs).toEqual([]);
    expect(emptyState.activeTabId).toBeNull();
    expect(emptyState.hasAnyDirtyTabs()).toBe(false);
    expect(emptyState.dirty).toBe(false);
    expect(emptyState.canUndo).toBe(false);
    expect(emptyState.canRedo).toBe(false);
  });

  it('does not clobber active dirty Tab B when Tab A saveWorkbook finishes in flight', async () => {
    const adapter = getPlatformAdapter();
    let resolveSave!: (val: { savedName: string; filePath?: string } | null) => void;
    const saveSpy = vi.spyOn(adapter, 'saveFile').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        })
    );

    try {
      const wbA = createEmptyWorkbook('Tab A Root');
      wbA.filePath = '/ws/tab-a.mm';
      const wbB = createEmptyWorkbook('Tab B Root');
      wbB.filePath = '/ws/tab-b.mm';

      const tabA = useWorkbookStore.getState().openTabFromWorkbook(wbA, 'Tab A');
      const rootA = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.id;
      useWorkbookStore.getState().addChildTopic(rootA, false);
      expect(useWorkbookStore.getState().dirty).toBe(true);

      const tabB = useWorkbookStore.getState().openTabFromWorkbook(wbB, 'Tab B');
      const rootB = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.id;
      const bChildId = useWorkbookStore.getState().addChildTopic(rootB, false)!;
      useWorkbookStore.getState().updateTopicTitle(bChildId, 'Unsaved Tab B Edit');
      expect(useWorkbookStore.getState().dirty).toBe(true);

      // Switch to Tab A and kick off async save
      useWorkbookStore.getState().switchDocumentTab(tabA);
      const savePromise = useWorkbookStore.getState().saveWorkbook(false, { silent: true });

      // While Tab A's save is still in flight, switch to dirty Tab B
      useWorkbookStore.getState().switchDocumentTab(tabB);
      expect(useWorkbookStore.getState().activeTabId).toBe(tabB);
      expect(useWorkbookStore.getState().docTitle).toBe('Tab B');

      // Complete Tab A's save
      resolveSave({ savedName: 'tab-a-saved.mm', filePath: '/ws/tab-a-saved.mm' });
      const ok = await savePromise;
      expect(ok).toBe(true);

      // Active Tab B must remain completely intact & dirty
      const afterState = useWorkbookStore.getState();
      expect(afterState.activeTabId).toBe(tabB);
      expect(afterState.docTitle).toBe('Tab B');
      expect(afterState.dirty).toBe(true);
      expect(afterState.workbook.filePath).toBe('/ws/tab-b.mm');
      expect(
        getActiveSheetFromWorkbook(afterState.workbook).rootTopic.children.attached.some(
          (c) => c.title === 'Unsaved Tab B Edit'
        )
      ).toBe(true);

      // Background Tab A metadata & snapshot must be cleanly updated to saved state
      const metaA = afterState.tabs.find((tab) => tab.tabId === tabA);
      expect(metaA?.dirty).toBe(false);
      expect(metaA?.docTitle).toBe('tab-a-saved');
      expect(metaA?.filePath).toBe('/ws/tab-a-saved.mm');

      useWorkbookStore.getState().switchDocumentTab(tabA);
      expect(useWorkbookStore.getState().dirty).toBe(false);
      expect(useWorkbookStore.getState().docTitle).toBe('tab-a-saved');
      expect(useWorkbookStore.getState().workbook.filePath).toBe('/ws/tab-a-saved.mm');
    } finally {
      saveSpy.mockRestore();
    }
  });

  it('preserves same-tab edits made while saveWorkbook is in flight and ignores closed-tab saves', async () => {
    const adapter = getPlatformAdapter();
    let resolveSave!: (val: { savedName: string; filePath?: string } | null) => void;
    const saveSpy = vi.spyOn(adapter, 'saveFile').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        })
    );

    try {
      // Case 1: Edit Tab A while its own save is in flight
      const wbA = createEmptyWorkbook('Alpha');
      wbA.filePath = '/ws/alpha.mm';
      const tabA = useWorkbookStore.getState().openTabFromWorkbook(wbA, 'Alpha');
      const rootA = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.id;
      useWorkbookStore.getState().addChildTopic(rootA, false);

      const saveA = useWorkbookStore.getState().saveWorkbook(false, { silent: true });
      const inFlightChild = useWorkbookStore.getState().addChildTopic(rootA, false)!;
      useWorkbookStore.getState().updateTopicTitle(inFlightChild, 'In-Flight Edit');

      resolveSave({ savedName: 'alpha.mm', filePath: '/ws/alpha.mm' });
      expect(await saveA).toBe(true);

      expect(useWorkbookStore.getState().dirty).toBe(true);
      expect(
        getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.children.attached.some(
          (c) => c.title === 'In-Flight Edit'
        )
      ).toBe(true);

      // Case 2: Close Tab A while a save is in flight -> Tab B stays untouched
      const wbB = createEmptyWorkbook('Beta');
      wbB.filePath = '/ws/beta.mm';
      const tabB = useWorkbookStore.getState().openTabFromWorkbook(wbB, 'Beta');
      useWorkbookStore.getState().switchDocumentTab(tabA);

      const saveClosingA = useWorkbookStore.getState().saveWorkbook(false, { silent: true });
      useWorkbookStore.getState().closeDocumentTab(tabA);
      expect(useWorkbookStore.getState().activeTabId).toBe(tabB);

      resolveSave({ savedName: 'alpha.mm', filePath: '/ws/alpha.mm' });
      expect(await saveClosingA).toBe(true);

      expect(useWorkbookStore.getState().activeTabId).toBe(tabB);
      expect(useWorkbookStore.getState().docTitle).toBe('Beta');
      expect(useWorkbookStore.getState().tabs.map((t) => t.tabId)).toEqual([tabB]);
    } finally {
      saveSpy.mockRestore();
    }
  });
});

describe('3. Layout top offset & tab shortcut formatting', () => {
  it('shifts layout safeTop and fitTopDeduction cleanly when DocumentTabBar is visible', () => {
    expect(computeTopChromeOffset(false)).toBe(0);
    expect(computeTopChromeOffset(true)).toBe(DOCUMENT_TAB_BAR_HEIGHT);
    expect(computeTopChromeOffset(true, true)).toBe(0); // hidden in Zen mode

    const base = {
      workspaceSidebarOpen: false,
      workspaceSidebarWidth: 288,
      inspectorOpen: false,
      inspectorWidth: 312,
      aiPanelOpen: false,
      aiPanelWidth: 376
    };
    const withoutBar = computeLayoutInsets({ ...base, documentTabBarVisible: false }, 1440);
    const withBar = computeLayoutInsets({ ...base, documentTabBarVisible: true }, 1440);
    expect(withBar.topOffset).toBe(DOCUMENT_TAB_BAR_HEIGHT);
    expect(withBar.safeTop - withoutBar.safeTop).toBe(DOCUMENT_TAB_BAR_HEIGHT);
    expect(withBar.fitTopDeduction - withoutBar.fitTopDeduction).toBe(DOCUMENT_TAB_BAR_HEIGHT);
  });

  it('formats and tokenizes Mod+Shift+[ / Mod+Shift+] across macOS, Windows, and Linux', () => {
    const spec = 'Mod+Shift+[ / Mod+Shift+]';
    expect(formatShortcutLabel(spec, 'darwin')).toBe('⌘⇧[ / ⌘⇧]');
    expect(formatShortcutLabel(spec, 'win32')).toBe('Ctrl+Shift+[ / Ctrl+Shift+]');
    expect(formatShortcutLabel(spec, 'linux')).toBe('Ctrl+Shift+[ / Ctrl+Shift+]');

    for (const os of ['darwin', 'win32', 'linux'] as const) {
      const tokens = parseShortcutTokens(spec, os);
      expect(tokens.filter((tok) => tok.kind === 'key').length).toBe(6);
    }
  });
});
