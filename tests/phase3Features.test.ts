import { beforeEach, describe, expect, it } from 'vitest';
import { exportToXMind } from '../src/core/io/xmindExporter';
import { importFromXMind } from '../src/core/io/xmindImporter';
import { computeSheetLayout } from '../src/core/layout/engine';
import { createEmptyWorkbook, createTopic } from '../src/core/model/factory';
import {
  collectSheetAssignees,
  computeTaskRollupMap,
  diffIsoDays,
  shiftIsoDate
} from '../src/core/model/taskRollup';
import {
  collectFilterFacets,
  evaluateTopicFilter,
  isFilterActive
} from '../src/core/model/topicFilter';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../src/store/useWorkbookStore';

describe('Phase 3 task management, roll-up & multi-facet filter', () => {
  beforeEach(() => {
    const wb = createEmptyWorkbook('Project Alpha');
    useWorkbookStore.getState().loadWorkbook(wb, 'Project Alpha');
  });

  describe('Task Roll-up engine & Date helpers', () => {
    it('shifts and diffs ISO dates accurately across month boundaries', () => {
      expect(shiftIsoDate('2026-01-30', 3)).toBe('2026-02-02');
      expect(shiftIsoDate('2026-03-01', -1)).toBe('2026-02-28');
      expect(diffIsoDays('2026-06-01', '2026-06-11')).toBe(10);
    });

    it('rolls up child progress, date span, effort, subtask ratio, and overdue status to parent', () => {
      const t1 = createTopic('Design', {
        id: 't1',
        task: {
          status: 'done',
          progress: 100,
          startDate: '2026-05-01',
          dueDate: '2026-05-05',
          assignee: 'Alice',
          effortHours: 8
        }
      });
      const t2 = createTopic('Build', {
        id: 't2',
        task: {
          status: 'in-progress',
          progress: 50,
          startDate: '2026-05-04',
          dueDate: '2026-05-10',
          assignee: 'Bob',
          effortHours: 16
        }
      });
      const parent = createTopic('Release v1', {
        id: 'p1',
        children: { attached: [t1, t2] }
      });
      const root = createTopic('Project', {
        id: 'root',
        children: { attached: [parent] }
      });

      const map = computeTaskRollupMap(root, '2026-05-12');
      const pInfo = map.get('p1');
      expect(pInfo).toBeDefined();
      expect(pInfo!.isRolledUp).toBe(true);
      expect(pInfo!.progress).toBe(75);
      expect(pInfo!.startDate).toBe('2026-05-01');
      expect(pInfo!.dueDate).toBe('2026-05-10');
      expect(pInfo!.effortHours).toBe(24);
      expect(pInfo!.totalSubtasks).toBe(2);
      expect(pInfo!.completedSubtasks).toBe(1);
      expect(pInfo!.status).toBe('in-progress');
      expect(pInfo!.isOverdue).toBe(true);

      // Completed task is never overdue even if past dueDate
      expect(map.get('t1')?.isOverdue).toBe(false);
      expect(map.get('t2')?.isOverdue).toBe(true);

      expect(collectSheetAssignees(root)).toEqual(['Alice', 'Bob']);
    });

    it('allocates taskBarHeight in layout engine when task metadata is present', () => {
      const wb = createEmptyWorkbook('Layout Task Test');
      const sheet = wb.sheets[0];
      const child = sheet.rootTopic.children.attached[0];
      child.task = { status: 'in-progress', progress: 40, dueDate: '2026-12-30', priority: 1 };

      const layout = computeSheetLayout(sheet);
      expect(layout.nodeMap[child.id].taskInfo?.progress).toBe(40);
      expect(layout.nodeMap[child.id].taskBarHeight).toBe(20);
      // Root rolls up child's progress automatically
      expect(layout.nodeMap[sheet.rootTopic.id].taskInfo?.isRolledUp).toBe(true);
    });
  });

  describe('Multi-facet filter & spotlight/isolate evaluation', () => {
    it('filters by status, priority, assignee, overdue, notes, links, and equations with ancestor retention', () => {
      const leafMatch = createTopic('API Spec', {
        id: 'leaf-hit',
        labels: ['backend'],
        notes: { plain: 'Detailed API contract' },
        href: 'https://example.com/api',
        equation: { latex: 'O(n \\log n)', displayMode: true },
        task: {
          status: 'blocked',
          progress: 20,
          dueDate: '2020-01-01',
          assignee: 'Chen',
          priority: 1
        }
      });
      const leafOther = createTopic('UI Polish', {
        id: 'leaf-miss',
        labels: ['frontend'],
        task: { status: 'done', progress: 100, assignee: 'Lin', priority: 3 }
      });
      const branch = createTopic('Engineering', {
        id: 'br-eng',
        children: { attached: [leafMatch, leafOther] }
      });
      const root = createTopic('Roadmap', {
        id: 'root',
        children: { attached: [branch] }
      });

      expect(isFilterActive({ mode: 'spotlight' })).toBe(false);
      expect(isFilterActive({ mode: 'spotlight', onlyOverdue: true })).toBe(true);

      const facets = collectFilterFacets(root);
      expect(facets.labels).toEqual(['backend', 'frontend']);
      expect(facets.assignees).toEqual(['Chen', 'Lin']);

      const eval1 = evaluateTopicFilter(root, {
        mode: 'isolate',
        taskStatuses: ['blocked'],
        priorities: [1],
        assignee: 'Chen',
        onlyOverdue: true,
        onlyWithNotes: true,
        onlyWithLinks: true,
        onlyWithEquations: true
      });
      expect(eval1.active).toBe(true);
      expect(Array.from(eval1.matchedIds)).toEqual(['leaf-hit']);
      // visibleIds retains full ancestor chain: root -> br-eng -> leaf-hit
      expect(eval1.visibleIds.has('root')).toBe(true);
      expect(eval1.visibleIds.has('br-eng')).toBe(true);
      expect(eval1.visibleIds.has('leaf-hit')).toBe(true);
      expect(eval1.visibleIds.has('leaf-miss')).toBe(false);
    });
  });

  describe('Store task mutations & XMind roundtrip', () => {
    it('syncs status/progress automatically and supports undo/redo + .xmind roundtrip', async () => {
      const store = useWorkbookStore.getState();
      const sheet = getActiveSheetFromWorkbook(store.workbook);
      const tId = sheet.rootTopic.children.attached[0].id;

      store.setTopicTask(tId, { status: 'done', startDate: '2026-07-01', dueDate: '2026-07-05', assignee: 'Ada', priority: 2 });
      let updated = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.children.attached[0];
      expect(updated.task?.progress).toBe(100);
      expect(updated.task?.status).toBe('done');

      // Setting progress to 45 flips status to in-progress
      useWorkbookStore.getState().setTopicTask(tId, { progress: 45 });
      updated = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.children.attached[0];
      expect(updated.task?.status).toBe('in-progress');
      expect(updated.task?.progress).toBe(45);

      // XMind export & re-import preserves task extension
      const bytes = await exportToXMind(useWorkbookStore.getState().workbook);
      const reimported = await importFromXMind(bytes, 'tasks.xmind');
      const rTask = reimported.sheets[0].rootTopic.children.attached[0].task;
      expect(rTask?.status).toBe('in-progress');
      expect(rTask?.progress).toBe(45);
      expect(rTask?.assignee).toBe('Ada');
      expect(rTask?.dueDate).toBe('2026-07-05');

      // Undo reverts to 100% done
      useWorkbookStore.getState().undo();
      updated = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.children.attached[0];
      expect(updated.task?.progress).toBe(100);
    });
  });
});
