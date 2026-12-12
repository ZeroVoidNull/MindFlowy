import { describe, expect, it } from 'vitest';
import { CommandManager } from '../src/core/history/commandManager';
import { computeSheetLayout } from '../src/core/layout/engine';
import { cycleMarkerOnTopic, toggleMarkerOnTopic } from '../src/core/markers/customMarkerStore';
import { createTopic, createWorkbookFromTemplate } from '../src/core/model/factory';
import {
  canMoveTopic,
  findNearestNodeInDirection,
  findTopicWithParent,
  moveTopic,
  parseIndentedTextToTopics
} from '../src/core/model/treeUtils';
import type { CustomMarkerGroup, Workbook } from '../src/core/model/types';

describe('Commands, Tree Utils, Undo/Redo & Custom Markers', () => {
  it('prevents cyclic moves and executes valid reparent/reorder moves', () => {
    const wb = createWorkbookFromTemplate('product-roadmap');
    const root = wb.sheets[0].rootTopic;
    const branch0 = root.children.attached[0];
    const grandChild = branch0.children.attached[0];
    const branch1 = root.children.attached[1];

    // Cannot move root or move branch into its own descendant
    expect(canMoveTopic(root, root.id, branch1.id)).toBe(false);
    expect(canMoveTopic(root, branch0.id, grandChild.id)).toBe(false);

    // Valid move of grandChild into branch1
    const ok = moveTopic(root, grandChild.id, branch1.id, 'inside');
    expect(ok).toBe(true);
    expect(branch1.children.attached.some((c) => c.id === grandChild.id)).toBe(true);
    expect(branch0.children.attached.some((c) => c.id === grandChild.id)).toBe(false);
  });

  it('supports Immer patch-based undo and redo', () => {
    const mgr = new CommandManager<Workbook>(50);
    let wb = createWorkbookFromTemplate('classic-mindmap');
    const origTitle = wb.sheets[0].rootTopic.title;

    wb = mgr.execute(wb, 'rename', (draft) => {
      draft.sheets[0].rootTopic.title = '新标题';
    });
    wb = mgr.execute(wb, 'add-child', (draft) => {
      draft.sheets[0].rootTopic.children.attached.push(createTopic('新增分支'));
    });

    expect(wb.sheets[0].rootTopic.title).toBe('新标题');
    expect(wb.sheets[0].rootTopic.children.attached.length).toBe(5);
    expect(mgr.canUndo()).toBe(true);

    wb = mgr.undo(wb).state;
    expect(wb.sheets[0].rootTopic.children.attached.length).toBe(4);
    wb = mgr.undo(wb).state;
    expect(wb.sheets[0].rootTopic.title).toBe(origTitle);

    wb = mgr.redo(wb).state;
    expect(wb.sheets[0].rootTopic.title).toBe('新标题');
  });

  it('handles mutex single-select custom markers, multi-select markers & cycling', () => {
    const customGroups: CustomMarkerGroup[] = [
      {
        id: 'cg-single',
        name: '审批状态',
        selectionMode: 'single',
        markers: [
          { id: 'c:1', groupId: 'cg-single', name: '待审', kind: 'badge' },
          { id: 'c:2', groupId: 'cg-single', name: '通过', kind: 'badge' },
          { id: 'c:3', groupId: 'cg-single', name: '上线', kind: 'badge' }
        ]
      },
      {
        id: 'cg-multi',
        name: '标签',
        selectionMode: 'multiple',
        markers: [
          { id: 'm:a', groupId: 'cg-multi', name: 'A', kind: 'badge' },
          { id: 'm:b', groupId: 'cg-multi', name: 'B', kind: 'badge' }
        ]
      }
    ];

    const topic = createTopic('测试节点');
    toggleMarkerOnTopic(topic, 'c:1', customGroups);
    expect(topic.markers).toEqual(['c:1']);

    // Adding another in same single group replaces c:1
    toggleMarkerOnTopic(topic, 'c:2', customGroups);
    expect(topic.markers).toEqual(['c:2']);

    // Cycle to next -> c:3
    const next = cycleMarkerOnTopic(topic, 'c:2', customGroups);
    expect(next).toBe('c:3');
    expect(topic.markers).toEqual(['c:3']);

    // Multi-select keeps both
    toggleMarkerOnTopic(topic, 'm:a', customGroups);
    toggleMarkerOnTopic(topic, 'm:b', customGroups);
    expect(topic.markers).toEqual(['c:3', 'm:a', 'm:b']);
  });

  it('parses indented pasted text into nested topic hierarchy & navigates spatially', () => {
    const topics = parseIndentedTextToTopics(`
产品设计
  交互原型
    配色系统
  导出格式
技术底座
`);
    expect(topics.length).toBe(2);
    expect(topics[0].title).toBe('产品设计');
    expect(topics[0].children.attached[0].children.attached[0].title).toBe('配色系统');

    const wb = createWorkbookFromTemplate('product-roadmap');
    const sheet = wb.sheets[0];
    const layout = computeSheetLayout(sheet);
    const rightId = findNearestNodeInDirection(layout.nodes, sheet.rootTopic.id, 'right');
    expect(rightId).not.toBeNull();
    expect(findTopicWithParent(sheet.rootTopic, rightId!)?.topic).toBeDefined();
  });

  it('supports sibling reordering, outline indent/outdent, and ancestor unfolding on reveal', async () => {
    const { useWorkbookStore } = await import('../src/store/useWorkbookStore');
    const wb = createWorkbookFromTemplate('classic-mindmap');
    useWorkbookStore.getState().loadWorkbook(wb, '大纲测试');

    const root = useWorkbookStore.getState().workbook.sheets[0].rootTopic;
    const firstId = root.children.attached[0].id;
    const secondId = root.children.attached[1].id;

    // Reorder second sibling up (-1)
    const reordered = useWorkbookStore.getState().reorderSibling(secondId, -1);
    expect(reordered).toBe(true);
    expect(
      useWorkbookStore.getState().workbook.sheets[0].rootTopic.children.attached[0].id
    ).toBe(secondId);

    // Indent firstId (now at index 1) into secondId (at index 0)
    const indented = useWorkbookStore.getState().indentTopic(firstId);
    expect(indented).toBe(true);
    const updatedSecond =
      useWorkbookStore.getState().workbook.sheets[0].rootTopic.children.attached[0];
    expect(updatedSecond.children.attached.some((c) => c.id === firstId)).toBe(true);

    // Fold parent and test revealAndSelectTopic unfolds it automatically
    useWorkbookStore.getState().toggleFold(secondId);
    expect(
      useWorkbookStore.getState().workbook.sheets[0].rootTopic.children.attached[0].folded
    ).toBe(true);

    useWorkbookStore.getState().revealAndSelectTopic(firstId);
    expect(
      useWorkbookStore.getState().workbook.sheets[0].rootTopic.children.attached[0].folded
    ).toBe(false);

    // Outdent firstId back to top-level sibling
    const outdented = useWorkbookStore.getState().outdentTopic(firstId);
    expect(outdented).toBe(true);
    expect(
      useWorkbookStore
        .getState()
        .workbook.sheets[0].rootTopic.children.attached.some((c) => c.id === firstId)
    ).toBe(true);
  });
});
