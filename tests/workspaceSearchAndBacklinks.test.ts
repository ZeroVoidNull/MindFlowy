import { afterEach, describe, expect, it, vi } from 'vitest';
import { codecRegistry } from '../src/core/io/codecRegistry';
import { exportToFreeMindMM } from '../src/core/io/freemindIO';
import { exportToJsonCanvas } from '../src/core/io/jsonCanvasIO';
import { exportToMarkdown } from '../src/core/io/markdownIO';
import { exportToOPML } from '../src/core/io/opmlIO';
import { exportToXMind } from '../src/core/io/xmindExporter';
import {
  collectTopicBacklinks,
  parseTopicLinkRef
} from '../src/core/model/backlinks';
import { createDefaultSheet, createEmptyWorkbook, createTopic } from '../src/core/model/factory';
import { findTopicWithParent } from '../src/core/model/treeUtils';
import type { Topic, Workbook } from '../src/core/model/types';
import {
  extractDocSearchIndex,
  resolveSearchHitTarget,
  searchWorkspaceIndex
} from '../src/core/model/workspaceSearch';
import { getPlatformAdapter } from '../src/platform';
import type { OpenedFileResult, WorkspaceEntry } from '../src/platform/adapter';
import { useWorkbookStore } from '../src/store/useWorkbookStore';
import { useWorkspaceStore } from '../src/store/useWorkspaceStore';

function buildFixtureWorkbook(
  id: string,
  sheetTitle: string,
  rootTitle: string,
  children: Topic[]
): Workbook {
  const sheet = createDefaultSheet(sheetTitle);
  sheet.id = `${id}_sheet_1`;
  sheet.rootTopic = {
    ...createTopic(rootTitle),
    id: `${id}_root`,
    children: { attached: children }
  };
  const wb = createEmptyWorkbook(rootTitle);
  wb.id = id;
  wb.activeSheetId = sheet.id;
  wb.sheets = [sheet];
  return wb;
}

