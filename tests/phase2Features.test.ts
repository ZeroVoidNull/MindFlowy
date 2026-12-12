import { beforeEach, describe, expect, it } from 'vitest';
import { exportLayoutToSVG } from '../src/core/io/imageExporter';
import { exportToXMind } from '../src/core/io/xmindExporter';
import { importFromXMind } from '../src/core/io/xmindImporter';
import { computeSheetLayout } from '../src/core/layout/engine';
import {
  sketchDiamondStrokePath,
  sketchEllipseStrokePath,
  sketchRectStrokePath
} from '../src/core/layout/sketchPath';
import {
  estimateLatexBox,
  renderLatexToMathML,
  renderLatexToUnicode
} from '../src/core/math/latexRenderer';
import {
  createDefaultSheet,
  createEmptyWorkbook,
  createTopic
} from '../src/core/model/factory';
import {
  extractMarkdownTodos,
  renderMarkdownToSafeHtml
} from '../src/core/model/markdownRenderer';
import { buildTopicNumberingMap, findTopicBacklinks } from '../src/core/model/numbering';
import { findTopicWithParent } from '../src/core/model/treeUtils';
import type { StructureType } from '../src/core/model/types';
import {
  deleteUserTheme,
  getAllThemes,
  getThemeById,
  saveUserTheme
} from '../src/core/themes/presets';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../src/store/useWorkbookStore';

