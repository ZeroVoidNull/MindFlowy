import { describe, expect, it } from 'vitest';
import { buildGenerateMapMessages } from '../src/core/ai/prompts';
import { parseAIGeneratedMap } from '../src/core/ai/treeParser';
import { getLocalizedStructureName, getLocalizedTemplateMeta } from '../src/core/i18n';
import { exportToFreeMindMM, importFromFreeMindMM } from '../src/core/io/freemindIO';
import { exportLayoutToSVG } from '../src/core/io/imageExporter';
import { exportToXMind } from '../src/core/io/xmindExporter';
import { importFromXMind } from '../src/core/io/xmindImporter';
import { computeSheetLayout } from '../src/core/layout/engine';
import {
  createTopic,
  createWorkbookFromTemplate,
  TEMPLATE_LIST
} from '../src/core/model/factory';
import type { LayoutNode, Sheet, StructureType } from '../src/core/model/types';

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): boolean {
  const ax1 = a.x - a.width / 2;
  const ax2 = a.x + a.width / 2;
  const ay1 = a.y - a.height / 2;
  const ay2 = a.y + a.height / 2;
  const bx1 = b.x - b.width / 2;
  const bx2 = b.x + b.width / 2;
  const by1 = b.y - b.height / 2;
  const by2 = b.y + b.height / 2;
  return ax1 < bx2 - 1 && ax2 > bx1 + 1 && ay1 < by2 - 1 && ay2 > by1 + 1;
}

function assertNoNodeOverlap(nodes: LayoutNode[]): void {
  for (let i = 0; i < nodes.length; i++) {
    expect(Number.isFinite(nodes[i].x)).toBe(true);
    expect(Number.isFinite(nodes[i].y)).toBe(true);
    expect(nodes[i].width).toBeGreaterThan(10);
    expect(nodes[i].height).toBeGreaterThan(10);
    for (let j = i + 1; j < nodes.length; j++) {
      expect(
        boxesOverlap(nodes[i], nodes[j]),
        `Nodes "${nodes[i].topic.title}" and "${nodes[j].topic.title}" overlap`
      ).toBe(false);
    }
  }
}