describe('Workspace Full-Text Search Engine (src/core/model/workspaceSearch.ts)', () => {
  it('ranks matches strictly by relevance: exact title > title substring > label > callout > notes', () => {
    const tExact: Topic = {
      ...createTopic('Architecture'),
      id: 't_exact'
    };
    const tSub: Topic = {
      ...createTopic('Cloud Architecture Overview'),
      id: 't_sub'
    };
    const tLabel: Topic = {
      ...createTopic('Service Layer'),
      id: 't_label',
      labels: ['architecture', 'backend']
    };
    const tCallout: Topic = {
      ...createTopic('Data Pipeline'),
      id: 't_callout',
      callout: { id: 'cal_1', title: 'Review architecture diagram' }
    };
    const tNotes: Topic = {
      ...createTopic('Deployment Checklist'),
      id: 't_notes',
      notes: {
        plain: 'Confirm the production architecture meets regional redundancy targets.'
      }
    };

    const wb = buildFixtureWorkbook('wb_rank', 'System', 'Engineering', [
      tNotes,
      tCallout,
      tLabel,
      tSub,
      tExact
    ]);
    const entry = extractDocSearchIndex(wb, {
      filePath: '/ws/engineering.mm',
      relPath: 'engineering.mm',
      docTitle: 'Engineering',
      updatedAt: '2026-01-01T00:00:00.000Z'
    });

    const hits = searchWorkspaceIndex([entry], 'architecture');
    expect(hits.map((h) => h.topicId)).toEqual([
      't_exact',
      't_sub',
      't_label',
      't_callout',
      't_notes'
    ]);
    expect(hits.map((h) => h.matchedField)).toEqual([
      'title',
      'title',
      'label',
      'callout',
      'notes'
    ]);
    for (let i = 1; i < hits.length; i++) {
      expect(hits[i - 1].score).toBeGreaterThan(hits[i].score);
    }
  });

  it('supports case-insensitive multi-token search across different fields and extracts concise note snippets', () => {
    const longPrefix = 'A'.repeat(90);
    const longSuffix = 'Z'.repeat(90);
    const tAuth: Topic = {
      ...createTopic('Auth Gateway'),
      id: 't_auth',
      labels: ['Security'],
      notes: {
        plain: `${longPrefix} Implements OAuth2 PKCE token exchange with automatic refresh rotation. ${longSuffix}`
      }
    };
    const tOnlyAuth: Topic = {
      ...createTopic('Auth UI'),
      id: 't_only_auth',
      notes: { plain: 'Simple username and password form.' }
    };

    const wb = buildFixtureWorkbook('wb_multi', 'Security', 'Platform', [tAuth, tOnlyAuth]);
    const entry = extractDocSearchIndex(wb, {
      filePath: '/ws/security.mm',
      relPath: 'security.mm',
      docTitle: 'Security',
      updatedAt: '2026-02-01T00:00:00.000Z'
    });

    // Multi-token AND query: "AUTH" in title + "pkce" in notes
    const multiHits = searchWorkspaceIndex([entry], '  AUTH   pkce  ', { snippetRadius: 24 });
    expect(multiHits).toHaveLength(1);
    expect(multiHits[0].topicId).toBe('t_auth');
    expect(multiHits[0].matchedField).toBe('title');
    expect(multiHits[0].matchedFields).toEqual(['title', 'notes']);
    expect(multiHits[0].snippet.toLowerCase()).toContain('pkce');
    expect(multiHits[0].snippet.startsWith('…')).toBe(true);
    expect(multiHits[0].snippet.endsWith('…')).toBe(true);
    expect(multiHits[0].snippet.length).toBeLessThan(120);

    // Notes-only match extracts snippet centered around matched phrase
    const noteHits = searchWorkspaceIndex([entry], 'token exchange', { snippetRadius: 20 });
    expect(noteHits).toHaveLength(1);
    expect(noteHits[0].matchedField).toBe('notes');
    expect(noteHits[0].snippet).toContain('token exchange');
    expect(noteHits[0].snippet.startsWith('…')).toBe(true);
    expect(noteHits[0].snippet.endsWith('…')).toBe(true);

    // Empty / whitespace query yields no hits
    expect(searchWorkspaceIndex([entry], '   ')).toEqual([]);
  });

  it('searches across multiple workbooks, multiple sheets, detached/summary nodes, and preserves breadcrumbs', () => {
    const deepLeaf: Topic = {
      ...createTopic('PostgreSQL Failover'),
      id: 'leaf_pg',
      labels: ['database']
    };
    const branch: Topic = {
      ...createTopic('Storage'),
      id: 'branch_storage',
      children: { attached: [deepLeaf] }
    };
    const detachedNode: Topic = {
      ...createTopic('Floating PostgreSQL Note'),
      id: 'detached_pg'
    };
    const summaryNode: Topic = {
      ...createTopic('PostgreSQL Summary'),
      id: 'summary_pg'
    };

    const wb1 = buildFixtureWorkbook('wb1', 'Infra Sheet', 'Infrastructure', [branch]);
    wb1.sheets[0].rootTopic.children.detached = [detachedNode];
    wb1.sheets[0].rootTopic.children.summary = [summaryNode];

    const wb2 = buildFixtureWorkbook('wb2', 'Runbook Sheet', 'Operations', [
      {
        ...createTopic('Incident Response'),
        id: 'ops_inc',
        notes: { plain: 'Run PostgreSQL failover procedure during primary outage.' }
      }
    ]);

    const entries = [
      extractDocSearchIndex(wb1, {
        filePath: '/ws/infra.mm',
        relPath: 'infra/infra.mm',
        docTitle: 'Infrastructure',
        updatedAt: '2026-03-01T00:00:00Z'
      }),
      extractDocSearchIndex(wb2, {
        filePath: '/ws/ops.mm',
        relPath: 'ops/ops.mm',
        docTitle: 'Operations',
        updatedAt: '2026-03-02T00:00:00Z'
      })
    ];

    const hits = searchWorkspaceIndex(entries, 'postgresql');
    expect(hits).toHaveLength(4);
    expect(new Set(hits.map((h) => h.filePath))).toEqual(new Set(['/ws/infra.mm', '/ws/ops.mm']));

    const leafHit = hits.find((h) => h.topicId === 'leaf_pg');
    expect(leafHit?.breadcrumb).toEqual(['Infrastructure', 'Storage']);
    expect(leafHit?.sheetId).toBe('wb1_sheet_1');

    // Respects limit option
    expect(searchWorkspaceIndex(entries, 'postgresql', { limit: 2 })).toHaveLength(2);
  });

  it('guards against cyclic topic graphs during index extraction', () => {
    const wb = buildFixtureWorkbook('wb_cycle', 'Sheet 1', 'Root', []);
    const child = createTopic('Cycle Child');
    child.id = 'cycle_child';
    wb.sheets[0].rootTopic.children.attached.push(child);
    // Artificially introduce a cycle
    child.children.attached.push(wb.sheets[0].rootTopic);

    const entry = extractDocSearchIndex(wb, { filePath: '/ws/cycle.mm' });
    expect(entry.nodes.map((n) => n.topicId)).toEqual(['wb_cycle_root', 'cycle_child']);
  });

  it('resolves cross-document search hits after re-importing .md and .opml with non-persistent random IDs', async () => {
    // Markdown with duplicate leaf titles under different branches to verify breadcrumb disambiguation
    const mdSource = [
      '# Quarterly Plan',
      '## Q1',
      '### Auth',
      '## Q2',
      '### Auth',
      '#### Token Rotation'
    ].join('\n');

    const indexedMdWb = await codecRegistry.importFile(mdSource, 'plan.md');
    const mdEntry = extractDocSearchIndex(indexedMdWb, {
      filePath: 'plan.md',
      relPath: 'plan.md',
      docTitle: 'plan',
      updatedAt: '2026-04-01T00:00:00Z'
    });
    const q2AuthHit = searchWorkspaceIndex([mdEntry], 'Auth').find(
      (h) => h.breadcrumb.includes('Q2')
    );
    expect(q2AuthHit).toBeDefined();

    // Simulate opening plan.md later (markdownIO generates brand new random sheet & topic IDs)
    const reopenedMdWb = await codecRegistry.importFile(mdSource, 'plan.md');
    expect(findTopicWithParent(reopenedMdWb.sheets[0].rootTopic, q2AuthHit!.topicId)).toBeNull();

    const resolvedMd = resolveSearchHitTarget(reopenedMdWb, q2AuthHit!);
    expect(resolvedMd).not.toBeNull();
    const resolvedMdNode = findTopicWithParent(reopenedMdWb.sheets[0].rootTopic, resolvedMd!.topicId);
    expect(resolvedMdNode?.topic.title).toBe('Auth');
    expect(resolvedMdNode?.parent?.title).toBe('Q2');

    // OPML roundtrip with fresh random IDs on re-import
    const opmlFixture = buildFixtureWorkbook('opml_reopen', 'Book', 'Book Outline', [
      {
        ...createTopic('Part II'),
        id: 'orig_part2',
        children: {
          attached: [{ ...createTopic('Concurrency Chapter'), id: 'orig_chap' }]
        }
      }
    ]);
    const opmlText = exportToOPML(opmlFixture, opmlFixture.sheets[0]);
    const indexedOpmlWb = await codecRegistry.importFile(opmlText, 'book.opml');
    const opmlEntry = extractDocSearchIndex(indexedOpmlWb, {
      filePath: 'book.opml',
      relPath: 'book.opml',
      docTitle: 'book',
      updatedAt: '2026-04-01T00:00:00Z'
    });
    const opmlHit = searchWorkspaceIndex([opmlEntry], 'Concurrency Chapter')[0];
    expect(opmlHit).toBeDefined();

    const reopenedOpmlWb = await codecRegistry.importFile(opmlText, 'book.opml');
    expect(findTopicWithParent(reopenedOpmlWb.sheets[0].rootTopic, opmlHit.topicId)).toBeNull();

    const resolvedOpml = resolveSearchHitTarget(reopenedOpmlWb, opmlHit);
    expect(resolvedOpml).not.toBeNull();
    const resolvedOpmlNode = findTopicWithParent(
      reopenedOpmlWb.sheets[0].rootTopic,
      resolvedOpml!.topicId
    );
    expect(resolvedOpmlNode?.topic.title).toBe('Concurrency Chapter');
    expect(resolvedOpmlNode?.parent?.title).toBe('Part II');
  });
});