describe('Phase 2 rich content, layout & visual features', () => {
  beforeEach(() => {
    const wb = createEmptyWorkbook('Phase 2 Root');
    useWorkbookStore.getState().loadWorkbook(wb, 'Phase 2 Doc');
  });

  describe('Markdown rich notes & todo extraction', () => {
    it('renders headings, formatting, checklists, and escapes XSS safely', () => {
      const md = [
        '## Plan',
        '**Bold** and *italic* with `code`',
        '- [ ] Ship LaTeX',
        '- [x] Done item',
        '[Bad](javascript:alert(1)) <script>evil()</script>'
      ].join('\n');

      const html = renderMarkdownToSafeHtml(md);
      expect(html).toContain('<h2');
      expect(html).toContain('<strong>Bold</strong>');
      expect(html).toContain('<em>italic</em>');
      expect(html).toContain('<code');
      expect(html).not.toContain('<script>');
      expect(html).not.toContain('javascript:alert');

      expect(extractMarkdownTodos(md, false)).toEqual(['Ship LaTeX']);
      expect(extractMarkdownTodos(md, true)).toEqual(['Ship LaTeX', 'Done item']);
    });
  });

  describe('LaTeX math renderer & box estimation', () => {
    it('compiles fractions, roots, scripts and Greek symbols to MathML and Unicode', () => {
      const latex = 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}';
      const ml = renderLatexToMathML(latex, true);
      expect(ml).toContain('<math');
      expect(ml).toContain('<mfrac>');
      expect(ml).toContain('<msqrt>');
      expect(ml).toContain('<msup>');
      expect(ml).toContain('±');

      const unicode = renderLatexToUnicode('E = mc^2 + \\alpha');
      expect(unicode).toContain('α');

      const box = estimateLatexBox(latex, 14);
      expect(box.width).toBeGreaterThan(80);
      expect(box.height).toBeGreaterThan(30);
    });
  });

  describe('Auto hierarchy numbering & cross-sheet backlinks', () => {
    it('computes decimal, roman, and alpha hierarchy prefixes accurately', () => {
      const root = createTopic('Root', {
        children: {
          attached: [
            createTopic('A', {
              id: 't-a',
              children: {
                attached: [
                  createTopic('A1', {
                    id: 't-a1',
                    children: { attached: [createTopic('A1a', { id: 't-a1a' })] }
                  }),
                  createTopic('A2', { id: 't-a2' })
                ]
              }
            }),
            createTopic('B', { id: 't-b' })
          ]
        }
      });

      const dec = buildTopicNumberingMap(root, 'decimal');
      expect(dec.get('t-a')).toBe('1.');
      expect(dec.get('t-a1')).toBe('1.1');
      expect(dec.get('t-a1a')).toBe('1.1.1');
      expect(dec.get('t-a2')).toBe('1.2');
      expect(dec.get('t-b')).toBe('2.');

      const rom = buildTopicNumberingMap(root, 'roman');
      expect(rom.get('t-a')).toBe('I.');
      expect(rom.get('t-a1')).toBe('A.');
      expect(rom.get('t-a1a')).toBe('1.');
      expect(rom.get('t-b')).toBe('II.');

      const alpha = buildTopicNumberingMap(root, 'alpha');
      expect(alpha.get('t-a')).toBe('A.');
      expect(alpha.get('t-a1')).toBe('a.');
    });

    it('finds backlinks across multiple sheets and navigates cleanly', () => {
      const store = useWorkbookStore.getState();
      const sheet1 = getActiveSheetFromWorkbook(store.workbook);
      const targetId = sheet1.rootTopic.children.attached[0].id;
      const sheet1Id = sheet1.id;

      store.addSheet();
      const sheet2 = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
      const sourceId = sheet2.rootTopic.children.attached[0].id;
      useWorkbookStore.getState().setTopicLink(sourceId, `${sheet1Id}#${targetId}`);

      const backlinks = findTopicBacklinks(useWorkbookStore.getState().workbook, targetId);
      expect(backlinks).toHaveLength(1);
      expect(backlinks[0].topicId).toBe(sourceId);
      expect(backlinks[0].sheetId).toBe(sheet2.id);

      const jumped = useWorkbookStore.getState().navigateToTopicLink(`${sheet1Id}#${targetId}`);
      expect(jumped).toBe(true);
      expect(useWorkbookStore.getState().workbook.activeSheetId).toBe(sheet1Id);
      expect(useWorkbookStore.getState().selectedTopicIds).toEqual([targetId]);
    });
  });

  describe('New structures, Callouts, Sketch Mode & Watermark SVG export', () => {
    it.each<StructureType>(['brace-right', 'timeline-vertical', 'tree-table'])(
      'computes valid layout for structure %s',
      (structure) => {
        const sheet = createDefaultSheet('Test', structure);
        sheet.autoNumbering = 'decimal';
        sheet.sketchMode = true;
        const firstChild = sheet.rootTopic.children.attached[0];
        firstChild.callout = { id: 'cal-1', title: 'Important note' };
        firstChild.equation = { latex: 'E = mc^2', displayMode: true };

        const layout = computeSheetLayout(sheet);
        expect(layout.nodes.length).toBeGreaterThanOrEqual(5);
        expect(layout.edges.length).toBeGreaterThan(0);
        expect(layout.callouts).toHaveLength(1);
        expect(layout.nodeMap[firstChild.id].numberPrefix).toBe('1.');
        expect(layout.nodeMap[firstChild.id].equationRect).toBeTruthy();

        const svg = exportLayoutToSVG(sheet, layout, {
          watermark: { enabled: true, text: 'CONFIDENTIAL', opacity: 0.15 }
        });
        expect(svg).toContain('mf-watermark-pattern');
        expect(svg).toContain('CONFIDENTIAL');
        expect(svg).toContain('Important note');
        expect(svg).toContain('E = mc^2');
      }
    );

    it('generates deterministic sketch paths per seed', () => {
      const p1 = sketchRectStrokePath(0, 0, 120, 40, 10, 'node-abc');
      const p2 = sketchRectStrokePath(0, 0, 120, 40, 10, 'node-abc');
      expect(p1).toBe(p2);
      expect(sketchEllipseStrokePath(50, 50, 40, 20, 'e-1')).toContain('M ');
      expect(sketchDiamondStrokePath(0, 0, 80, 60, 'd-1')).toContain('Q ');
    });
  });

  describe('XMind roundtrip & Custom themes & Store operations', () => {
    it('roundtrips callout, equation, topicLinkId and brace-right via .xmind', async () => {
      const wb = createEmptyWorkbook('XMind Rich');
      const sheet = wb.sheets[0];
      sheet.rootTopic.structure = 'brace-right';
      const [c0, c1] = sheet.rootTopic.children.attached;
      c0.callout = { id: 'cal-xm', title: 'Key Callout' };
      c0.equation = { latex: '\\sum_{i=1}^n i', displayMode: true };
      c0.topicLinkId = c1.id;

      const bytes = await exportToXMind(wb);
      const reimported = await importFromXMind(bytes, 'rich.xmind');
      const rSheet = reimported.sheets[0];
      expect(rSheet.rootTopic.structure).toBe('brace-right');
      const rc0 = rSheet.rootTopic.children.attached[0];
      expect(rc0.callout?.title).toBe('Key Callout');
      expect(rc0.equation?.latex).toBe('\\sum_{i=1}^n i');
      expect(rc0.topicLinkId).toBe(c1.id);
    });

    it('persists and deletes user custom themes and supports attachments & todo conversion', () => {
      const base = getThemeById('sky-minimal');
      const custom = { ...structuredClone(base), id: 'user-test-theme', name: 'Brand Indigo' };
      saveUserTheme(custom);
      expect(getAllThemes().some((t) => t.id === 'user-test-theme')).toBe(true);
      expect(getThemeById('user-test-theme').name).toBe('Brand Indigo');
      expect(deleteUserTheme('user-test-theme')).toBe(true);
      expect(getAllThemes().some((t) => t.id === 'user-test-theme')).toBe(false);

      const store = useWorkbookStore.getState();
      const rootId = getActiveSheetFromWorkbook(store.workbook).rootTopic.id;
      store.addAttachment(
        rootId,
        { id: 'att-1', name: 'spec.pdf', mimeType: 'application/pdf', size: 1024, resourceId: 'res-att-1' },
        { mimeType: 'application/pdf', dataUrl: 'data:application/pdf;base64,AA==' }
      );
      let root = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic;
      expect(root.attachments).toHaveLength(1);
      useWorkbookStore.getState().removeAttachment(rootId, 'att-1');
      root = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic;
      expect(root.attachments).toBeUndefined();

      const added = useWorkbookStore.getState().insertChildrenFromList(rootId, ['Todo 1', 'Todo 2']);
      expect(added).toBe(2);
      const found = findTopicWithParent(
        getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic,
        rootId
      );
      expect(found?.topic.children.attached.slice(-2).map((c) => c.title)).toEqual(['Todo 1', 'Todo 2']);
    });
  });
});
