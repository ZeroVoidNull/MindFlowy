import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCALE_DICTIONARIES, type LocaleId, type TranslationKey } from '../src/core/i18n';
import { exportToFreeMindMM, importFromFreeMindMM } from '../src/core/io/freemindIO';
import { exportToXMind } from '../src/core/io/xmindExporter';
import { importFromXMind } from '../src/core/io/xmindImporter';
import { computeSheetLayout } from '../src/core/layout/engine';
import { createEmptyWorkbook } from '../src/core/model/factory';
import type { LineStyle, StructureType } from '../src/core/model/types';
import {
  formatShortcutLabel,
  parseShortcutTokens,
  type EffectiveOS
} from '../src/hooks/useKeyboardShortcuts';
import { useUIStore } from '../src/store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../src/store/useWorkbookStore';

const ROOT_DIR = path.resolve(__dirname, '..');

const ALL_LINE_STYLES: LineStyle[] = [
  'bezier',
  'curve-tapered',
  'arc',
  'rounded-elbow',
  'polyline',
  'chamfer',
  'straight',
  'dashed',
  'dotted'
];

const ALL_LOCALES: LocaleId[] = ['zh-CN', 'en', 'zh-TW', 'ja'];
const ALL_OS: EffectiveOS[] = ['darwin', 'win32', 'linux'];

describe('1. Global-default branch line style & single-node overrides', () => {
  beforeEach(() => {
    const wb = createEmptyWorkbook('Root Topic');
    useWorkbookStore.getState().loadWorkbook(wb, 'Line Style Regression');
  });

  it('applies every global sheet.lineStyle across mind-map, logic, and org structures', () => {
    const structures: StructureType[] = ['mind-map', 'logic-right', 'logic-left', 'org-down', 'org-up'];
    for (const structure of structures) {
      const wb = createEmptyWorkbook('Root');
      const sheet = wb.sheets[0];
      sheet.rootTopic.structure = structure;
      const firstChildId = sheet.rootTopic.children.attached[0].id;

      for (const ls of ALL_LINE_STYLES) {
        sheet.lineStyle = ls;
        const layout = computeSheetLayout(sheet);
        const edge = layout.edges.find((e) => e.toId === firstChildId);
        expect(edge, `${structure} / ${ls}`).toBeDefined();
        expect(edge!.path.startsWith('M ')).toBe(true);
        expect(edge!.isFilledTapered).toBe(ls === 'curve-tapered');
        if (ls === 'dashed') expect(edge!.strokeDasharray).toBe('6 4');
        if (ls === 'dotted') expect(edge!.strokeDasharray).toBe('1.5 4.5');
      }
    }
  });

  it('preserves unrelated topic styles when clearing single-node line overrides and supports undo/redo', () => {
    const store = useWorkbookStore.getState();
    const initialSheet = getActiveSheetFromWorkbook(store.workbook);
    const childA = initialSheet.rootTopic.children.attached[0].id;
    const childB = initialSheet.rootTopic.children.attached[1].id;

    // Add a nested grandchild under childA to ensure recursive clearing
    store.addChildTopic(childA, false);
    const grandChildId = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook)
      .rootTopic.children.attached[0].children.attached[0].id;

    store.setSheetConfig({ lineStyle: 'rounded-elbow' });
    store.setTopicStyle([childA], { fill: '#2563eb', shape: 'capsule', lineStyle: 'dashed' });
    store.setTopicStyle([grandChildId], { lineStyle: 'dotted' });
    store.setTopicStyle([childB], { lineStyle: 'straight' });

    const cleared = useWorkbookStore.getState().clearAllNodeLineStyles();
    expect(cleared).toBe(3);

    const afterClear = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    const nodeA = afterClear.rootTopic.children.attached[0];
    const nodeB = afterClear.rootTopic.children.attached[1];
    expect(afterClear.lineStyle).toBe('rounded-elbow');
    expect(nodeA.style?.lineStyle).toBeUndefined();
    expect(nodeA.style?.fill).toBe('#2563eb');
    expect(nodeA.style?.shape).toBe('capsule');
    expect(nodeA.children.attached[0].style).toBeUndefined();
    expect(nodeB.style).toBeUndefined();

    // Undo restores single-node overrides cleanly
    useWorkbookStore.getState().undo();
    const afterUndo = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    expect(afterUndo.rootTopic.children.attached[0].style?.lineStyle).toBe('dashed');
    expect(afterUndo.rootTopic.children.attached[0].children.attached[0].style?.lineStyle).toBe('dotted');
    expect(afterUndo.rootTopic.children.attached[1].style?.lineStyle).toBe('straight');

    // Redo reapplies unified global style
    useWorkbookStore.getState().redo();
    const afterRedo = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    expect(afterRedo.rootTopic.children.attached[0].style?.lineStyle).toBeUndefined();
    expect(afterRedo.rootTopic.children.attached[1].style).toBeUndefined();
  });

  it('round-trips global sheet.lineStyle and single-node topic.style.lineStyle through .mm and .xmind', async () => {
    const store = useWorkbookStore.getState();
    const sheet0 = getActiveSheetFromWorkbook(store.workbook);
    const childA = sheet0.rootTopic.children.attached[0].id;

    store.setSheetConfig({ lineStyle: 'chamfer' });
    store.setTopicStyle([childA], { lineStyle: 'dotted' });

    const currentWb = useWorkbookStore.getState().workbook;

    // FreeMind (.mm) lossless hook round-trip
    const mmXml = exportToFreeMindMM(currentWb, { includeHook: true });
    const importedMm = importFromFreeMindMM(mmXml);
    expect(importedMm.sheets[0].lineStyle).toBe('chamfer');
    expect(importedMm.sheets[0].rootTopic.children.attached[0].style?.lineStyle).toBe('dotted');

    // XMind (.xmind) round-trip
    const xmindBytes = await exportToXMind(currentWb);
    const importedXMind = await importFromXMind(xmindBytes);
    expect(importedXMind.sheets[0].lineStyle).toBe('chamfer');
  });
});

