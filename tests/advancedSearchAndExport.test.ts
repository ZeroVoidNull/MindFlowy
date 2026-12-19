import JSZip from 'jszip';
import { beforeEach, describe, expect, it } from 'vitest';
import { codecRegistry } from '../src/core/io/codecRegistry';
import { exportToDocx } from '../src/core/io/docxExporter';
import { exportToMarkdown } from '../src/core/io/markdownIO';
import { exportToPptx } from '../src/core/io/pptxExporter';
import {
  buildBatchSheetFileNames,
  buildScopedExportSheet,
  exportAllSheetsAsZip,
  sanitizeExportFileName,
  supportsBatchZipExport,
  supportsBranchExport
} from '../src/core/io/scopedExport';
import { createDefaultSheet, createTopic } from '../src/core/model/factory';
import {
  replaceAllInWorkbook,
  replaceSingleMatchInWorkbook,
  replaceTopicText,
  searchWorkbookTopics
} from '../src/core/model/topicSearch';
import type { Workbook } from '../src/core/model/types';
import { useUIStore } from '../src/store/useUIStore';
import { useWorkbookStore } from '../src/store/useWorkbookStore';

function buildMultiSheetWorkbook(): Workbook {
  const sheet1 = createDefaultSheet('Overview / Q1');
  sheet1.id = 'sheet-1';
  sheet1.rootTopic = createTopic('Product Roadmap v1.0');
  sheet1.rootTopic.id = 's1-root';

  const alpha = createTopic('Alpha Launch v1.2', {
    labels: ['Priority', 'alpha-tag'],
    notes: {
      plain: 'Alpha notes mention v1.2 details',
      markdown: '**Alpha** notes mention `v1.2` details',
      html: '<p>Alpha notes mention v1.2 details</p>'
    },
    callout: { id: 'c1', title: 'Watch Alpha deadline' },
    side: 'right',
    position: { x: 120, y: 40 }
  });
  alpha.id = 's1-alpha';

  const alphaChild = createTopic('Beta Milestone', {
    notes: { plain: 'Child under alpha' }
  });
  alphaChild.id = 's1-alpha-child';

  const alphaChild2 = createTopic('Gamma Check');
  alphaChild2.id = 's1-alpha-child-2';
  alpha.children.attached.push(alphaChild, alphaChild2);

  const foldedParent = createTopic('Archive Folder', { folded: true });
  foldedParent.id = 's1-folded';
  const hiddenLeaf = createTopic('alpha lowercase hidden');
  hiddenLeaf.id = 's1-hidden';
  foldedParent.children.attached.push(hiddenLeaf);

  sheet1.rootTopic.children.attached.push(alpha, foldedParent);
  sheet1.relationships = [
    { id: 'rel-inside', end1Id: 's1-alpha-child', end2Id: 's1-alpha-child-2', title: 'Internal' },
    { id: 'rel-outside', end1Id: 's1-alpha-child', end2Id: 's1-hidden', title: 'Cross-branch' }
  ];

  const sheet2 = createDefaultSheet('Engineering: Core*');
  sheet2.id = 'sheet-2';
  sheet2.rootTopic = createTopic('Backend Architecture');
  sheet2.rootTopic.id = 's2-root';

  const s2Folded = createTopic('Collapsed Group', { folded: true });
  s2Folded.id = 's2-folded';
  const s2Alpha = createTopic('ALPHA Service v2.5', {
    notes: { plain: 'ALPHA service note', markdown: 'ALPHA service note' }
  });
  s2Alpha.id = 's2-alpha';
  s2Folded.children.attached.push(s2Alpha);
  sheet2.rootTopic.children.attached.push(s2Folded);

  const sheet3 = createDefaultSheet('Overview / Q1'); // Intentional duplicate name to test collision handling
  sheet3.id = 'sheet-3';
  sheet3.rootTopic = createTopic('Q1 Retrospective');
  sheet3.rootTopic.id = 's3-root';

  return {
    id: 'wb-test',
    activeSheetId: 'sheet-1',
    sheets: [sheet1, sheet2, sheet3],
    resources: {},
    embeddedCustomMarkers: []
  };
}

