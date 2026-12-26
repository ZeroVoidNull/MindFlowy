import { beforeEach, describe, expect, it } from 'vitest';
import { exportToFreeMindMM, importFromFreeMindMM } from '../src/core/io/freemindIO';
import {
  escapeIcsText,
  exportSheetToICS,
  exportWorkbookToICS,
  foldIcsLine
} from '../src/core/io/icsExporter';
import { exportToXMind } from '../src/core/io/xmindExporter';
import { importFromXMind } from '../src/core/io/xmindImporter';
import { createDefaultSheet, createEmptyWorkbook, createTopic } from '../src/core/model/factory';
import {
  KANBAN_UNASSIGNED_COL,
  KANBAN_UNSET_PRIORITY_COL,
  KANBAN_UNTAGGED_COL,
  buildKanbanColumns,
  collectKanbanCards,
  computeKanbanDropMutation,
  type KanbanColumnLabels
} from '../src/core/model/kanbanGrouping';
import {
  computeTaskDependencies,
  computeTaskRollupMap,
  dependencyEdgeKey,
  wouldCreateDependencyCycle
} from '../src/core/model/taskRollup';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../src/store/useWorkbookStore';

const TEST_KANBAN_LABELS: KanbanColumnLabels = {
  statusTodo: 'To Do',
  statusInProgress: 'In Progress',
  statusBlocked: 'Blocked',
  statusDone: 'Done',
  unassigned: 'Unassigned',
  untagged: 'Untagged',
  priorityUnset: 'No Priority'
};

