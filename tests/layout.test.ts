import { describe, expect, it } from 'vitest';
import { computeSheetLayout } from '../src/core/layout/engine';
import { createTopic, createWorkbookFromTemplate } from '../src/core/model/factory';
import type { Sheet, StructureType } from '../src/core/model/types';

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

describe('Layout Engine', () => {
  const structures: StructureType[] = [
    'mind-map',
    'logic-right',
    'logic-left',
    'org-down',
    'org-up',
    'tree-right',
    'fishbone-left',
    'fishbone-right',
    'timeline-horizontal'
  ];

  it.each(structures)('lays out structure "%s" with finite non-overlapping nodes', (structure) => {
    const wb = createWorkbookFromTemplate('product-roadmap');
    const sheet: Sheet = {
      ...wb.sheets[0],
      rootTopic: {
        ...wb.sheets[0].rootTopic,
        structure
      }
    };

    const res = computeSheetLayout(sheet, {
      customMarkers: wb.embeddedCustomMarkers.flatMap((g) => g.markers)
    });

    expect(res.nodes.length).toBeGreaterThan(5);
    for (const n of res.nodes) {
      expect(Number.isFinite(n.x)).toBe(true);
      expect(Number.isFinite(n.y)).toBe(true);
      expect(n.width).toBeGreaterThan(20);
      expect(n.height).toBeGreaterThan(15);
    }

    // Non-detached nodes should not overlap each other
    const attachedNodes = res.nodes.filter((n) => !n.isDetached);
    for (let i = 0; i < attachedNodes.length; i++) {
      for (let j = i + 1; j < attachedNodes.length; j++) {
        expect(boxesOverlap(attachedNodes[i], attachedNodes[j])).toBe(false);
      }
    }
  });

  it('supports mixed nested branch structures without node collisions', () => {
    const mixedRoot = createTopic('混合结构导图', {
      structure: 'mind-map',
      children: {
        attached: [
          createTopic('分支A（组织架构）', {
            structure: 'org-down',
            children: {
              attached: [createTopic('子组 1'), createTopic('子组 2'), createTopic('子组 3')]
            }
          }),
          createTopic('分支B（树形列表）', {
            structure: 'tree-right',
            children: {
              attached: [createTopic('列表项 1'), createTopic('列表项 2')]
            }
          }),
          createTopic('分支C（常规导图）', {
            children: {
              attached: [createTopic('常规项 1'), createTopic('常规项 2')]
            }
          })
        ]
      }
    });

    const sheet: Sheet = {
      id: 'mixed',
      title: 'Mixed',
      themeId: 'sky-minimal',
      relationships: [],
      rootTopic: mixedRoot
    };

    const res = computeSheetLayout(sheet);
    expect(res.nodes.length).toBe(11);
    for (let i = 0; i < res.nodes.length; i++) {
      for (let j = i + 1; j < res.nodes.length; j++) {
        expect(boxesOverlap(res.nodes[i], res.nodes[j])).toBe(false);
      }
    }
  });

  it('computes Boundary enclosure and Summary placement accurately', () => {
    const wb = createWorkbookFromTemplate('product-roadmap');
    const sheet = wb.sheets[0];
    const res = computeSheetLayout(sheet, {
      customMarkers: wb.embeddedCustomMarkers.flatMap((g) => g.markers)
    });

    expect(res.boundaries.length).toBe(1);
    expect(res.summaries.length).toBe(1);
    expect(res.relationships.length).toBe(1);

    const bnd = res.boundaries[0];
    const engineNode = sheet.rootTopic.children.attached[0];
    const coveredIds = [engineNode.children.attached[0].id, engineNode.children.attached[1].id];
    for (const cid of coveredIds) {
      const n = res.nodeMap[cid];
      expect(n).toBeDefined();
      expect(n.x - n.width / 2).toBeGreaterThanOrEqual(bnd.x);
      expect(n.x + n.width / 2).toBeLessThanOrEqual(bnd.x + bnd.width);
      expect(n.y - n.height / 2).toBeGreaterThanOrEqual(bnd.y);
      expect(n.y + n.height / 2).toBeLessThanOrEqual(bnd.y + bnd.height);
    }

    // Sibling outside boundary should not overlap boundary
    const outsideNode = res.nodeMap[engineNode.children.attached[2].id];
    expect(outsideNode.y - outsideNode.height / 2).toBeGreaterThan(bnd.y + bnd.height - 2);

    // Floating topic present
    const detachedNode = res.nodes.find((n) => n.isDetached);
    expect(detachedNode).toBeDefined();
    expect(detachedNode?.x).toBe(-340);
  });

  it('routes relationship lines and labels clear of folded nodes, fold badges, and root obstacles', () => {
    const wb = createWorkbookFromTemplate('product-roadmap');
    const sheet = wb.sheets[0];
    const tFormats = sheet.rootTopic.children.attached.find((c) => c.id === 't-formats')!;
    const tMarkers = sheet.rootTopic.children.attached.find((c) => c.id === 't-markers')!;
    tFormats.folded = true;
    tMarkers.folded = true;

    const foldedBothSides = computeSheetLayout(sheet, {
      customMarkers: wb.embeddedCustomMarkers.flatMap((g) => g.markers)
    });
    expect(foldedBothSides.relationships.length).toBe(1);
    const relA = foldedBothSides.relationships[0];
    const rootNodeA = foldedBothSides.nodeMap[sheet.rootTopic.id];
    const n1A = foldedBothSides.nodeMap['t-formats'];
    const n2A = foldedBothSides.nodeMap['t-markers'];

    // Label pill should not overlap root or folded endpoint nodes
    const labelW = Math.max(52, (relA.relationship.title?.length || 0) * 10 + 18);
    expect(boxesOverlap({ x: relA.labelPos.x, y: relA.labelPos.y, width: labelW, height: 22 }, rootNodeA)).toBe(false);
    expect(boxesOverlap({ x: relA.labelPos.x, y: relA.labelPos.y, width: labelW, height: 22 }, n1A)).toBe(false);
    expect(boxesOverlap({ x: relA.labelPos.x, y: relA.labelPos.y, width: labelW, height: 22 }, n2A)).toBe(false);

    // Same-side tight adjacent folded nodes should route outward clear of fold badges and node boxes
    tFormats.side = 'left';
    tMarkers.side = 'left';
    const foldedSameSide = computeSheetLayout(sheet, {
      customMarkers: wb.embeddedCustomMarkers.flatMap((g) => g.markers)
    });
    expect(foldedSameSide.relationships.length).toBe(1);
    const relB = foldedSameSide.relationships[0];
    const n1B = foldedSameSide.nodeMap['t-formats'];
    const n2B = foldedSameSide.nodeMap['t-markers'];

    // Both endpoints sit outside folded +N badge clearance on the outer left side
    expect(relB.x1).toBeLessThanOrEqual(n1B.x - n1B.width / 2 - 18);
    expect(relB.x2).toBeLessThanOrEqual(n2B.x - n2B.width / 2 - 18);
    expect(boxesOverlap({ x: relB.labelPos.x, y: relB.labelPos.y, width: labelW, height: 22 }, n1B)).toBe(false);
    expect(boxesOverlap({ x: relB.labelPos.x, y: relB.labelPos.y, width: labelW, height: 22 }, n2B)).toBe(false);
  });
});