describe('Advanced Search & Replace 2.0 (topicSearch)', () => {
  beforeEach(() => {
    useWorkbookStore.getState().loadWorkbook(buildMultiSheetWorkbook(), 'TestMap');
    useUIStore.getState().setSearchOpen(false);
    useUIStore.getState().setSearchOptions({
      searchScope: 'sheet',
      searchCaseSensitive: false,
      searchUseRegex: false,
      searchReplaceInNotes: false
    });
  });

  it('searches active sheet vs all sheets with matchedFields metadata', () => {
    const wb = buildMultiSheetWorkbook();

    const sheetOnly = searchWorkbookTopics(wb, 'alpha', { scope: 'sheet' });
    expect(sheetOnly.invalidRegex).toBeUndefined();
    expect(sheetOnly.matches.map((m) => m.topicId)).toEqual([
      's1-alpha',
      's1-alpha-child',
      's1-hidden'
    ]);
    expect(sheetOnly.matches[0]).toEqual({
      sheetId: 'sheet-1',
      sheetTitle: 'Overview / Q1',
      topicId: 's1-alpha',
      matchedFields: ['title', 'notes', 'labels', 'callout']
    });
    expect(sheetOnly.matches[1].matchedFields).toEqual(['notes']);

    const acrossWorkbook = searchWorkbookTopics(wb, 'alpha', { scope: 'workbook' });
    expect(acrossWorkbook.matches.map((m) => `${m.sheetId}:${m.topicId}`)).toEqual([
      'sheet-1:s1-alpha',
      'sheet-1:s1-alpha-child',
      'sheet-1:s1-hidden',
      'sheet-2:s2-alpha'
    ]);
    expect(acrossWorkbook.matches[3].sheetTitle).toBe('Engineering: Core*');
  });

  it('respects field inclusion toggles and case sensitivity', () => {
    const wb = buildMultiSheetWorkbook();

    const titleOnly = searchWorkbookTopics(wb, 'alpha', {
      scope: 'sheet',
      includeNotes: false,
      includeLabels: false,
      includeCallouts: false
    });
    expect(titleOnly.matches.map((m) => m.topicId)).toEqual(['s1-alpha', 's1-hidden']);
    expect(titleOnly.matches[0].matchedFields).toEqual(['title']);

    const caseSensitiveUpper = searchWorkbookTopics(wb, 'ALPHA', {
      scope: 'workbook',
      caseSensitive: true
    });
    expect(caseSensitiveUpper.matches.map((m) => m.topicId)).toEqual(['s2-alpha']);

    const caseSensitiveTitle = searchWorkbookTopics(wb, 'Alpha', {
      scope: 'workbook',
      caseSensitive: true
    });
    expect(caseSensitiveTitle.matches.map((m) => m.topicId)).toEqual(['s1-alpha']);
  });

  it('supports regex matching, capture group replacement, and graceful invalid regex handling', () => {
    const wb = buildMultiSheetWorkbook();

    const regexHits = searchWorkbookTopics(wb, 'v(\\d+)\\.(\\d+)', {
      scope: 'workbook',
      useRegex: true
    });
    expect(regexHits.invalidRegex).toBeUndefined();
    expect(regexHits.matches.map((m) => m.topicId)).toEqual([
      's1-root',
      's1-alpha',
      's2-alpha'
    ]);

    const invalidSearch = searchWorkbookTopics(wb, '[unclosed(', {
      scope: 'workbook',
      useRegex: true
    });
    expect(invalidSearch.matches).toEqual([]);
    expect(invalidSearch.invalidRegex).toBeTruthy();

    const invalidReplace = replaceAllInWorkbook(wb, '(broken', 'ok', {
      scope: 'workbook',
      useRegex: true
    });
    expect(invalidReplace.changed).toBe(false);
    expect(invalidReplace.replacedTopics).toBe(0);
    expect(invalidReplace.invalidRegex).toBeTruthy();

    // Capture group replacement across workbook
    const replaced = replaceAllInWorkbook(wb, 'v(\\d+)\\.(\\d+)', 'r$1_$2', {
      scope: 'workbook',
      useRegex: true,
      includeNotes: true
    });
    expect(replaced.invalidRegex).toBeUndefined();
    expect(replaced.replacedTopics).toBe(3);
    expect(replaced.affectedSheetIds).toEqual(['sheet-1', 'sheet-2']);
    expect(wb.sheets[0].rootTopic.title).toBe('Product Roadmap r1_0');
    expect(wb.sheets[0].rootTopic.children.attached[0].title).toBe('Alpha Launch r1_2');
    expect(wb.sheets[0].rootTopic.children.attached[0].notes?.plain).toBe(
      'Alpha notes mention r1_2 details'
    );
    expect(wb.sheets[0].rootTopic.children.attached[0].notes?.markdown).toBe(
      '**Alpha** notes mention `r1_2` details'
    );
    expect(wb.sheets[0].rootTopic.children.attached[0].notes?.html).toBeUndefined();
    expect(wb.sheets[1].rootTopic.children.attached[0].children.attached[0].title).toBe(
      'ALPHA Service r2_5'
    );
  });

  it('treats literal replacement strings with $ tokens safely when useRegex is false', () => {
    const topic = createTopic('Cost is 100 USD');
    const res = replaceTopicText(topic, '100', '$1$&', {
      useRegex: false,
      caseSensitive: true
    });
    expect(res.changed).toBe(true);
    expect(topic.title).toBe('Cost is $1$& USD');
  });

  it('supports single-match replacement and single-step undoable Replace All across sheets', () => {
    const store = useWorkbookStore.getState();
    const initialMatches = searchWorkbookTopics(store.workbook, 'alpha', {
      scope: 'workbook',
      caseSensitive: false
    }).matches;
    expect(initialMatches.length).toBe(4);

    // Replace only the match on sheet-2 without changing sheet-1
    const sheet2Match = initialMatches.find((m) => m.sheetId === 'sheet-2')!;
    store.mutate('Replace one', (draft) => {
      const res = replaceSingleMatchInWorkbook(draft, sheet2Match, 'alpha', 'Omega', {
        caseSensitive: false,
        includeNotes: true
      });
      expect(res.replacedTopics).toBe(1);
    });

    const afterSingle = useWorkbookStore.getState().workbook;
    expect(afterSingle.sheets[0].rootTopic.children.attached[0].title).toBe('Alpha Launch v1.2');
    expect(
      afterSingle.sheets[1].rootTopic.children.attached[0].children.attached[0].title
    ).toBe('Omega Service v2.5');
    expect(
      afterSingle.sheets[1].rootTopic.children.attached[0].children.attached[0].notes?.plain
    ).toBe('Omega service note');

    // Cross-sheet navigation switches sheet and unfolds collapsed parent
    store.switchSheet(sheet2Match.sheetId);
    store.revealAndSelectTopic(sheet2Match.topicId);
    expect(useWorkbookStore.getState().workbook.activeSheetId).toBe('sheet-2');
    expect(useWorkbookStore.getState().selectedTopicIds).toEqual(['s2-alpha']);
    expect(useWorkbookStore.getState().workbook.sheets[1].rootTopic.children.attached[0].folded).toBe(
      false
    );

    // Undo back to clean state, then execute Replace All across all sheets in one undoable mutation
    useWorkbookStore.getState().loadWorkbook(buildMultiSheetWorkbook(), 'TestMap');
    useWorkbookStore.getState().mutate('Replace all across workbook', (draft) => {
      const res = replaceAllInWorkbook(draft, 'alpha', 'Nova', {
        scope: 'workbook',
        caseSensitive: false,
        includeNotes: true
      });
      expect(res.replacedTopics).toBe(4);
      expect(res.affectedSheetIds).toEqual(['sheet-1', 'sheet-2']);
    });

    const replacedWb = useWorkbookStore.getState().workbook;
    expect(replacedWb.sheets[0].rootTopic.children.attached[0].title).toBe('Nova Launch v1.2');
    expect(replacedWb.sheets[0].rootTopic.children.attached[0].notes?.plain).toBe(
      'Nova notes mention v1.2 details'
    );
    expect(replacedWb.sheets[1].rootTopic.children.attached[0].children.attached[0].title).toBe(
      'Nova Service v2.5'
    );

    // Single undo restores both sheets completely
    useWorkbookStore.getState().undo();
    const undoneWb = useWorkbookStore.getState().workbook;
    expect(undoneWb.sheets[0].rootTopic.children.attached[0].title).toBe('Alpha Launch v1.2');
    expect(undoneWb.sheets[0].rootTopic.children.attached[0].notes?.plain).toBe(
      'Alpha notes mention v1.2 details'
    );
    expect(undoneWb.sheets[1].rootTopic.children.attached[0].children.attached[0].title).toBe(
      'ALPHA Service v2.5'
    );
  });

  it('clears label-only and callout-only matches on Replace All and excludes notes-only matches when notes toggle is off', () => {
    const wb = buildMultiSheetWorkbook();
    const labelOnlyTopic = createTopic('Unrelated Title A', {
      labels: ['secret-tag']
    });
    labelOnlyTopic.id = 's1-label-only';
    const calloutOnlyTopic = createTopic('Unrelated Title B', {
      callout: { id: 'c2', title: 'secret-tag callout' }
    });
    calloutOnlyTopic.id = 's1-callout-only';
    const notesOnlyTopic = createTopic('Unrelated Title C', {
      notes: { plain: 'secret-tag in note', markdown: 'secret-tag in note' }
    });
    notesOnlyTopic.id = 's1-notes-only';
    wb.sheets[0].rootTopic.children.attached.push(
      labelOnlyTopic,
      calloutOnlyTopic,
      notesOnlyTopic
    );

    // Replace mode with Replace in Notes OFF: notes-only match is NOT counted as replaceable
    const replaceableNoNotes = searchWorkbookTopics(wb, 'secret-tag', {
      scope: 'sheet',
      includeNotes: false,
      includeLabels: true,
      includeCallouts: true
    });
    expect(replaceableNoNotes.matches.map((m) => m.topicId)).toEqual([
      's1-label-only',
      's1-callout-only'
    ]);

    // Replace All clears both label-only and callout-only matches while leaving notes untouched
    const replaced = replaceAllInWorkbook(wb, 'secret-tag', 'public-tag', {
      scope: 'sheet',
      includeNotes: false,
      includeLabels: true,
      includeCallouts: true
    });
    expect(replaced.replacedTopics).toBe(2);
    expect(labelOnlyTopic.labels).toEqual(['public-tag']);
    expect(calloutOnlyTopic.callout?.title).toBe('public-tag callout');
    expect(notesOnlyTopic.notes?.plain).toBe('secret-tag in note');

    // Re-searching with the same replace-mode options yields 0 remaining matches
    const remainingNoNotes = searchWorkbookTopics(wb, 'secret-tag', {
      scope: 'sheet',
      includeNotes: false,
      includeLabels: true,
      includeCallouts: true
    });
    expect(remainingNoNotes.matches).toEqual([]);

    // Enabling includeNotes finds and replaces the notes-only match cleanly
    const withNotes = searchWorkbookTopics(wb, 'secret-tag', {
      scope: 'sheet',
      includeNotes: true,
      includeLabels: true,
      includeCallouts: true
    });
    expect(withNotes.matches.map((m) => m.topicId)).toEqual(['s1-notes-only']);

    const replacedNotes = replaceAllInWorkbook(wb, 'secret-tag', 'public-tag', {
      scope: 'sheet',
      includeNotes: true,
      includeLabels: true,
      includeCallouts: true
    });
    expect(replacedNotes.replacedTopics).toBe(1);
    expect(notesOnlyTopic.notes?.plain).toBe('public-tag in note');
    expect(notesOnlyTopic.notes?.markdown).toBe('public-tag in note');
  });
});