describe('2. Right sidebar collapsible sections persistence & structural guards', () => {
  it('persists collapsed section map to localStorage and restores/resets cleanly', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (storage.has(k) ? storage.get(k)! : null),
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
      clear: () => storage.clear()
    });

    try {
      useUIStore.setState({ collapsedInspectorSections: {} });
      useUIStore.getState().toggleInspectorSection('style.branchLine', false);
      expect(useUIStore.getState().collapsedInspectorSections['style.branchLine']).toBe(true);
      expect(JSON.parse(storage.get('mf_inspector_collapsed_v1') || '{}')).toEqual({
        'style.branchLine': true
      });

      useUIStore.getState().toggleInspectorSection('map.themes', true);
      expect(useUIStore.getState().collapsedInspectorSections['map.themes']).toBe(false);

      useUIStore.getState().resetPreferences();
      expect(useUIStore.getState().collapsedInspectorSections).toEqual({});
      expect(storage.get('mf_inspector_collapsed_v1')).toBe('{}');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('uses unique static sectionIds across StyleTab, MapTab, TaskTab, and MarkerPanel', () => {
    const panelFiles = [
      'src/components/panels/StyleTab.tsx',
      'src/components/panels/MapTab.tsx',
      'src/components/panels/TaskTab.tsx',
      'src/components/panels/MarkerPanel.tsx'
    ];
    const seenIds = new Set<string>();
    for (const rel of panelFiles) {
      const src = readFileSync(path.join(ROOT_DIR, rel), 'utf8');
      expect(src, `${rel} should use CollapsibleSection`).toContain('CollapsibleSection');
      const staticMatches = src.matchAll(/sectionId="([^"]+)"/g);
      for (const m of staticMatches) {
        const id = m[1];
        expect(seenIds.has(id), `Duplicate sectionId "${id}" found in ${rel}`).toBe(false);
        seenIds.add(id);
      }
    }
    expect(seenIds.size).toBeGreaterThanOrEqual(15);
  });
});