describe('Backlinks Finder & Topic Link Navigation (src/core/model/backlinks.ts)', () => {
  it('parses bare, sheet#topic, sheet::topic, and xmind:#topic link formats cleanly', () => {
    expect(parseTopicLinkRef('t_100')).toEqual({ topicId: 't_100' });
    expect(parseTopicLinkRef('s1#t_100')).toEqual({ sheetId: 's1', topicId: 't_100' });
    expect(parseTopicLinkRef('s1::t_100')).toEqual({ sheetId: 's1', topicId: 't_100' });
    expect(parseTopicLinkRef('xmind:#t_100')).toEqual({ topicId: 't_100' });
    expect(parseTopicLinkRef('XMIND:#s2#t_100')).toEqual({ sheetId: 's2', topicId: 't_100' });
    expect(parseTopicLinkRef('#t_100')).toEqual({ topicId: 't_100' });
    expect(parseTopicLinkRef('')).toBeNull();
    expect(parseTopicLinkRef('xmind:#')).toBeNull();
  });

  it('discovers cross-sheet backlinks across all supported link forms and builds accurate breadcrumbs', () => {
    const target: Topic = {
      ...createTopic('Design System'),
      id: 't_target',
      // Self-link must be ignored!
      topicLinkId: 'sheet_a#t_target'
    };
    const sameSheetLinker: Topic = {
      ...createTopic('Button Specs'),
      id: 't_same_sheet',
      topicLinkId: 't_target'
    };
    const sheetA = createDefaultSheet('Architecture');
    sheetA.id = 'sheet_a';
    sheetA.rootTopic = {
      ...createTopic('App Root'),
      id: 'root_a',
      children: { attached: [target, sameSheetLinker] }
    };

    const crossColonLinker: Topic = {
      ...createTopic('Q2 UI Refresh'),
      id: 't_colon',
      topicLinkId: 'sheet_a::t_target'
    };
    const crossXmindLinker: Topic = {
      ...createTopic('Mobile Parity'),
      id: 't_xmind',
      topicLinkId: 'xmind:#t_target'
    };
    const crossHashLinker: Topic = {
      ...createTopic('Accessibility Audit'),
      id: 't_hash',
      topicLinkId: 'sheet_a#t_target'
    };
    const parentMilestone: Topic = {
      ...createTopic('Milestones'),
      id: 't_milestones',
      children: { attached: [crossColonLinker, crossXmindLinker] }
    };
    const sheetB = createDefaultSheet('Roadmap');
    sheetB.id = 'sheet_b';
    sheetB.rootTopic = {
      ...createTopic('2026 Plan'),
      id: 'root_b',
      children: {
        attached: [parentMilestone],
        detached: [crossHashLinker]
      }
    };

    const wb = createEmptyWorkbook('MultiSheet');
    wb.activeSheetId = sheetA.id;
    wb.sheets = [sheetA, sheetB];

    const backlinks = collectTopicBacklinks(wb, 't_target');
    expect(backlinks).toHaveLength(4);

    // Self-link excluded
    expect(backlinks.some((b) => b.sourceTopicId === 't_target')).toBe(false);

    const byId = new Map(backlinks.map((b) => [b.sourceTopicId, b]));
    expect(byId.get('t_same_sheet')).toEqual({
      sourceSheetId: 'sheet_a',
      sourceSheetTitle: 'Architecture',
      sourceTopicId: 't_same_sheet',
      sourceTitle: 'Button Specs',
      breadcrumb: ['App Root']
    });
    expect(byId.get('t_colon')).toEqual({
      sourceSheetId: 'sheet_b',
      sourceSheetTitle: 'Roadmap',
      sourceTopicId: 't_colon',
      sourceTitle: 'Q2 UI Refresh',
      breadcrumb: ['2026 Plan', 'Milestones']
    });
    expect(byId.get('t_xmind')?.sourceSheetId).toBe('sheet_b');
    expect(byId.get('t_hash')?.breadcrumb).toEqual(['2026 Plan']);

    // Verify navigateToTopicLink in useWorkbookStore handles ::, xmind:#, #, and bare formats
    useWorkbookStore.getState().loadWorkbook(wb, 'MultiSheet');
    expect(useWorkbookStore.getState().navigateToTopicLink('sheet_b::t_colon')).toBe(true);
    expect(useWorkbookStore.getState().workbook.activeSheetId).toBe('sheet_b');
    expect(useWorkbookStore.getState().selectedTopicIds).toEqual(['t_colon']);

    expect(useWorkbookStore.getState().navigateToTopicLink('xmind:#t_target')).toBe(true);
    expect(useWorkbookStore.getState().workbook.activeSheetId).toBe('sheet_a');
    expect(useWorkbookStore.getState().selectedTopicIds).toEqual(['t_target']);
  });

  it('survives cyclic topic trees without infinite recursion or duplicate backlinks', () => {
    const target: Topic = { ...createTopic('Target'), id: 't_tgt' };
    const source: Topic = {
      ...createTopic('Source'),
      id: 't_src',
      topicLinkId: 't_tgt'
    };
    const wb = buildFixtureWorkbook('wb_bl_cycle', 'Main', 'Root', [target, source]);
    // Introduce cycle back to root
    source.children.attached.push(wb.sheets[0].rootTopic);

    const backlinks = collectTopicBacklinks(wb, 't_tgt');
    expect(backlinks).toHaveLength(1);
    expect(backlinks[0].sourceTopicId).toBe('t_src');
  });
});