describe('Scoped & Batch Export (scopedExport)', () => {
  it('extracts a clean branch-scoped temporary sheet and filters external relationships', async () => {
    const wb = buildMultiSheetWorkbook();
    const sheet = wb.sheets[0];

    const fallbackRoot = buildScopedExportSheet(sheet, sheet.rootTopic.id);
    expect(fallbackRoot.isScopedBranch).toBe(false);
    expect(fallbackRoot.sheet.rootTopic.id).toBe('s1-root');

    const scoped = buildScopedExportSheet(sheet, 's1-alpha');
    expect(scoped.isScopedBranch).toBe(true);
    expect(scoped.sheet.title).toBe('Alpha Launch v1.2');
    expect(scoped.sheet.rootTopic.id).toBe('s1-alpha');
    expect(scoped.sheet.rootTopic.folded).toBe(false);
    expect(scoped.sheet.rootTopic.position).toBeUndefined();
    expect(scoped.sheet.rootTopic.side).toBeUndefined();
    // Keeps internal relationship only, excludes cross-branch relationship
    expect(scoped.sheet.relationships.map((r) => r.id)).toEqual(['rel-inside']);

    // Verify Markdown export of scoped branch excludes sibling branches & original root
    const md = exportToMarkdown(wb, { mode: 'heading' }, scoped.sheet);
    expect(md).toContain('# Alpha Launch v1.2');
    expect(md).toContain('## Beta Milestone');
    expect(md).not.toContain('Product Roadmap');
    expect(md).not.toContain('Archive Folder');

    // Verify DOCX and PPTX exporters also succeed on branch-scoped sheet in Node
    const docxBytes = await exportToDocx(wb, { sheet: scoped.sheet });
    const docxZip = await JSZip.loadAsync(docxBytes);
    const docXml = await docxZip.file('word/document.xml')?.async('string');
    expect(docXml).toContain('Alpha Launch v1.2');
    expect(docXml).not.toContain('Archive Folder');

    const pptxBytes = await exportToPptx(wb, scoped.sheet);
    const pptxZip = await JSZip.loadAsync(pptxBytes);
    const slide1Xml = await pptxZip.file('ppt/slides/slide1.xml')?.async('string');
    expect(slide1Xml).toContain('Alpha Launch v1.2');
  });

  it('sanitizes filenames safely across platforms and avoids duplicate collisions', () => {
    expect(sanitizeExportFileName('Overview / Q1: Plan*?')).toBe('Overview - Q1- Plan');
    expect(sanitizeExportFileName('CON')).toBe('_CON');
    expect(sanitizeExportFileName('   ...   ', 'fallback')).toBe('fallback');
    expect(sanitizeExportFileName('画布 1：产品规划')).toBe('画布 1：产品规划');

    const wb = buildMultiSheetWorkbook();
    const names = buildBatchSheetFileNames(wb.sheets, '.md');
    expect(names).toEqual([
      '01-Overview - Q1.md',
      '02-Engineering- Core.md',
      '03-Overview - Q1.md'
    ]);
    expect(new Set(names).size).toBe(3);

    expect(supportsBranchExport('md')).toBe(true);
    expect(supportsBranchExport('pdf')).toBe(true);
    expect(supportsBranchExport('xmind')).toBe(false);
    expect(supportsBatchZipExport('svg', 2)).toBe(true);
    expect(supportsBatchZipExport('svg', 1)).toBe(false);
    expect(supportsBatchZipExport('docx', 3)).toBe(false);
  });

  it('packages all sheets and a manifest into a verifiable ZIP archive via JSZip', async () => {
    const wb = buildMultiSheetWorkbook();
    const mdExporter = codecRegistry.getExporter('md')!;
    expect(mdExporter).toBeDefined();

    const result = await exportAllSheetsAsZip(wb, {
      exporter: mdExporter,
      docTitle: 'MultiSheetPlan',
      exporterOptions: { mdMode: 'heading' }
    });

    expect(result.bytes.byteLength).toBeGreaterThan(0);
    expect(result.fileNames).toEqual([
      '01-Overview - Q1.md',
      '02-Engineering- Core.md',
      '03-Overview - Q1.md'
    ]);

    const zip = await JSZip.loadAsync(result.bytes);
    const manifestRaw = await zip.file('manifest.json')?.async('string');
    expect(manifestRaw).toBeTruthy();

    const manifest = JSON.parse(manifestRaw!);
    expect(manifest.generator).toBe('MindFlowy');
    expect(manifest.docTitle).toBe('MultiSheetPlan');
    expect(manifest.format).toBe('md');
    expect(manifest.ext).toBe('.md');
    expect(manifest.sheetCount).toBe(3);
    expect(manifest.files).toHaveLength(3);

    const file1 = await zip.file('01-Overview - Q1.md')?.async('string');
    const file2 = await zip.file('02-Engineering- Core.md')?.async('string');
    const file3 = await zip.file('03-Overview - Q1.md')?.async('string');

    expect(file1).toContain('# Product Roadmap v1.0');
    expect(file2).toContain('# Backend Architecture');
    expect(file3).toContain('# Q1 Retrospective');

    // Also verify SVG batch ZIP export in headless Node
    const svgExporter = codecRegistry.getExporter('svg')!;
    const svgArchive = await exportAllSheetsAsZip(wb, {
      exporter: svgExporter,
      docTitle: 'SvgBundle'
    });
    const svgZip = await JSZip.loadAsync(svgArchive.bytes);
    const svg1 = await svgZip.file('01-Overview - Q1.svg')?.async('string');
    expect(svg1).toContain('<svg');
    expect(svg1).toContain('Product Roadmap v1.0');
  });
});