describe('3. Cross-OS keyboard shortcut formatting, tokenization & anti-regression guards', () => {
  const RAW_SHORTCUT_SPECS = [
    'Mod+K',
    'Mod+P',
    'F5',
    'Mod+Shift+F',
    'Mod+Shift+O',
    'Mod+Shift+D',
    'Mod+Shift+L',
    'Mod+Alt+C / Mod+Alt+V',
    'Mod+\\',
    'Mod+Shift+H',
    'Mod+J',
    'Mod+Shift+G',
    'Tab',
    'Enter',
    'Shift+Enter',
    'Mod+Enter',
    'Alt+↑ / Alt+↓',
    'DeleteKey',
    '/',
    '↑ ↓ ← →',
    'Mod+B',
    'Mod+]',
    'Mod+L',
    'Mod+A',
    'Mod+Z / Mod+Redo',
    'Mod+F',
    'Mod+1 / Mod+0',
    'Mod+S / Mod+O',
    'Mod+W',
    'Mod+Shift+W',
    'Mod+,',
    'Del',
    'Esc'
  ];

  const LOCALE_SHORTCUT_KEYS: TranslationKey[] = [
    'shortcuts.editNodeKeys',
    'shortcuts.newlineKeys',
    'shortcuts.marqueeKeys',
    'shortcuts.marqueeKeysShift',
    'shortcuts.marqueeKeysLongPress',
    'shortcuts.panCanvasKeys',
    'shortcuts.panCanvasKeysLeft',
    'shortcuts.panCanvasKeysRight',
    'shortcuts.contextMenuKeys',
    'shortcuts.contextMenuKeysPanOrMenu',
    'shortcuts.contextMenuKeysNative',
    'shortcuts.zoomKeys',
    'shortcuts.zoomKeysModOnly',
    'shortcuts.horizScrollKeys'
  ];

  it('formats and tokenizes every raw and localized shortcut cleanly across macOS, Windows, and Linux', () => {
    for (const os of ALL_OS) {
      for (const spec of RAW_SHORTCUT_SPECS) {
        const formatted = formatShortcutLabel(spec, os);
        expect(formatted.length).toBeGreaterThan(0);
        expect(formatted).not.toMatch(/\bMod\+|\bDeleteKey\b/);
        if (os === 'darwin') {
          expect(formatted).not.toMatch(/[⌘⇧⌥⌃](?:Enter|Tab|Esc|Del)/);
        } else {
          expect(formatted).not.toMatch(/[⌘⇧⌥⌃⌫⌦↩⇥⎋]/);
        }
        const tokens = parseShortcutTokens(spec, os);
        expect(tokens.length, `${os} / ${spec}`).toBeGreaterThan(0);
        expect(tokens.some((tok) => tok.kind === 'key'), `${os} / ${spec}`).toBe(true);
      }

      for (const locale of ALL_LOCALES) {
        const dict = LOCALE_DICTIONARIES[locale];
        for (const key of LOCALE_SHORTCUT_KEYS) {
          const raw = dict[key];
          const formatted = formatShortcutLabel(raw, os);
          expect(formatted.length).toBeGreaterThan(0);
          expect(formatted).not.toMatch(/\bMod\+/);
          if (os === 'darwin') {
            // Never glue Mac symbols directly onto CJK/English gesture words or Enter
            expect(formatted, `${locale} ${key}`).not.toMatch(/[⌘⇧⌥⌃](?:Enter|Wheel|滚轮|滾輪|ホイール)/);
          } else {
            expect(formatted, `${locale} ${key}`).not.toMatch(/[⌘⇧⌥⌃⌫⌦↩⇥⎋]/);
          }
          const tokens = parseShortcutTokens(raw, os);
          expect(tokens.length, `${os} / ${locale} / ${key}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('enforces native system shortcut typography (.wb-shortcut / .wb-kbd-cap) and forbids raw Del/Enter in ContextMenu', () => {
    const css = readFileSync(path.join(ROOT_DIR, 'src/styles/globals.css'), 'utf8');
    expect(css).toContain('.wb-shortcut');
    expect(css).toContain('.wb-kbd-cap');
    expect(css).toContain('SF Pro Text');

    const contextMenu = readFileSync(path.join(ROOT_DIR, 'src/components/canvas/ContextMenu.tsx'), 'utf8');
    expect(contextMenu).toContain('wb-shortcut');
    expect(contextMenu).not.toMatch(/shortcut="(?:Del|Enter|Tab|Esc)"/);

    const shortcutsModal = readFileSync(path.join(ROOT_DIR, 'src/components/panels/ShortcutsModal.tsx'), 'utf8');
    expect(shortcutsModal).toContain('ShortcutKeys');
    expect(shortcutsModal).not.toContain('font-mono');
  });
});