describe('Lazy Cached Workspace Search Index (useWorkspaceStore.ensureSearchIndex)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useWorkspaceStore.getState().invalidateSearchIndex();
    useWorkspaceStore.setState({
      entries: [],
      docSearchIndex: {},
      indexingSearch: false
    });
  });

  it('incrementally indexes supported formats, caches unchanged files, invalidates on updatedAt change, and tolerates corrupt/encrypted files', async () => {
    const wbMm = buildFixtureWorkbook('mm_doc', 'Roadmap', 'Product Roadmap', [
      { ...createTopic('Search Engine'), id: 'mm_t1', labels: ['v1.2'] }
    ]);
    const wbMd = buildFixtureWorkbook('md_doc', 'Notes', 'Meeting Notes', [
      { ...createTopic('Backlinks Design'), id: 'md_t1' }
    ]);
    const wbOpml = buildFixtureWorkbook('opml_doc', 'Outline', 'Book Outline', [
      { ...createTopic('Chapter One'), id: 'opml_t1' }
    ]);
    const wbCanvas = buildFixtureWorkbook('canvas_doc', 'Canvas', 'System Canvas', [
      { ...createTopic('API Gateway'), id: 'canvas_t1' }
    ]);
    const wbXmind = buildFixtureWorkbook('xmind_doc', 'XMind Sheet', 'Strategy Map', [
      { ...createTopic('Quarterly OKRs'), id: 'xmind_t1' }
    ]);

    const enc = new TextEncoder();
    const fileStore = new Map<string, Uint8Array>([
      ['roadmap.mm', enc.encode(exportToFreeMindMM(wbMm))],
      ['notes.md', enc.encode(exportToMarkdown(wbMd))],
      ['outline.opml', enc.encode(exportToOPML(wbOpml, wbOpml.sheets[0]))],
      ['system.canvas', enc.encode(exportToJsonCanvas(wbCanvas, wbCanvas.sheets[0]))],
      ['strategy.xmind', await exportToXMind(wbXmind)],
      [
        'secret.mm',
        enc.encode(
          JSON.stringify({
            format: 'mindflowy-encrypted-v1',
            alg: 'AES-256-GCM',
            kdf: 'PBKDF2-SHA256',
            iterations: 120000,
            salt: 'AA==',
            iv: 'AA==',
            ciphertext: 'AA=='
          })
        )
      ],
      ['corrupt.xmind', new Uint8Array([0x01, 0x02, 0x03, 0x04])]
    ]);

    const readCounts = new Map<string, number>();
    const adapter = getPlatformAdapter();
    vi.spyOn(adapter, 'readWorkspaceFile').mockImplementation(
      async (targetPath: string): Promise<OpenedFileResult> => {
        readCounts.set(targetPath, (readCounts.get(targetPath) || 0) + 1);
        const data = fileStore.get(targetPath);
        if (!data) throw new Error(`Missing file: ${targetPath}`);
        return {
          fileName: targetPath.split('/').pop() || targetPath,
          filePath: targetPath,
          data
        };
      }
    );

    const makeEntry = (
      name: string,
      ext: string,
      updatedAt: string,
      kind: 'file' | 'directory' = 'file'
    ): WorkspaceEntry => ({
      path: name,
      relPath: name,
      name,
      kind,
      ext,
      size: 100,
      updatedAt
    });

    const initialEntries: WorkspaceEntry[] = [
      makeEntry('folder', '', '2026-01-01T00:00:00Z', 'directory'),
      makeEntry('logo.png', '.png', '2026-01-01T00:00:00Z'),
      makeEntry('locked.mfenc', '.mfenc', '2026-01-01T00:00:00Z'),
      makeEntry('roadmap.mm', '.mm', '2026-01-01T10:00:00Z'),
      makeEntry('notes.md', '.md', '2026-01-01T10:00:00Z'),
      makeEntry('outline.opml', '.opml', '2026-01-01T10:00:00Z'),
      makeEntry('system.canvas', '.canvas', '2026-01-01T10:00:00Z'),
      makeEntry('strategy.xmind', '.xmind', '2026-01-01T10:00:00Z'),
      makeEntry('secret.mm', '.mm', '2026-01-01T10:00:00Z'),
      makeEntry('corrupt.xmind', '.xmind', '2026-01-01T10:00:00Z')
    ];

    useWorkspaceStore.setState({ entries: initialEntries, docSearchIndex: {} });

    // 1st run: indexes all 5 valid supported files; skips dir, .png, .mfenc, encrypted .mm, corrupt .xmind
    const firstResult = await useWorkspaceStore.getState().ensureSearchIndex();
    expect(useWorkspaceStore.getState().indexingSearch).toBe(false);
    expect(firstResult).toHaveLength(5);
    expect(readCounts.get('roadmap.mm')).toBe(1);
    expect(readCounts.get('notes.md')).toBe(1);
    expect(readCounts.get('outline.opml')).toBe(1);
    expect(readCounts.get('system.canvas')).toBe(1);
    expect(readCounts.get('strategy.xmind')).toBe(1);
    expect(readCounts.get('logo.png')).toBeUndefined();
    expect(readCounts.get('locked.mfenc')).toBeUndefined();

    // Cross-format search works across the indexed entries
    expect(searchWorkspaceIndex(firstResult, 'Search Engine')[0]?.filePath).toBe('roadmap.mm');
    expect(searchWorkspaceIndex(firstResult, 'Backlinks Design')[0]?.filePath).toBe('notes.md');
    expect(searchWorkspaceIndex(firstResult, 'Chapter One')[0]?.filePath).toBe('outline.opml');
    expect(searchWorkspaceIndex(firstResult, 'API Gateway')[0]?.filePath).toBe('system.canvas');
    expect(searchWorkspaceIndex(firstResult, 'Quarterly OKRs')[0]?.filePath).toBe('strategy.xmind');

    // 2nd run with the EXACT same entries (keeping secret.mm & corrupt.xmind in workspace!):
    // ZERO additional file reads for BOTH valid cached files AND skipped encrypted/corrupt files
    const cachedResult = await useWorkspaceStore.getState().ensureSearchIndex();
    expect(cachedResult).toHaveLength(5);
    expect(readCounts.get('roadmap.mm')).toBe(1);
    expect(readCounts.get('notes.md')).toBe(1);
    expect(readCounts.get('secret.mm')).toBe(1);
    expect(readCounts.get('corrupt.xmind')).toBe(1);

    // 3rd run: update roadmap.mm content + updatedAt, repair corrupt.xmind with new updatedAt, and delete notes.md
    const wbMmUpdated = buildFixtureWorkbook('mm_doc', 'Roadmap', 'Product Roadmap', [
      { ...createTopic('Federated Search V2'), id: 'mm_t2' }
    ]);
    const wbRepaired = buildFixtureWorkbook('repaired_doc', 'Fixed', 'Recovered Map', [
      { ...createTopic('Recovered Topic'), id: 'rep_t1' }
    ]);
    fileStore.set('roadmap.mm', enc.encode(exportToFreeMindMM(wbMmUpdated)));
    fileStore.set('corrupt.xmind', await exportToXMind(wbRepaired));
    useWorkspaceStore.setState({
      entries: initialEntries
        .filter((e) => e.path !== 'notes.md')
        .map((e) => {
          if (e.path === 'roadmap.mm') return { ...e, updatedAt: '2026-01-02T12:00:00Z' };
          if (e.path === 'corrupt.xmind') return { ...e, updatedAt: '2026-01-02T12:05:00Z' };
          return e;
        })
    });

    const updatedResult = await useWorkspaceStore.getState().ensureSearchIndex();
    expect(updatedResult).toHaveLength(5);
    // Only modified files were re-read; untouched valid & skipped files stayed cached
    expect(readCounts.get('roadmap.mm')).toBe(2);
    expect(readCounts.get('corrupt.xmind')).toBe(2);
    expect(readCounts.get('secret.mm')).toBe(1);
    expect(readCounts.get('outline.opml')).toBe(1);
    expect(readCounts.get('system.canvas')).toBe(1);
    expect(readCounts.get('strategy.xmind')).toBe(1);

    // New content & repaired file are searchable; deleted file is pruned
    expect(searchWorkspaceIndex(updatedResult, 'Federated Search')).toHaveLength(1);
    expect(searchWorkspaceIndex(updatedResult, 'Recovered Topic')).toHaveLength(1);
    expect(searchWorkspaceIndex(updatedResult, 'Backlinks Design')).toHaveLength(0);
  });

  it('prevents a stale in-flight indexing run from overwriting a cleared index', async () => {
    const enc = new TextEncoder();
    const wb = buildFixtureWorkbook('stale_doc', 'Sheet', 'Stale Doc', [
      { ...createTopic('Stale Topic'), id: 't_stale' }
    ]);
    const payload = enc.encode(exportToMarkdown(wb));

    let resolveRead!: () => void;
    const gate = new Promise<void>((r) => {
      resolveRead = r;
    });

    const adapter = getPlatformAdapter();
    vi.spyOn(adapter, 'readWorkspaceFile').mockImplementation(
      async (targetPath: string): Promise<OpenedFileResult> => {
        await gate;
        return { fileName: targetPath, filePath: targetPath, data: payload };
      }
    );

    useWorkspaceStore.setState({
      entries: [
        {
          path: 'stale.md',
          relPath: 'stale.md',
          name: 'stale.md',
          kind: 'file',
          ext: '.md',
          size: 40,
          updatedAt: '2026-04-01T00:00:00Z'
        }
      ],
      docSearchIndex: {}
    });

    const runPromise = useWorkspaceStore.getState().ensureSearchIndex();
    // Simulate workspace switch / invalidation while the earlier scan is still in flight
    useWorkspaceStore.getState().invalidateSearchIndex();
    useWorkspaceStore.setState({ entries: [] });
    resolveRead();

    await runPromise;
    expect(Object.keys(useWorkspaceStore.getState().docSearchIndex)).toHaveLength(0);
    expect(useWorkspaceStore.getState().indexingSearch).toBe(false);
  });

  it('caps indexing concurrency safely across many workspace files', async () => {
    const enc = new TextEncoder();
    const entries: WorkspaceEntry[] = [];
    const payloads = new Map<string, Uint8Array>();

    for (let i = 0; i < 10; i++) {
      const path = `doc-${i}.md`;
      const wb = buildFixtureWorkbook(`wb_${i}`, 'Sheet', `Doc ${i}`, [
        { ...createTopic(`Topic ${i}`), id: `t_${i}` }
      ]);
      payloads.set(path, enc.encode(exportToMarkdown(wb)));
      entries.push({
        path,
        relPath: path,
        name: path,
        kind: 'file',
        ext: '.md',
        size: 50,
        updatedAt: '2026-04-01T00:00:00Z'
      });
    }

    let inFlight = 0;
    let peakConcurrency = 0;
    const adapter = getPlatformAdapter();
    vi.spyOn(adapter, 'readWorkspaceFile').mockImplementation(
      async (targetPath: string): Promise<OpenedFileResult> => {
        inFlight += 1;
        peakConcurrency = Math.max(peakConcurrency, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 10));
        inFlight -= 1;
        return {
          fileName: targetPath,
          filePath: targetPath,
          data: payloads.get(targetPath)!
        };
      }
    );

    useWorkspaceStore.setState({ entries, docSearchIndex: {} });
    const indexed = await useWorkspaceStore.getState().ensureSearchIndex();
    expect(indexed).toHaveLength(10);
    expect(peakConcurrency).toBeGreaterThan(1);
    expect(peakConcurrency).toBeLessThanOrEqual(4);
  });
});
