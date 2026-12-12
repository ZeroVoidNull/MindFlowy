import { beforeEach, describe, expect, it } from 'vitest';
import { createDefaultSheet, createTopic, createWorkbookFromTemplate } from '../src/core/model/factory';
import {
  buildDrilledSheet,
  computeTopicTreeStats,
  findTopicPath,
  findTopicWithParent
} from '../src/core/model/treeUtils';
import { buildPitchSlides } from '../src/core/pitch/slideBuilder';
import { computeEffectiveSideWidths } from '../src/core/ui/panelLayout';
import { useUIStore } from '../src/store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../src/store/useWorkbookStore';

describe('Phase 1 commercial features', () => {
  beforeEach(() => {
    const wb = createWorkbookFromTemplate('product-roadmap');
    useWorkbookStore.getState().loadWorkbook(wb, 'Test Roadmap');
    const ui = useUIStore.getState();
    ui.setViewMode('mindmap');
    ui.setZenMode(false);
    ui.setDrillRootTopicId(null);
    ui.closePitchMode();
    ui.closeAllModals();
  });

  describe('Pitch Mode slide compiler (buildPitchSlides)', () => {
    it('compiles cover, overview, and DFS branch slides with focusTopicIds', () => {
      const sheet = createDefaultSheet('Q4 Plan');
      sheet.rootTopic.title = 'Q4 Strategic Plan';
      sheet.rootTopic.notes = { plain: 'Executive summary note' };
      const grandChild = createTopic('Sub-item A1a');
      const childA1 = createTopic('Item A1', { children: { attached: [grandChild] } });
      const branchA = createTopic('Branch A', { children: { attached: [childA1] } });
      const branchB = createTopic('Branch B', {
        folded: true,
        children: { attached: [createTopic('Hidden Folded Child')] }
      });
      sheet.rootTopic.children.attached = [branchA, branchB];

      const slides = buildPitchSlides(sheet);
      expect(slides[0].kind).toBe('cover');
      expect(slides[0].title).toBe('Q4 Strategic Plan');
      expect(slides[0].note).toBe('Executive summary note');

      expect(slides[1].kind).toBe('overview');
      expect(slides[1].items.map((i) => i.title)).toEqual(['Branch A', 'Branch B']);

      // Branch A -> Item A1 (has child -> own deep slide) -> Branch B (folded -> 0 visible items)
      const branchSlides = slides.filter((s) => s.kind === 'branch');
      expect(branchSlides.map((s) => s.title)).toEqual(['Branch A', 'Item A1', 'Branch B']);
      expect(branchSlides[0].focusTopicIds).toEqual([branchA.id, childA1.id, grandChild.id]);
      expect(branchSlides[2].items).toHaveLength(0);

      // With includeFolded = true, folded children appear
      const fullSlides = buildPitchSlides(sheet, { includeFolded: true });
      const branchBSlide = fullSlides.find((s) => s.topicId === branchB.id);
      expect(branchBSlide?.items.map((i) => i.title)).toEqual(['Hidden Folded Child']);
    });
  });

  describe('Branch Drill-Down & Tree Stats', () => {
    it('builds isolated drilled sheet with breadcrumb and filters cross-branch relationships', () => {
      const sheet = createDefaultSheet('Demo');
      const leaf1 = createTopic('Leaf 1');
      const leaf2 = createTopic('Leaf 2');
      const branchA = createTopic('Branch A', { children: { attached: [leaf1, leaf2] } });
      const branchB = createTopic('Branch B');
      sheet.rootTopic.children.attached = [branchA, branchB];
      sheet.relationships = [
        { id: 'rel-in', end1Id: leaf1.id, end2Id: leaf2.id, title: 'Internal' },
        { id: 'rel-out', end1Id: leaf1.id, end2Id: branchB.id, title: 'External' }
      ];

      const path = findTopicPath(sheet.rootTopic, leaf1.id);
      expect(path?.map((n) => n.id)).toEqual([sheet.rootTopic.id, branchA.id, leaf1.id]);

      const drilled = buildDrilledSheet(sheet, branchA.id);
      expect(drilled.isDrilled).toBe(true);
      expect(drilled.breadcrumb.map((t) => t.id)).toEqual([sheet.rootTopic.id, branchA.id]);
      expect(drilled.effectiveSheet.rootTopic.id).toBe(branchA.id);
      expect(drilled.effectiveSheet.relationships.map((r) => r.id)).toEqual(['rel-in']);

      // Invalid or root ID returns full sheet
      const notDrilled = buildDrilledSheet(sheet, 'nonexistent');
      expect(notDrilled.isDrilled).toBe(false);
      expect(notDrilled.effectiveSheet.rootTopic.id).toBe(sheet.rootTopic.id);
    });

    it('computes accurate topic count and non-whitespace character count', () => {
      const root = createTopic('Root Map', {
        notes: { plain: 'Note text' },
        children: {
          attached: [createTopic('Child 1'), createTopic('Child 2')]
        }
      });
      const stats = computeTopicTreeStats(root);
      expect(stats.topicCount).toBe(3);
      // 'RootMap' (7) + 'Notetext' (8) + 'Child1' (6) + 'Child2' (6) = 27
      expect(stats.charCount).toBe(27);
    });
  });

  describe('Format Painter & Batch Style Sync', () => {
    it('copies, pastes, and syncs topic styles across siblings and same-depth nodes with undo', () => {
      const wbStore = useWorkbookStore.getState();
      const sheet = getActiveSheetFromWorkbook(wbStore.workbook);
      const [b1, b2, b3] = sheet.rootTopic.children.attached;
      expect(b1 && b2 && b3).toBeTruthy();

      wbStore.setTopicStyle([b1.id], { fill: '#ff5500', textColor: '#ffffff', fontWeight: 'bold' });
      expect(useWorkbookStore.getState().copyTopicStyle(b1.id)).toBe(true);
      expect(useWorkbookStore.getState().copiedTopicStyle).toEqual({
        fill: '#ff5500',
        textColor: '#ffffff',
        fontWeight: 'bold'
      });

      expect(useWorkbookStore.getState().pasteTopicStyle([b2.id])).toBe(true);
      let updatedSheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
      expect(findTopicWithParent(updatedSheet.rootTopic, b2.id)?.topic.style?.fill).toBe('#ff5500');

      // Sync to all siblings of b1
      const syncedCount = useWorkbookStore.getState().applyStyleToSiblings(b1.id);
      expect(syncedCount).toBe(sheet.rootTopic.children.attached.length - 1);
      updatedSheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
      expect(findTopicWithParent(updatedSheet.rootTopic, b3.id)?.topic.style?.fill).toBe('#ff5500');

      // Sync depth-2 style across different branches
      const b1Child = updatedSheet.rootTopic.children.attached[0].children.attached[0];
      const b2Child = updatedSheet.rootTopic.children.attached[1].children.attached[0];
      useWorkbookStore.getState().setTopicStyle([b1Child.id], { shape: 'capsule', stroke: '#10b981' });
      const depthSynced = useWorkbookStore.getState().applyStyleToSameDepth(b1Child.id);
      expect(depthSynced).toBeGreaterThanOrEqual(2);
      updatedSheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
      expect(findTopicWithParent(updatedSheet.rootTopic, b2Child.id)?.topic.style?.shape).toBe('capsule');

      // Undo reverts depth sync cleanly
      useWorkbookStore.getState().undo();
      updatedSheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
      expect(findTopicWithParent(updatedSheet.rootTopic, b2Child.id)?.topic.style?.shape).toBeUndefined();
    });

    it('resets drillRootTopicId when switching sheets or loading a workbook', () => {
      const sheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
      const childId = sheet.rootTopic.children.attached[0].id;
      useUIStore.getState().setDrillRootTopicId(childId);
      expect(useUIStore.getState().drillRootTopicId).toBe(childId);

      useWorkbookStore.getState().addSheet();
      const sheets = useWorkbookStore.getState().workbook.sheets;
      useWorkbookStore.getState().switchSheet(sheets[0].id);
      expect(useUIStore.getState().drillRootTopicId).toBeNull();
    });
  });

  describe('Zen Mode, Split View & Command Palette state', () => {
    it('zeroes side panel offsets in Zen Mode and left offset in Split View', () => {
      const base = {
        workspaceSidebarOpen: true,
        workspaceSidebarWidth: 288,
        inspectorOpen: true,
        inspectorWidth: 312,
        aiPanelOpen: false,
        aiPanelWidth: 376
      };

      const zenWidths = computeEffectiveSideWidths({ ...base, zenMode: true }, 1440);
      expect(zenWidths.leftDockedWidth).toBe(0);
      expect(zenWidths.rightDockedWidth).toBe(0);

      const splitWidths = computeEffectiveSideWidths({ ...base, viewMode: 'split' }, 1440);
      expect(splitWidths.leftDockedWidth).toBe(0);
      expect(splitWidths.rightDockedWidth).toBeGreaterThan(0);
    });

    it('opens Command Palette in command mode and clamps split outline width', () => {
      const ui = useUIStore.getState();
      ui.openCommandPalette();
      expect(useUIStore.getState().activeModal).toBe('quickSwitcher');
      expect(useUIStore.getState().quickSwitcherInitialMode).toBe('commands');

      ui.openModal('quickSwitcher');
      expect(useUIStore.getState().quickSwitcherInitialMode).toBe('all');

      ui.setSplitOutlineWidth(100);
      expect(useUIStore.getState().splitOutlineWidth).toBe(240);
      ui.setSplitOutlineWidth(999);
      expect(useUIStore.getState().splitOutlineWidth).toBe(640);
    });
  });
});
