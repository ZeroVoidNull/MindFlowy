import { beforeEach, describe, expect, it } from 'vitest';
import { getLocalizedExporterMeta } from '../src/core/i18n';
import { codecRegistry } from '../src/core/io/codecRegistry';
import {
  exportToJsonCanvas,
  importFromJsonCanvas,
  isJsonCanvasText,
  type JsonCanvasDocument,
  type JsonCanvasGroupNode,
  type JsonCanvasLinkNode,
  type JsonCanvasTextNode
} from '../src/core/io/jsonCanvasIO';
import {
  createDefaultSheet,
  createEmptyWorkbook,
  createTopic
} from '../src/core/model/factory';
import { findTopicWithParent } from '../src/core/model/treeUtils';
import {
  buildPitchSlides,
  formatPitchTimer,
  stepPitchPresentation,
  type PitchPresentationState
} from '../src/core/pitch/slideBuilder';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../src/store/useWorkbookStore';

describe('Pitch Mode Pro', () => {
  beforeEach(() => {
    const wb = createEmptyWorkbook('Pitch Pro Map');
    useWorkbookStore.getState().loadWorkbook(wb, 'Pitch Pro Map');
  });

  it('filters pitchHidden branches and their entire subtrees from slides and overview', () => {
    const sheet = createDefaultSheet('Launch Deck');
    sheet.rootTopic.title = 'Product Launch';

    const visibleGrand = createTopic('Metric A');
    const visibleChild = createTopic('Visible Child', {
      children: { attached: [visibleGrand] }
    });
    const hiddenChildGrand = createTopic('Secret Sub-metric');
    const hiddenChild = createTopic('Internal Draft', {
      extensions: { pitchHidden: true },
      children: { attached: [hiddenChildGrand] }
    });
    const branchA = createTopic('Go-To-Market', {
      children: { attached: [visibleChild, hiddenChild] }
    });

    const hiddenBranchGrand = createTopic('Hidden Detail');
    const hiddenBranch = createTopic('Scratchpad', {
      extensions: { pitchHidden: true },
      children: { attached: [hiddenBranchGrand] }
    });

    const branchC = createTopic('Roadmap', {
      children: { attached: [createTopic('Q1'), createTopic('Q2')] }
    });

    const hiddenDetached = createTopic('Floating Draft', {
      extensions: { pitchHidden: true }
    });
    const visibleDetached = createTopic('Appendix Note');

    sheet.rootTopic.children.attached = [branchA, hiddenBranch, branchC];
    sheet.rootTopic.children.detached = [hiddenDetached, visibleDetached];

    const slides = buildPitchSlides(sheet);

    // Overview only includes visible primary branches
    const overview = slides.find((s) => s.kind === 'overview');
    expect(overview).toBeDefined();
    expect(overview?.items.map((i) => i.title)).toEqual(['Go-To-Market', 'Roadmap']);
    expect(overview?.focusTopicIds).not.toContain(hiddenBranch.id);

    // Hidden branch and its descendants generate no slides
    expect(slides.some((s) => s.topicId === hiddenBranch.id)).toBe(false);
    expect(slides.some((s) => s.topicId === hiddenBranchGrand.id)).toBe(false);
    expect(slides.some((s) => s.topicId === hiddenChild.id)).toBe(false);
    expect(slides.some((s) => s.topicId === hiddenDetached.id)).toBe(false);

    // Visible parent slide omits hidden child from items and focusTopicIds
    const branchASlide = slides.find((s) => s.topicId === branchA.id);
    expect(branchASlide?.items.map((i) => i.title)).toEqual(['Visible Child']);
    expect(branchASlide?.focusTopicIds).toEqual([branchA.id, visibleChild.id, visibleGrand.id]);
    expect(branchASlide?.focusTopicIds).not.toContain(hiddenChild.id);

    // Visible detached topic is still included
    expect(slides.some((s) => s.topicId === visibleDetached.id)).toBe(true);

    // includeHidden: true restores skipped branches
    const allSlides = buildPitchSlides(sheet, { includeHidden: true });
    expect(allSlides.some((s) => s.topicId === hiddenBranch.id)).toBe(true);
    expect(allSlides.some((s) => s.topicId === hiddenChild.id)).toBe(true);
    expect(allSlides.some((s) => s.topicId === hiddenDetached.id)).toBe(true);

    // Root cover slide is never hidden even if rootTopic carries pitchHidden: true
    sheet.rootTopic.extensions = { pitchHidden: true };
    const rootFlagSlides = buildPitchSlides(sheet);
    expect(rootFlagSlides[0].kind).toBe('cover');
    expect(rootFlagSlides[0].topicId).toBe(sheet.rootTopic.id);
  });

  it('toggles topic pitchHidden via useWorkbookStore with undo/redo and ignores root topic', () => {
    const store = useWorkbookStore.getState();
    const sheet = getActiveSheetFromWorkbook(store.workbook);
    const rootId = sheet.rootTopic.id;
    const branchId = sheet.rootTopic.children.attached[0].id;

    // Root cannot be hidden
    expect(store.toggleTopicPitchHidden(rootId)).toBe(false);
    expect(
      getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.extensions
        ?.pitchHidden
    ).toBeUndefined();

    // Hide non-root branch
    expect(useWorkbookStore.getState().toggleTopicPitchHidden(branchId)).toBe(true);
    let updatedSheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    expect(findTopicWithParent(updatedSheet.rootTopic, branchId)?.topic.extensions?.pitchHidden).toBe(
      true
    );
    expect(buildPitchSlides(updatedSheet).some((s) => s.topicId === branchId)).toBe(false);

    // Undo restores visibility
    useWorkbookStore.getState().undo();
    updatedSheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    expect(
      findTopicWithParent(updatedSheet.rootTopic, branchId)?.topic.extensions?.pitchHidden
    ).toBeUndefined();

    // Redo re-hides and toggling again cleans up pitchHidden
    useWorkbookStore.getState().redo();
    expect(useWorkbookStore.getState().toggleTopicPitchHidden(branchId)).toBe(false);
    updatedSheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    expect(
      findTopicWithParent(updatedSheet.rootTopic, branchId)?.topic.extensions?.pitchHidden
    ).toBeUndefined();
  });

  it('steps forward and backward cleanly with progressive reveal enabled and disabled', () => {
    const sheet = createDefaultSheet('Progressive Deck');
    sheet.rootTopic.title = 'Demo';
    sheet.rootTopic.children.attached = [
      createTopic('Section 1', {
        children: { attached: [createTopic('Point 1A'), createTopic('Point 1B')] }
      }),
      createTopic('Section 2')
    ];

    const slides = buildPitchSlides(sheet, { includeOverview: false });
    // Slides: [0: Cover (0 items), 1: Section 1 (2 items), 2: Section 2 (0 items)]
    expect(slides.map((s) => s.items.length)).toEqual([0, 2, 0]);

    let state: PitchPresentationState = {
      slideIndex: 0,
      progressiveReveal: true,
      revealedItemCount: 0
    };

    // Cover (0 items) -> advances directly to Section 1 with 0 items revealed
    state = stepPitchPresentation(state, slides, 'next');
    expect(state).toEqual({ slideIndex: 1, progressiveReveal: true, revealedItemCount: 0 });

    // Reveals item 1 then item 2
    state = stepPitchPresentation(state, slides, 'next');
    expect(state).toEqual({ slideIndex: 1, progressiveReveal: true, revealedItemCount: 1 });
    state = stepPitchPresentation(state, slides, 'next');
    expect(state).toEqual({ slideIndex: 1, progressiveReveal: true, revealedItemCount: 2 });

    // Next after all items revealed advances to Section 2
    state = stepPitchPresentation(state, slides, 'next');
    expect(state).toEqual({ slideIndex: 2, progressiveReveal: true, revealedItemCount: 0 });

    // Clamps at last slide
    state = stepPitchPresentation(state, slides, 'next');
    expect(state).toEqual({ slideIndex: 2, progressiveReveal: true, revealedItemCount: 0 });

    // Stepping backward lands on Section 1 with all 2 items revealed, then steps 2 -> 1 -> 0 -> Cover
    state = stepPitchPresentation(state, slides, 'prev');
    expect(state).toEqual({ slideIndex: 1, progressiveReveal: true, revealedItemCount: 2 });
    state = stepPitchPresentation(state, slides, 'prev');
    expect(state).toEqual({ slideIndex: 1, progressiveReveal: true, revealedItemCount: 1 });
    state = stepPitchPresentation(state, slides, 'prev');
    expect(state).toEqual({ slideIndex: 1, progressiveReveal: true, revealedItemCount: 0 });
    state = stepPitchPresentation(state, slides, 'prev');
    expect(state).toEqual({ slideIndex: 0, progressiveReveal: true, revealedItemCount: 0 });

    // Clamps at slide 0
    state = stepPitchPresentation(state, slides, 'prev');
    expect(state).toEqual({ slideIndex: 0, progressiveReveal: true, revealedItemCount: 0 });

    // Non-progressive mode jumps whole slides with full item count
    const nonProgNext = stepPitchPresentation(
      { slideIndex: 0, progressiveReveal: false, revealedItemCount: 0 },
      slides,
      'next'
    );
    expect(nonProgNext).toEqual({ slideIndex: 1, progressiveReveal: false, revealedItemCount: 2 });

    // Timer formatting helper
    expect(formatPitchTimer(0)).toBe('00:00');
    expect(formatPitchTimer(65)).toBe('01:05');
    expect(formatPitchTimer(3661)).toBe('61:01');
  });
});