describe('Gantt dependencies, milestones, critical path, ICS export & Kanban grouping', () => {
  beforeEach(() => {
    const wb = createEmptyWorkbook('Release v1.3');
    useWorkbookStore.getState().loadWorkbook(wb, 'Release v1.3');
  });

  describe('Dependency cycle detection (wouldCreateDependencyCycle)', () => {
    it('detects self, direct, and transitive cycles while allowing valid DAG edges', () => {
      const a = createTopic('Spec', { id: 'a', task: { status: 'done', progress: 100 } });
      const b = createTopic('API', { id: 'b', task: { status: 'in-progress', dependsOn: ['a'] } });
      const c = createTopic('UI', { id: 'c', task: { status: 'todo', dependsOn: ['b'] } });
      const d = createTopic('Docs', { id: 'd', task: { status: 'todo' } });
      const root = createTopic('Project', {
        id: 'root',
        children: { attached: [a, b, c, d] }
      });

      // Self-cycle
      expect(wouldCreateDependencyCycle(root, 'a', 'a')).toBe(true);
      // Direct cycle: b depends on a -> a depending on b forms a <-> b
      expect(wouldCreateDependencyCycle(root, 'a', 'b')).toBe(true);
      // Transitive cycle: c -> b -> a -> a depending on c forms a <- b <- c <- a
      expect(wouldCreateDependencyCycle(root, 'a', 'c')).toBe(true);
      expect(wouldCreateDependencyCycle(root, 'b', 'c')).toBe(true);

      // Valid non-cyclic additions (including diamond c -> a)
      expect(wouldCreateDependencyCycle(root, 'c', 'a')).toBe(false);
      expect(wouldCreateDependencyCycle(root, 'd', 'c')).toBe(false);
      expect(wouldCreateDependencyCycle(root, 'c', 'd')).toBe(false);
    });

    it('terminates safely if pre-existing data contains a cycle', () => {
      const x = createTopic('X', { id: 'x', task: { dependsOn: ['y'] } });
      const y = createTopic('Y', { id: 'y', task: { dependsOn: ['x'] } });
      const z = createTopic('Z', { id: 'z', task: {} });
      const root = createTopic('Root', { id: 'root', children: { attached: [x, y, z] } });

      expect(wouldCreateDependencyCycle(root, 'x', 'y')).toBe(true);
      expect(wouldCreateDependencyCycle(root, 'z', 'x')).toBe(false);
    });
  });

  describe('Task dependencies, violation detection & critical path DP', () => {
    it('detects schedule violations and identifies the longest critical path in a diamond DAG', () => {
      // Path 1: A (3d: May 1..3) -> B (6d: May 4..9) -> M (milestone May 10, 1d) => total 10d (CRITICAL)
      // Path 2: A (3d) -> C (2d: May 2..3, VIOLATED because May 2 < A.dueDate May 3) -> M => total 6d
      const a = createTopic('Architecture', {
        id: 'a',
        task: { status: 'done', progress: 100, startDate: '2026-05-01', dueDate: '2026-05-03' }
      });
      const b = createTopic('Core Engine', {
        id: 'b',
        task: {
          status: 'in-progress',
          progress: 50,
          startDate: '2026-05-04',
          dueDate: '2026-05-09',
          dependsOn: ['a']
        }
      });
      const c = createTopic('Marketing Copy', {
        id: 'c',
        task: {
          status: 'todo',
          progress: 0,
          startDate: '2026-05-02', // earlier than a.dueDate (2026-05-03) -> violated!
          dueDate: '2026-05-03',
          dependsOn: ['a']
        }
      });
      const m = createTopic('Launch', {
        id: 'm',
        task: {
          status: 'todo',
          progress: 0,
          startDate: '2026-05-10',
          dueDate: '2026-05-10',
          isMilestone: true,
          dependsOn: ['b', 'c']
        }
      });
      const root = createTopic('Product Release', {
        id: 'root',
        children: { attached: [a, b, c, m] }
      });

      const rollup = computeTaskRollupMap(root, '2026-05-05');
      expect(rollup.get('m')?.isMilestone).toBe(true);
      expect(rollup.get('m')?.dependsOn).toEqual(['b', 'c']);

      const graph = computeTaskDependencies(root, rollup);
      expect(graph.edges).toHaveLength(4);

      const edgeAC = graph.edges.find((e) => e.fromId === 'a' && e.toId === 'c');
      const edgeAB = graph.edges.find((e) => e.fromId === 'a' && e.toId === 'b');
      expect(edgeAC?.violated).toBe(true);
      expect(edgeAB?.violated).toBe(false);

      // Critical path must be A -> B -> M (not C, and not rolled-up root)
      expect(graph.criticalTopicIds.has('a')).toBe(true);
      expect(graph.criticalTopicIds.has('b')).toBe(true);
      expect(graph.criticalTopicIds.has('m')).toBe(true);
      expect(graph.criticalTopicIds.has('c')).toBe(false);
      expect(graph.criticalTopicIds.has('root')).toBe(false);

      expect(graph.criticalEdgeKeys.has(dependencyEdgeKey('a', 'b'))).toBe(true);
      expect(graph.criticalEdgeKeys.has(dependencyEdgeKey('b', 'm'))).toBe(true);
      expect(graph.criticalEdgeKeys.has(dependencyEdgeKey('a', 'c'))).toBe(false);
      expect(graph.criticalEdgeKeys.has(dependencyEdgeKey('c', 'm'))).toBe(false);
    });

    it('handles cyclic corrupted task dependencies without infinite recursion', () => {
      const a = createTopic('A', {
        id: 'a',
        task: { startDate: '2026-06-01', dueDate: '2026-06-03', dependsOn: ['b'] }
      });
      const b = createTopic('B', {
        id: 'b',
        task: { startDate: '2026-06-04', dueDate: '2026-06-06', dependsOn: ['a'] }
      });
      const root = createTopic('Root', { id: 'root', children: { attached: [a, b] } });

      const rollup = computeTaskRollupMap(root, '2026-06-02');
      const graph = computeTaskDependencies(root, rollup);
      expect(graph.edges).toHaveLength(2);
      expect(graph.criticalTopicIds.size).toBeGreaterThan(0);
    });
  });

  describe('Lossless .mm and .xmind round-trip for dependsOn & isMilestone', () => {
    it('preserves dependsOn and isMilestone across FreeMind .mm and XMind .xmind round-trips', async () => {
      const wb = createEmptyWorkbook('Codec Roundtrip');
      const sheet = wb.sheets[0];
      const t1 = sheet.rootTopic.children.attached[0];
      const t2 = sheet.rootTopic.children.attached[1];

      t1.task = {
        status: 'done',
        progress: 100,
        startDate: '2026-08-01',
        dueDate: '2026-08-04',
        assignee: 'Alice',
        priority: 1
      };
      t2.task = {
        status: 'todo',
        progress: 0,
        startDate: '2026-08-05',
        dueDate: '2026-08-05',
        isMilestone: true,
        dependsOn: [t1.id]
      };

      // FreeMind .mm lossless round-trip
      const mmXml = exportToFreeMindMM(wb, { includeHook: true });
      const mmRestored = importFromFreeMindMM(mmXml, 'roundtrip.mm');
      const mmT2 = mmRestored.sheets[0].rootTopic.children.attached[1];
      expect(mmT2.task?.isMilestone).toBe(true);
      expect(mmT2.task?.dependsOn).toEqual([t1.id]);

      // XMind .xmind round-trip
      const xmindBytes = await exportToXMind(wb);
      const xmindRestored = await importFromXMind(xmindBytes, 'roundtrip.xmind');
      const xmT2 = xmindRestored.sheets[0].rootTopic.children.attached[1];
      expect(xmT2.task?.isMilestone).toBe(true);
      expect(xmT2.task?.dependsOn).toEqual([t1.id]);
    });
  });

  describe('RFC 5545 iCalendar (.ics) exporter', () => {
    it('escapes special characters and folds long lines at 75 UTF-8 octets safely', () => {
      expect(escapeIcsText('Alpha, Beta; Gamma\\Delta\nLine 2')).toBe(
        'Alpha\\, Beta\\; Gamma\\\\Delta\\nLine 2'
      );

      const longLine = 'SUMMARY:' + 'A'.repeat(120);
      const folded = foldIcsLine(longLine);
      const segments = folded.split('\r\n');
      expect(segments.length).toBeGreaterThan(1);
      expect(Buffer.byteLength(segments[0], 'utf8')).toBeLessThanOrEqual(75);
      for (let i = 1; i < segments.length; i++) {
        expect(segments[i].startsWith(' ')).toBe(true);
        expect(Buffer.byteLength(segments[i], 'utf8')).toBeLessThanOrEqual(75);
      }

      // Unfolding restores exact content (including multi-byte CJK characters)
      const cjkLine = 'DESCRIPTION:' + '里程碑计划任务排期测试，包含多字节中文字符。'.repeat(5);
      const foldedCjk = foldIcsLine(cjkLine);
      for (const seg of foldedCjk.split('\r\n')) {
        expect(Buffer.byteLength(seg, 'utf8')).toBeLessThanOrEqual(75);
      }
      expect(foldedCjk.replace(/\r\n /g, '')).toBe(cjkLine);
    });

    it('exports regular tasks, milestones, priority/status mappings, descriptions, and multi-sheet workbooks', () => {
      const wb = createEmptyWorkbook('Q3 Roadmap');
      const sheet1 = wb.sheets[0];
      sheet1.title = 'Sprint 1';

      const taskTopic = createTopic('Design, Review; Finalize', {
        id: 't-design',
        labels: ['design', 'core'],
        notes: { plain: 'Check specs;\nAlign with QA, PM.' },
        task: {
          status: 'in-progress',
          progress: 60,
          startDate: '2026-09-01',
          dueDate: '2026-09-05',
          assignee: 'Lin',
          priority: 2
        }
      });
      const milestoneTopic = createTopic('GA Release', {
        id: 't-ga',
        task: {
          status: 'done',
          progress: 100,
          dueDate: '2026-09-30',
          priority: 1,
          isMilestone: true
        }
      });
      const unscheduledTopic = createTopic('Backlog Idea', {
        id: 't-backlog',
        task: { status: 'todo', progress: 0 }
      });
      const lowPrioTopic = createTopic('Cleanup', {
        id: 't-clean',
        task: {
          status: 'blocked',
          startDate: '2026-10-01',
          dueDate: '2026-10-02',
          priority: 4
        }
      });

      sheet1.rootTopic.children.attached = [taskTopic, milestoneTopic, unscheduledTopic, lowPrioTopic];

      const ics = exportSheetToICS(sheet1, {
        calendarName: 'Sprint 1, Q3',
        dtStamp: '20260820T120000Z'
      });

      // Must use CRLF endings and proper wrapper
      expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
      expect(ics.trimEnd().endsWith('END:VCALENDAR')).toBe(true);
      expect(ics).toContain('X-WR-CALNAME:Sprint 1\\, Q3\r\n');

      // Unfold for easy property assertions
      const unfolded = ics.replace(/\r\n /g, '');
      const eventMatches = unfolded.match(/BEGIN:VEVENT/g) || [];
      expect(eventMatches).toHaveLength(3); // unscheduled topic skipped

      // Regular multi-day task: exclusive DTEND = 2026-09-06
      expect(unfolded).toContain('DTSTART;VALUE=DATE:20260901\r\n');
      expect(unfolded).toContain('DTEND;VALUE=DATE:20260906\r\n');
      expect(unfolded).toContain('SUMMARY:Design\\, Review\\; Finalize\r\n');
      expect(unfolded).toContain('PRIORITY:5\r\n');
      expect(unfolded).toContain('STATUS:CONFIRMED\r\n');
      expect(unfolded).toContain('DESCRIPTION:Check specs\\;\\nAlign with QA\\, PM.\\n\\nAssignee: Lin\\nStatus: in-progress\\nProgress: 60%\r\n');

      // Milestone: prefixed with ◆ and single-day exclusive DTEND = 2026-10-01 (crosses month!)
      expect(unfolded).toContain('SUMMARY:◆ GA Release\r\n');
      expect(unfolded).toContain('DTSTART;VALUE=DATE:20260930\r\n');
      expect(unfolded).toContain('DTEND;VALUE=DATE:20261001\r\n');
      expect(unfolded).toContain('PRIORITY:1\r\n');
      expect(unfolded).toContain('STATUS:COMPLETED\r\n');

      // Blocked + P4 -> TENTATIVE + PRIORITY:9
      expect(unfolded).toContain('PRIORITY:9\r\n');
      expect(unfolded).toContain('STATUS:TENTATIVE\r\n');

      // Multi-sheet workbook export
      const sheet2 = createDefaultSheet('Sprint 2');
      sheet2.rootTopic.children.attached = [
        createTopic('Post-Launch Audit', {
          id: 't-audit',
          task: { status: 'todo', startDate: '2026-10-10', dueDate: '2026-10-12', priority: 3 }
        })
      ];
      wb.sheets.push(sheet2);

      const wbIcs = exportWorkbookToICS(wb, { dtStamp: '20260820T120000Z' });
      const wbUnfolded = wbIcs.replace(/\r\n /g, '');
      expect(wbUnfolded.match(/BEGIN:VEVENT/g)).toHaveLength(4);
      expect(wbUnfolded).toContain('SUMMARY:Post-Launch Audit\r\n');
      expect(wbUnfolded).toContain('PRIORITY:7\r\n');
    });
  });

  describe('Kanban multi-dimension grouping & drag-drop mutations', () => {
    it('dynamically groups cards by Status, Assignee, Label, and Priority and computes drop mutations', () => {
      const t1 = createTopic('Auth API', {
        id: 'k1',
        labels: ['backend', 'urgent'],
        task: { status: 'in-progress', progress: 50, assignee: 'Alice', priority: 1 }
      });
      const t2 = createTopic('Landing Page', {
        id: 'k2',
        labels: ['frontend'],
        task: { status: 'todo', progress: 0, assignee: 'Bob', priority: 3 }
      });
      const t3 = createTopic('QA Smoke Test', {
        id: 'k3',
        task: { status: 'done', progress: 100 }
      });
      const branch = createTopic('Engineering', {
        id: 'br1',
        children: { attached: [t1, t2, t3] }
      });
      const root = createTopic('Board', { id: 'root', children: { attached: [branch] } });

      const rollup = computeTaskRollupMap(root, '2026-06-01');
      const cards = collectKanbanCards(root, rollup);
      expect(cards).toHaveLength(3);

      // 1. Status mode
      const statusCols = buildKanbanColumns(cards, 'status', TEST_KANBAN_LABELS);
      expect(statusCols.map((c) => c.id)).toEqual(['todo', 'in-progress', 'blocked', 'done']);
      expect(statusCols.find((c) => c.id === 'in-progress')?.cards.map((c) => c.topic.id)).toEqual(['k1']);
      expect(statusCols.find((c) => c.id === 'done')?.cards.map((c) => c.topic.id)).toEqual(['k3']);

      // 2. Assignee mode (Unassigned + sorted assignees)
      const assigneeCols = buildKanbanColumns(cards, 'assignee', TEST_KANBAN_LABELS);
      expect(assigneeCols.map((c) => c.id)).toEqual([KANBAN_UNASSIGNED_COL, 'Alice', 'Bob']);
      expect(assigneeCols[0].cards.map((c) => c.topic.id)).toEqual(['k3']);
      expect(assigneeCols[1].cards.map((c) => c.topic.id)).toEqual(['k1']);

      // 3. Label mode (Untagged + sorted unique labels)
      const labelCols = buildKanbanColumns(cards, 'label', TEST_KANBAN_LABELS);
      expect(labelCols.map((c) => c.id)).toEqual([KANBAN_UNTAGGED_COL, 'backend', 'frontend', 'urgent']);
      expect(labelCols[0].cards.map((c) => c.topic.id)).toEqual(['k3']);
      expect(labelCols.find((c) => c.id === 'backend')?.cards.map((c) => c.topic.id)).toEqual(['k1']);

      // 4. Priority mode (P1 / P2 / P3 / P4 / Unset)
      const priorityCols = buildKanbanColumns(cards, 'priority', TEST_KANBAN_LABELS);
      expect(priorityCols.map((c) => c.id)).toEqual(['1', '2', '3', '4', KANBAN_UNSET_PRIORITY_COL]);
      expect(priorityCols[0].cards.map((c) => c.topic.id)).toEqual(['k1']);
      expect(priorityCols[2].cards.map((c) => c.topic.id)).toEqual(['k2']);
      expect(priorityCols[4].cards.map((c) => c.topic.id)).toEqual(['k3']);

      // Drop mutations across all 4 modes
      expect(computeKanbanDropMutation('status', t2, 'done')).toEqual({
        kind: 'task',
        patch: { status: 'done' }
      });
      expect(computeKanbanDropMutation('assignee', t3, 'Alice')).toEqual({
        kind: 'task',
        patch: { assignee: 'Alice' }
      });
      expect(computeKanbanDropMutation('assignee', t1, KANBAN_UNASSIGNED_COL)).toEqual({
        kind: 'task',
        patch: { assignee: undefined }
      });
      expect(computeKanbanDropMutation('priority', t3, '2')).toEqual({
        kind: 'task',
        patch: { priority: 2 }
      });
      expect(computeKanbanDropMutation('priority', t1, KANBAN_UNSET_PRIORITY_COL)).toEqual({
        kind: 'task',
        patch: { priority: undefined }
      });
      // Label drag replaces source column label while preserving orthogonal labels
      expect(computeKanbanDropMutation('label', t1, 'frontend', 'backend')).toEqual({
        kind: 'labels',
        nextLabels: ['urgent', 'frontend']
      });
      expect(computeKanbanDropMutation('label', t1, KANBAN_UNTAGGED_COL, 'backend')).toEqual({
        kind: 'labels',
        nextLabels: []
      });
    });

    it('updates topic labels atomically via store setTopicLabels with undo/redo', () => {
      const store = useWorkbookStore.getState();
      const sheet = getActiveSheetFromWorkbook(store.workbook);
      const tId = sheet.rootTopic.children.attached[0].id;

      store.setTopicLabels(tId, ['backend', 'urgent']);
      expect(
        getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.children.attached[0].labels
      ).toEqual(['backend', 'urgent']);

      useWorkbookStore.getState().setTopicLabels(tId, ['frontend', 'urgent']);
      expect(
        getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.children.attached[0].labels
      ).toEqual(['frontend', 'urgent']);

      useWorkbookStore.getState().undo();
      expect(
        getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.children.attached[0].labels
      ).toEqual(['backend', 'urgent']);
    });
  });
});
