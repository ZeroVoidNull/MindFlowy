import { describe, expect, it } from 'vitest';
import { exportToFreeMindMM, importFromFreeMindMM } from '../src/core/io/freemindIO';
import { exportToXMind } from '../src/core/io/xmindExporter';
import { importFromXMind } from '../src/core/io/xmindImporter';
import { computeSheetLayout } from '../src/core/layout/engine';
import {
  clampNodeMaxWidth,
  DEFAULT_NODE_MAX_WIDTH,
  MAX_NODE_MAX_WIDTH,
  MIN_NODE_MAX_WIDTH
} from '../src/core/layout/measure';
import { resolveDensityFactors, scaleGap } from '../src/core/layout/structures/types';
import { createDefaultSheet, createEmptyWorkbook, createTopic } from '../src/core/model/factory';
import type { StructureType } from '../src/core/model/types';
import { useWorkbookStore } from '../src/store/useWorkbookStore';

const ALL_STRUCTURES: StructureType[] = [
  'mind-map',
  'logic-right',
  'logic-left',
  'org-down',
  'org-up',
  'tree-right',
  'fishbone-left',
  'fishbone-right',
  'timeline-horizontal',
  'timeline-vertical',
  'brace-right',
  'tree-table',
  'quadrant',
  'matrix'
];

describe('Node custom maxWidth and sheet layoutDensity', () => {
  it('clamps node maxWidth values safely to [120, 640] with 220 default', () => {
    expect(clampNodeMaxWidth(undefined)).toBe(DEFAULT_NODE_MAX_WIDTH);
    expect(clampNodeMaxWidth(Number.NaN)).toBe(DEFAULT_NODE_MAX_WIDTH);
    expect(clampNodeMaxWidth(40)).toBe(MIN_NODE_MAX_WIDTH);
    expect(clampNodeMaxWidth(9999)).toBe(MAX_NODE_MAX_WIDTH);
    expect(clampNodeMaxWidth(360.4)).toBe(360);
  });

  it('reflows wrapped text lines and node width according to TopicStyle.maxWidth', () => {
    const longTitle =
      'MindFlowy supports per-node custom wrap width so long descriptions can stay crisp and legible';
    const sheet = createDefaultSheet('Width Test', 'logic-right');
    sheet.rootTopic.children.attached = [
      createTopic(longTitle, { id: 'narrow', style: { maxWidth: 130 } }),
      createTopic(longTitle, { id: 'default' }),
      createTopic(longTitle, { id: 'wide', style: { maxWidth: 540 } })
    ];

    const layout = computeSheetLayout(sheet);
    const narrow = layout.nodeMap['narrow'];
    const normal = layout.nodeMap['default'];
    const wide = layout.nodeMap['wide'];

    expect(narrow.width).toBeLessThan(normal.width);
    expect(normal.width).toBeLessThan(wide.width);
    expect(narrow.lines.length).toBeGreaterThan(normal.lines.length);
    expect(normal.lines.length).toBeGreaterThan(wide.lines.length);
  });

  it('scales spacing monotonically (compact < normal < relaxed) across all 14 structures without regressing normal default', () => {
    expect(resolveDensityFactors(undefined)).toEqual({ hScale: 1, vScale: 1 });
    expect(scaleGap(62, 1)).toBe(62);
    expect(scaleGap(62, resolveDensityFactors('compact').hScale)).toBeLessThan(62);
    expect(scaleGap(62, resolveDensityFactors('relaxed').hScale)).toBeGreaterThan(62);

    for (const structure of ALL_STRUCTURES) {
      const baseSheet = createDefaultSheet(`Density ${structure}`, structure);
      baseSheet.rootTopic.children.attached = [
        createTopic('Branch A', {
          children: { attached: [createTopic('A1'), createTopic('A2')] }
        }),
        createTopic('Branch B', {
          children: { attached: [createTopic('B1'), createTopic('B2')] }
        }),
        createTopic('Branch C', {
          children: { attached: [createTopic('C1'), createTopic('C2')] }
        }),
        createTopic('Branch D', {
          children: { attached: [createTopic('D1'), createTopic('D2')] }
        })
      ];

      const undefLayout = computeSheetLayout(baseSheet);
      const normalLayout = computeSheetLayout({ ...baseSheet, layoutDensity: 'normal' });
      const compactLayout = computeSheetLayout({ ...baseSheet, layoutDensity: 'compact' });
      const relaxedLayout = computeSheetLayout({ ...baseSheet, layoutDensity: 'relaxed' });

      // Normal must match default (undefined) pixel-for-pixel
      expect(normalLayout.bounds, `normal === undefined for ${structure}`).toEqual(
        undefLayout.bounds
      );

      const spanOf = (b: typeof undefLayout.bounds) =>
        (b.maxX - b.minX) + (b.maxY - b.minY);
      expect(spanOf(compactLayout.bounds), `compact < normal for ${structure}`).toBeLessThan(
        spanOf(normalLayout.bounds)
      );
      expect(spanOf(relaxedLayout.bounds), `relaxed > normal for ${structure}`).toBeGreaterThan(
        spanOf(normalLayout.bounds)
      );
    }
  });

  it('round-trips layoutDensity and topic maxWidth through both .mm and .xmind formats', async () => {
    const wb = createEmptyWorkbook('Persistence Root');
    const sheet = wb.sheets[0];
    sheet.layoutDensity = 'relaxed';
    sheet.rootTopic.children.attached[0].style = { maxWidth: 420 };
    const targetId = sheet.rootTopic.children.attached[0].id;

    // .mm lossless round-trip
    const mmXml = exportToFreeMindMM(wb, { includeHook: true });
    const fromMm = importFromFreeMindMM(mmXml);
    expect(fromMm.sheets[0].layoutDensity).toBe('relaxed');
    expect(fromMm.sheets[0].rootTopic.children.attached[0].style?.maxWidth).toBe(420);

    // .xmind round-trip
    const xmindBytes = await exportToXMind(wb);
    const fromXmind = await importFromXMind(xmindBytes, 'roundtrip.xmind');
    expect(fromXmind.sheets[0].layoutDensity).toBe('relaxed');
    const importedNode = fromXmind.sheets[0].rootTopic.children.attached.find(
      (n) => n.id === targetId
    );
    expect(importedNode?.style?.maxWidth).toBe(420);
  });

  it('supports store updates, reset, and undo/redo for layoutDensity and maxWidth', () => {
    const wb = createEmptyWorkbook('Store Test');
    const childId = wb.sheets[0].rootTopic.children.attached[0].id;
    useWorkbookStore.getState().loadWorkbook(wb, 'Store Test');

    useWorkbookStore.getState().setSheetConfig({ layoutDensity: 'compact' });
    expect(useWorkbookStore.getState().workbook.sheets[0].layoutDensity).toBe('compact');

    useWorkbookStore.getState().setTopicStyle([childId], { maxWidth: 380 });
    expect(
      useWorkbookStore.getState().workbook.sheets[0].rootTopic.children.attached[0].style?.maxWidth
    ).toBe(380);

    // Reset maxWidth clears property cleanly
    useWorkbookStore.getState().setTopicStyle([childId], { maxWidth: undefined });
    expect(
      useWorkbookStore.getState().workbook.sheets[0].rootTopic.children.attached[0].style?.maxWidth
    ).toBeUndefined();

    // Undo restores 380
    useWorkbookStore.getState().undo();
    expect(
      useWorkbookStore.getState().workbook.sheets[0].rootTopic.children.attached[0].style?.maxWidth
    ).toBe(380);
  });
});