describe('Quadrant & Matrix 2D Layout Structures', () => {
  it('places root at top and 4 primary branches into an aligned 2x2 quadrant grid with frames and cross axes', () => {
    const wb = createWorkbookFromTemplate('swot-matrix');
    const sheet = wb.sheets[0];
    expect(sheet.rootTopic.structure).toBe('quadrant');

    const res = computeSheetLayout(sheet);
    assertNoNodeOverlap(res.nodes);

    const root = res.nodeMap[sheet.rootTopic.id];
    const [q1Topic, q2Topic, q3Topic, q4Topic] = sheet.rootTopic.children.attached;
    const q1 = res.nodeMap[q1Topic.id];
    const q2 = res.nodeMap[q2Topic.id];
    const q3 = res.nodeMap[q3Topic.id];
    const q4 = res.nodeMap[q4Topic.id];

    // Root sits above the 2x2 quadrant grid
    expect(root.y + root.height / 2).toBeLessThan(q1.y - q1.height / 2);
    expect(root.y + root.height / 2).toBeLessThan(q2.y - q2.height / 2);

    // 2x2 spatial placement: Q1 top-left, Q2 top-right, Q3 bottom-left, Q4 bottom-right
    expect(q1.x).toBeLessThan(root.x);
    expect(q2.x).toBeGreaterThan(root.x);
    expect(q3.x).toBeLessThan(root.x);
    expect(q4.x).toBeGreaterThan(root.x);

    expect(q1.y).toBeCloseTo(q2.y, 2);
    expect(q3.y).toBeCloseTo(q4.y, 2);
    expect(q3.y).toBeGreaterThan(q1.y);
    expect(q4.y).toBeGreaterThan(q2.y);

    // 4 quadrant background frames with equal column width and equal row height
    const frames = res.boundaries.filter((b) => b.id.startsWith('quadrant-cell-'));
    expect(frames).toHaveLength(4);
    for (const f of frames) {
      expect(f.decorative).toBe(true);
      expect(f.width).toBeCloseTo(frames[0].width, 2);
      expect(f.height).toBeCloseTo(frames[0].height, 2);
    }

    // Cross axes edges (vertical + horizontal + spine)
    const vAxis = res.edges.find((e) => e.id.startsWith('quadrant-axis-v-'));
    const hAxis = res.edges.find((e) => e.id.startsWith('quadrant-axis-h-'));
    expect(vAxis).toBeDefined();
    expect(hAxis).toBeDefined();
    expect(hAxis?.markerDot).toBeDefined();

    // SVG export includes both quadrant frames and cross-axis paths
    const svg = exportLayoutToSVG(sheet, res);
    expect(svg).toContain(vAxis!.path);
    expect(svg).toContain(hAxis!.path);
    expect(svg).toContain(frames[0].path);
  });

  it('gracefully overflows >4 branches in quadrant layout into additional 2-column rows without dropping nodes', () => {
    const branches = Array.from({ length: 6 }, (_, i) =>
      createTopic(`象限分支 ${i + 1}`, {
        children: {
          attached: [createTopic(`子项 ${i + 1}-A`), createTopic(`子项 ${i + 1}-B`)]
        }
      })
    );

    const sheet: Sheet = {
      id: 'quad-overflow',
      title: 'Quadrant Overflow',
      themeId: 'sky-minimal',
      relationships: [],
      rootTopic: createTopic('六分支象限测试', {
        structure: 'quadrant',
        children: { attached: branches }
      })
    };

    const res = computeSheetLayout(sheet);
    // 1 root + 6 primary branches + 12 sub-items = 19 nodes total, none dropped
    expect(res.nodes).toHaveLength(19);
    assertNoNodeOverlap(res.nodes);

    const root = res.nodeMap[sheet.rootTopic.id];
    const [b1, b2, b3, b4, b5, b6] = branches.map((b) => res.nodeMap[b.id]);

    // Row 0: b1 left, b2 right; Row 1: b3 left, b4 right; Row 2: b5 left, b6 right
    expect(b1.x).toBeLessThan(root.x);
    expect(b2.x).toBeGreaterThan(root.x);
    expect(b3.x).toBeLessThan(root.x);
    expect(b4.x).toBeGreaterThan(root.x);
    expect(b5.x).toBeLessThan(root.x);
    expect(b6.x).toBeGreaterThan(root.x);

    expect(b1.y).toBeCloseTo(b2.y, 2);
    expect(b3.y).toBeCloseTo(b4.y, 2);
    expect(b5.y).toBeCloseTo(b6.y, 2);
    expect(b5.y).toBeGreaterThan(b3.y);
    expect(b6.y).toBeGreaterThan(b4.y);

    // 6 frames and 2 horizontal dividers (primary + overflow divider)
    const frames = res.boundaries.filter((b) => b.id.startsWith('quadrant-cell-'));
    expect(frames).toHaveLength(6);
    const hAxes = res.edges.filter((e) => e.id.startsWith('quadrant-axis-h-'));
    expect(hAxes).toHaveLength(2);
  });

  it('aligns matrix depth-1 rows and depth-2 uniform-width columns with crisp grid borders and zero overlap', () => {
    const wb = createWorkbookFromTemplate('comparison-matrix');
    const sheet = wb.sheets[0];
    expect(sheet.rootTopic.structure).toBe('matrix');

    const res = computeSheetLayout(sheet);
    assertNoNodeOverlap(res.nodes);

    const root = res.nodeMap[sheet.rootTopic.id];
    const rows = sheet.rootTopic.children.attached;
    expect(rows.length).toBe(3);

    const rowNodes = rows.map((r) => res.nodeMap[r.id]);
    // Root sits at top above all rows
    for (const rn of rowNodes) {
      expect(root.y + root.height / 2).toBeLessThan(rn.y - rn.height / 2);
    }

    // All depth-1 row headers align in the leftmost header column and descend monotonically
    expect(rowNodes[0].x).toBeCloseTo(rowNodes[1].x, 2);
    expect(rowNodes[1].x).toBeCloseTo(rowNodes[2].x, 2);
    expect(rowNodes[1].y).toBeGreaterThan(rowNodes[0].y);
    expect(rowNodes[2].y).toBeGreaterThan(rowNodes[1].y);

    // Depth-2 cells align horizontally with their row header and vertically into uniform-width columns
    const colCenters: number[] = [];
    for (let c = 0; c < 3; c++) {
      const cRow0 = res.nodeMap[rows[0].children.attached[c].id];
      const cRow1 = res.nodeMap[rows[1].children.attached[c].id];
      const cRow2 = res.nodeMap[rows[2].children.attached[c].id];

      expect(cRow0.x).toBeCloseTo(cRow1.x, 2);
      expect(cRow1.x).toBeCloseTo(cRow2.x, 2);
      expect(cRow0.x).toBeGreaterThan(rowNodes[0].x);
      expect(cRow0.y).toBeCloseTo(rowNodes[0].y, 2);
      expect(cRow1.y).toBeCloseTo(rowNodes[1].y, 2);
      expect(cRow2.y).toBeCloseTo(rowNodes[2].y, 2);
      colCenters.push(cRow0.x);
    }

    // Uniform column spacing across data columns
    const spacing01 = colCenters[1] - colCenters[0];
    const spacing12 = colCenters[2] - colCenters[1];
    expect(spacing01).toBeCloseTo(spacing12, 2);
    expect(spacing01).toBeGreaterThan(100);

    // Grid border/divider edges present and exported to SVG
    const frameEdge = res.edges.find((e) => e.id.startsWith('matrix-frame-'));
    const headerSep = res.edges.find((e) => e.id.startsWith('matrix-header-sep-'));
    const colSeps = res.edges.filter((e) => e.id.startsWith('matrix-col-sep-'));
    const rowSeps = res.edges.filter((e) => e.id.startsWith('matrix-row-sep-'));

    expect(frameEdge).toBeDefined();
    expect(headerSep).toBeDefined();
    expect(colSeps).toHaveLength(2);
    expect(rowSeps).toHaveLength(2);

    const svg = exportLayoutToSVG(sheet, res);
    expect(svg).toContain(frameEdge!.path);
    expect(svg).toContain(headerSep!.path);
    expect(svg).toContain(colSeps[0].path);
    expect(svg).toContain(rowSeps[0].path);
  });

  it('handles deep sub-items inside matrix cells and mixed nested structures without overlap', () => {
    const sheet: Sheet = {
      id: 'matrix-deep',
      title: 'Deep Matrix',
      themeId: 'sky-minimal',
      relationships: [],
      rootTopic: createTopic('多级矩阵测试', {
        structure: 'matrix',
        children: {
          attached: [
            createTopic('性能', {
              children: {
                attached: [
                  createTopic('引擎 A', {
                    children: { attached: [createTopic('60 FPS'), createTopic('低内存占用')] }
                  }),
                  createTopic('引擎 B')
                ]
              }
            }),
            createTopic('折叠行', {
              folded: true,
              children: { attached: [createTopic('隐藏项 1'), createTopic('隐藏项 2')] }
            })
          ]
        }
      })
    };

    const res = computeSheetLayout(sheet);
    // Root + 2 row headers + 2 cells in row 0 + 2 depth-3 children = 7 visible nodes
    expect(res.nodes).toHaveLength(7);
    assertNoNodeOverlap(res.nodes);

    const foldedRow = res.nodeMap[sheet.rootTopic.children.attached[1].id];
    expect(foldedRow.foldedCount).toBe(2);
  });

  it.each<StructureType>(['quadrant', 'matrix'])(
    'round-trips "%s" cleanly through .mm and .xmind formats',
    async (structure) => {
      const wb = createWorkbookFromTemplate(
        structure === 'quadrant' ? 'swot-matrix' : 'comparison-matrix'
      );
      expect(wb.sheets[0].rootTopic.structure).toBe(structure);

      // .mm lossless hook round-trip
      const mmXml = exportToFreeMindMM(wb);
      const fromMm = importFromFreeMindMM(mmXml);
      expect(fromMm.sheets[0].rootTopic.structure).toBe(structure);
      expect(fromMm.sheets[0].rootTopic.children.attached.length).toBe(
        wb.sheets[0].rootTopic.children.attached.length
      );

      // .xmind round-trip
      const xmindBytes = await exportToXMind(wb);
      const fromXMind = await importFromXMind(xmindBytes);
      expect(fromXMind.sheets[0].rootTopic.structure).toBe(structure);
      expect(fromXMind.sheets[0].rootTopic.children.attached.length).toBe(
        wb.sheets[0].rootTopic.children.attached.length
      );
    }
  );

  it('exposes localized metadata and AI support for quadrant and matrix structures', () => {
    const locales = ['zh-CN', 'en', 'zh-TW', 'ja'] as const;
    for (const loc of locales) {
      expect(getLocalizedStructureName('quadrant', loc)).not.toBe('quadrant');
      expect(getLocalizedStructureName('matrix', loc)).not.toBe('matrix');
    }

    const swotTpl = TEMPLATE_LIST.find((t) => t.id === 'swot-matrix');
    const cmpTpl = TEMPLATE_LIST.find((t) => t.id === 'comparison-matrix');
    expect(swotTpl?.structure).toBe('quadrant');
    expect(cmpTpl?.structure).toBe('matrix');
    for (const loc of locales) {
      expect(getLocalizedTemplateMeta(cmpTpl!, loc).name.length).toBeGreaterThan(0);
      expect(getLocalizedTemplateMeta(cmpTpl!, loc).description.length).toBeGreaterThan(0);
    }

    const promptMsgs = buildGenerateMapMessages({
      mode: 'topic',
      input: 'SWOT analysis',
      structure: 'auto',
      depth: 3,
      outputLanguage: 'en'
    });
    expect(promptMsgs[0].content).toContain('"quadrant"');
    expect(promptMsgs[0].content).toContain('"matrix"');

    const parsedQuad = parseAIGeneratedMap(
      '{"rootTitle":"SWOT","structure":"quadrant","nodes":[{"title":"S"}]}'
    );
    const parsedMat = parseAIGeneratedMap(
      '{"rootTitle":"Compare","structure":"matrix","nodes":[{"title":"Row 1"}]}'
    );
    expect(parsedQuad?.structure).toBe('quadrant');
    expect(parsedMat?.structure).toBe('matrix');
  });
});