describe('Obsidian JSON Canvas (.canvas) Bidirectional Codec', () => {
  it('exports valid JSON Canvas 1.0 schema with text/link nodes, group boundaries, tree edges, and relationships', () => {
    const wb = createEmptyWorkbook('Architecture');
    const sheet = wb.sheets[0];
    sheet.rootTopic.title = 'System Design';
    sheet.rootTopic.notes = { plain: 'High-level overview' };

    const apiNode = createTopic('API Gateway', {
      labels: ['core', 'backend'],
      style: { fill: '#2563eb' }
    });
    const docsLink = createTopic('https://jsoncanvas.org/spec/1.0/', {
      href: 'https://jsoncanvas.org/spec/1.0/'
    });
    const dbNode = createTopic('Storage', {
      href: 'https://example.com/db',
      notes: { plain: 'PostgreSQL cluster' }
    });

    sheet.rootTopic.children.attached = [apiNode, docsLink, dbNode];
    sheet.rootTopic.boundaries = [
      { id: 'bnd-services', range: [0, 1], title: 'Edge Layer', stroke: '#10b981' }
    ];
    sheet.relationships = [
      {
        id: 'rel-api-db',
        end1Id: apiNode.id,
        end2Id: dbNode.id,
        title: 'queries',
        stroke: '#f59e0b',
        end1Arrow: 'none',
        end2Arrow: 'arrow'
      }
    ];

    const rawJson = exportToJsonCanvas(wb, sheet);
    expect(isJsonCanvasText(rawJson)).toBe(true);

    const doc = JSON.parse(rawJson) as JsonCanvasDocument;
    expect(Array.isArray(doc.nodes)).toBe(true);
    expect(Array.isArray(doc.edges)).toBe(true);

    // Every node conforms to JSON Canvas 1.0 geometry & color constraints
    for (const node of doc.nodes) {
      expect(typeof node.id).toBe('string');
      expect(['text', 'file', 'link', 'group']).toContain(node.type);
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
      expect(node.width).toBeGreaterThan(0);
      expect(node.height).toBeGreaterThan(0);
      if (node.color !== undefined) {
        expect(node.color).toMatch(/^([1-6]|#[0-9a-f]{6})$/i);
      }
    }

    // Group node exported from boundary
    const groupNodes = doc.nodes.filter((n): n is JsonCanvasGroupNode => n.type === 'group');
    expect(groupNodes.length).toBeGreaterThanOrEqual(1);
    expect(groupNodes.some((g) => g.label === 'Edge Layer')).toBe(true);

    // Pure URL topic exported as `link` node
    const linkNode = doc.nodes.find((n): n is JsonCanvasLinkNode => n.id === docsLink.id);
    expect(linkNode?.type).toBe('link');
    expect(linkNode?.url).toBe('https://jsoncanvas.org/spec/1.0/');

    // Standard topic exported as `text` node with color
    const apiCanvasNode = doc.nodes.find((n): n is JsonCanvasTextNode => n.id === apiNode.id);
    expect(apiCanvasNode?.type).toBe('text');
    expect(apiCanvasNode?.text).toContain('API Gateway');
    expect(apiCanvasNode?.text).toContain('#core');
    expect(apiCanvasNode?.color).toBe('#2563eb');

    // Tree edges + freeform relationship edge are both present
    expect(
      doc.edges.some((e) => e.fromNode === sheet.rootTopic.id && e.toNode === apiNode.id)
    ).toBe(true);
    const relEdge = doc.edges.find(
      (e) => e.fromNode === apiNode.id && e.toNode === dbNode.id && e.label === 'queries'
    );
    expect(relEdge).toBeDefined();
    expect(relEdge?.color).toBe('#f59e0b');
  });

  it('safely imports cyclic, multi-root, and heterogeneous (.canvas) graphs without infinite loops', () => {
    const canvasPayload: JsonCanvasDocument = {
      nodes: [
        { id: 'n1', type: 'text', x: 0, y: 0, width: 200, height: 60, text: '# Alpha\n\nPrimary note', color: '1' },
        { id: 'n2', type: 'link', x: 260, y: 0, width: 200, height: 60, url: 'https://obsidian.md', color: '5' },
        { id: 'n3', type: 'file', x: 520, y: 0, width: 200, height: 60, file: 'notes/spec.md', subpath: '#v1', color: '#8b5cf6' },
        // Pure cycle disconnected from Alpha: c1 -> c2 -> c1
        { id: 'c1', type: 'text', x: 0, y: 240, width: 180, height: 60, text: 'Cycle Start' },
        { id: 'c2', type: 'text', x: 240, y: 240, width: 180, height: 60, text: 'Cycle End' },
        // Standalone group enclosing an orphan note
        { id: 'g1', type: 'group', x: 500, y: 200, width: 300, height: 200, label: 'References', color: '4' },
        { id: 'orphan', type: 'text', x: 540, y: 240, width: 180, height: 60, text: 'Loose Idea' }
      ],
      edges: [
        { id: 'e1', fromNode: 'n1', toNode: 'n2' },
        { id: 'e2', fromNode: 'n2', toNode: 'n3' },
        // Cross edge back to n1 creates a cycle in component 1
        { id: 'e-cycle-1', fromNode: 'n3', toNode: 'n1', label: 'loops back', color: '2' },
        // Pure cycle in component 2
        { id: 'e-c1', fromNode: 'c1', toNode: 'c2' },
        { id: 'e-c2', fromNode: 'c2', toNode: 'c1', label: 'feedback' }
      ]
    };

    const wb = importFromJsonCanvas(JSON.stringify(canvasPayload), 'research-board.canvas');
    expect(wb.sourceFormat).toBe('canvas');
    const sheet = wb.sheets[0];

    // Multi-root / disconnected graph synthesizes a clean root titled from fileName
    expect(sheet.rootTopic.title).toBe('research-board');
    const topTitles = sheet.rootTopic.children.attached.map((c) => c.title);
    expect(topTitles).toContain('Alpha');
    expect(topTitles).toContain('Cycle Start');
    expect(topTitles).toContain('References');

    // Text node preserves title, note, and preset color ("1" -> #ef4444)
    const alpha = findTopicWithParent(sheet.rootTopic, 'n1')?.topic;
    expect(alpha?.title).toBe('Alpha');
    expect(alpha?.notes?.plain).toBe('Primary note');
    expect(alpha?.style?.fill).toBe('#ef4444');

    // Link & File nodes mapped cleanly
    const linkTopic = findTopicWithParent(sheet.rootTopic, 'n2')?.topic;
    expect(linkTopic?.href).toBe('https://obsidian.md');
    const fileTopic = findTopicWithParent(sheet.rootTopic, 'n3')?.topic;
    expect(fileTopic?.title).toBe('spec#v1');
    expect(fileTopic?.notes?.plain).toBe('notes/spec.md#v1');
    expect(fileTopic?.style?.fill).toBe('#8b5cf6');

    // Group node contains the orphan card
    const groupTopic = findTopicWithParent(sheet.rootTopic, 'g1')?.topic;
    expect(groupTopic?.children.attached.map((c) => c.id)).toEqual(['orphan']);

    // Cycle edges are safely broken and preserved as sheet.relationships
    expect(sheet.relationships.some((r) => r.end1Id === 'n3' && r.end2Id === 'n1' && r.title === 'loops back')).toBe(true);
    expect(sheet.relationships.some((r) => r.end1Id === 'c2' && r.end2Id === 'c1' && r.title === 'feedback')).toBe(true);

    // Invalid JSON throws a clear error
    expect(() => importFromJsonCanvas('{bad json')).toThrow(/Invalid JSON Canvas/i);
  });

  it('round-trips a MindFlowy sheet through codecRegistry (.canvas) with high structural fidelity', async () => {
    const wb = createEmptyWorkbook('Knowledge Graph');
    const sheet = wb.sheets[0];
    sheet.title = 'Knowledge Graph';
    sheet.rootTopic.title = 'Knowledge Graph';
    sheet.rootTopic.structure = 'logic-right';

    const topicA = createTopic('Concept A', {
      notes: { plain: 'Detailed explanation of A' },
      labels: ['theory'],
      children: {
        attached: [createTopic('Subconcept A1')]
      }
    });
    const topicB = createTopic('Concept B', {
      href: 'https://example.com/concept-b'
    });
    const topicUrl = createTopic('https://jsoncanvas.org', {
      href: 'https://jsoncanvas.org'
    });

    sheet.rootTopic.children.attached = [topicA, topicB, topicUrl];
    sheet.rootTopic.boundaries = [
      { id: 'bnd-core', range: [0, 1], title: 'Core Concepts', stroke: '#3b82f6' }
    ];
    sheet.relationships = [
      {
        id: 'rel-a-b',
        end1Id: topicA.id,
        end2Id: topicB.id,
        title: 'depends on',
        stroke: '#ef4444'
      }
    ];

    // Registered in codecRegistry with localized metadata across all locales
    const exporter = codecRegistry.getExporter('canvas');
    expect(exporter).toBeDefined();
    expect(exporter?.ext).toBe('.canvas');
    expect(getLocalizedExporterMeta(exporter!, 'en').name).toContain('.canvas');
    expect(getLocalizedExporterMeta(exporter!, 'ja').name).toContain('.canvas');

    const exported = await exporter!.export(wb, sheet, {
      customMarkers: [],
      customGroups: []
    });
    expect(typeof exported).toBe('string');

    // Import via codecRegistry
    const reimported = await codecRegistry.importFile(
      new TextEncoder().encode(exported as string),
      'knowledge-graph.canvas'
    );
    const reSheet = reimported.sheets[0];

    expect(reSheet.rootTopic.title).toBe('Knowledge Graph');
    expect(reSheet.rootTopic.children.attached.map((c) => c.title)).toEqual([
      'Concept A',
      'Concept B',
      'https://jsoncanvas.org'
    ]);

    const reA = reSheet.rootTopic.children.attached[0];
    expect(reA.notes?.plain).toBe('Detailed explanation of A');
    expect(reA.labels).toEqual(['theory']);
    expect(reA.children.attached.map((c) => c.title)).toEqual(['Subconcept A1']);

    const reB = reSheet.rootTopic.children.attached[1];
    expect(reB.href).toBe('https://example.com/concept-b');

    const reUrl = reSheet.rootTopic.children.attached[2];
    expect(reUrl.href).toBe('https://jsoncanvas.org');

    // Boundary reconstructed from group node enclosing Concept A (+ subtree) and Concept B
    expect(reSheet.rootTopic.boundaries).toHaveLength(1);
    expect(reSheet.rootTopic.boundaries?.[0].title).toBe('Core Concepts');
    expect(reSheet.rootTopic.boundaries?.[0].range).toEqual([0, 1]);

    // Relationship preserved
    expect(reSheet.relationships).toHaveLength(1);
    expect(reSheet.relationships[0].title).toBe('depends on');
    expect(reSheet.relationships[0].end1Id).toBe(topicA.id);
    expect(reSheet.relationships[0].end2Id).toBe(topicB.id);
  });

  it('handles duplicate edge/node IDs, dangling edges, self-loops, empty canvases, and rejects non-Canvas JSON in isJsonCanvasText', () => {
    // Duplicate edge IDs: tree edge and cross/cycle edge share identical id "dup-edge"
    const dupCanvas = {
      nodes: [
        { id: 'root', type: 'text', x: 0, y: 0, width: 180, height: 60, text: 'Root' },
        { id: 'child', type: 'text', x: 240, y: 0, width: 180, height: 60, text: 'Child' },
        // Duplicate node ID gets deduplicated instead of overwriting
        { id: 'child', type: 'text', x: 240, y: 120, width: 180, height: 60, text: 'Child Copy' }
      ],
      edges: [
        { id: 'dup-edge', fromNode: 'root', toNode: 'child' },
        { id: 'dup-edge', fromNode: 'child', toNode: 'root', label: 'back-link' },
        // Self-loop and dangling-node edge should be safely ignored
        { id: 'self', fromNode: 'root', toNode: 'root' },
        { id: 'dangling', fromNode: 'root', toNode: 'missing-node' }
      ]
    };

    const wb = importFromJsonCanvas(JSON.stringify(dupCanvas), 'dup-test.canvas');
    const sheet = wb.sheets[0];
    // Both tree edge and duplicate-id back-link relationship are preserved
    expect(findTopicWithParent(sheet.rootTopic, 'child')).not.toBeNull();
    expect(sheet.relationships).toHaveLength(1);
    expect(sheet.relationships[0].end1Id).toBe('child');
    expect(sheet.relationships[0].end2Id).toBe('root');
    expect(sheet.relationships[0].title).toBe('back-link');

    // Empty {} canvas imports cleanly with synthesized root
    const emptyWb = importFromJsonCanvas('{}', 'empty.canvas');
    expect(emptyWb.sheets[0].rootTopic.title).toBe('empty');
    expect(emptyWb.sheets[0].rootTopic.children.attached).toHaveLength(0);

    // isJsonCanvasText negative & malformed cases
    expect(isJsonCanvasText('{}')).toBe(false);
    expect(isJsonCanvasText('{"nodes":"bad","edges":[]}')).toBe(false);
    expect(isJsonCanvasText('{"nodes":[],"edges":"bad"}')).toBe(false);
    expect(isJsonCanvasText('{"edges":[{"source":"a","target":"b"}]}')).toBe(false);
    expect(isJsonCanvasText('{"nodes":[{"id":"1","type":"text"}]}')).toBe(false);
    expect(isJsonCanvasText('not json')).toBe(false);
    // Valid minimal canvases return true
    expect(isJsonCanvasText('{"nodes":[],"edges":[]}')).toBe(true);
    expect(
      isJsonCanvasText(
        '{"nodes":[{"id":"1","type":"text","x":0,"y":0,"width":100,"height":50,"text":"Hi"}],"edges":[]}'
      )
    ).toBe(true);
  });
});
