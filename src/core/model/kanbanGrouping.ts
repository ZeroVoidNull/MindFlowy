import { walkTopics } from './treeUtils';
import type { ResolvedTaskInfo, TaskStatus, Topic, TopicTask } from './types';

export type KanbanGroupBy = 'status' | 'assignee' | 'label' | 'priority';

export const KANBAN_UNASSIGNED_COL = '__unassigned__';
export const KANBAN_UNTAGGED_COL = '__untagged__';
export const KANBAN_UNSET_PRIORITY_COL = '__unset__';

export interface KanbanCardItem {
  topic: Topic;
  parentTitle: string;
  branchId: string;
  taskInfo?: ResolvedTaskInfo;
}

export interface KanbanColumnSpec {
  id: string;
  title: string;
  color: string;
  cards: KanbanCardItem[];
}

export interface KanbanColumnLabels {
  statusTodo: string;
  statusInProgress: string;
  statusBlocked: string;
  statusDone: string;
  unassigned: string;
  untagged: string;
  priorityUnset: string;
}

export type KanbanDropMutation =
  | { kind: 'task'; patch: Partial<TopicTask> }
  | { kind: 'labels'; nextLabels: string[] };

const DYNAMIC_COLUMN_PALETTE = [
  '#2563eb',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#8b5cf6',
  '#0ea5e9',
  '#14b8a6',
  '#f97316'
];

export function collectKanbanCards(
  rootTopic: Topic,
  rollupMap: Map<string, ResolvedTaskInfo>
): KanbanCardItem[] {
  const out: KanbanCardItem[] = [];
  const primaryBranches = rootTopic.children?.attached || [];
  for (const branch of primaryBranches) {
    walkTopics(branch, (topic, _depth, parent) => {
      const isLeaf = (topic.children?.attached?.length || 0) === 0;
      if (topic.task || isLeaf) {
        out.push({
          topic,
          parentTitle: parent?.title || rootTopic.title,
          branchId: branch.id,
          taskInfo: rollupMap.get(topic.id)
        });
      }
    });
  }
  return out;
}

export function buildKanbanColumns(
  cards: KanbanCardItem[],
  groupBy: KanbanGroupBy,
  labels: KanbanColumnLabels
): KanbanColumnSpec[] {
  if (groupBy === 'status') {
    const defs: Array<{ id: TaskStatus; title: string; color: string }> = [
      { id: 'todo', title: labels.statusTodo, color: '#64748b' },
      { id: 'in-progress', title: labels.statusInProgress, color: '#3b82f6' },
      { id: 'blocked', title: labels.statusBlocked, color: '#ef4444' },
      { id: 'done', title: labels.statusDone, color: '#10b981' }
    ];
    return defs.map((d) => ({
      ...d,
      cards: cards.filter((c) => (c.taskInfo?.status || 'todo') === d.id)
    }));
  }

  if (groupBy === 'assignee') {
    const assigneeSet = new Set<string>();
    for (const c of cards) {
      const a = (c.topic.task?.assignee ?? c.taskInfo?.assignee ?? '').trim();
      if (a) assigneeSet.add(a);
    }
    const assignees = Array.from(assigneeSet).sort((a, b) => a.localeCompare(b));

    const cols: KanbanColumnSpec[] = [
      {
        id: KANBAN_UNASSIGNED_COL,
        title: labels.unassigned,
        color: '#64748b',
        cards: cards.filter((c) => !(c.topic.task?.assignee ?? c.taskInfo?.assignee ?? '').trim())
      }
    ];

    assignees.forEach((assignee, idx) => {
      cols.push({
        id: assignee,
        title: assignee,
        color: DYNAMIC_COLUMN_PALETTE[idx % DYNAMIC_COLUMN_PALETTE.length],
        cards: cards.filter(
          (c) => (c.topic.task?.assignee ?? c.taskInfo?.assignee ?? '').trim() === assignee
        )
      });
    });

    return cols;
  }

  if (groupBy === 'label') {
    const labelSet = new Set<string>();
    for (const c of cards) {
      for (const raw of c.topic.labels || []) {
        const clean = raw.trim();
        if (clean) labelSet.add(clean);
      }
    }
    const allLabels = Array.from(labelSet).sort((a, b) => a.localeCompare(b));

    const cols: KanbanColumnSpec[] = [
      {
        id: KANBAN_UNTAGGED_COL,
        title: labels.untagged,
        color: '#64748b',
        cards: cards.filter((c) => {
          const cleaned = (c.topic.labels || []).map((l) => l.trim()).filter(Boolean);
          return cleaned.length === 0;
        })
      }
    ];

    allLabels.forEach((lb, idx) => {
      cols.push({
        id: lb,
        title: lb,
        color: DYNAMIC_COLUMN_PALETTE[idx % DYNAMIC_COLUMN_PALETTE.length],
        cards: cards.filter((c) => (c.topic.labels || []).some((raw) => raw.trim() === lb))
      });
    });

    return cols;
  }

  // priority grouping: P1 / P2 / P3 / P4 / Unset
  const priorityDefs: Array<{ id: string; title: string; color: string; match: (p?: number) => boolean }> = [
    { id: '1', title: 'P1', color: '#ef4444', match: (p) => p === 1 },
    { id: '2', title: 'P2', color: '#f59e0b', match: (p) => p === 2 },
    { id: '3', title: 'P3', color: '#3b82f6', match: (p) => p === 3 },
    { id: '4', title: 'P4', color: '#64748b', match: (p) => p === 4 },
    {
      id: KANBAN_UNSET_PRIORITY_COL,
      title: labels.priorityUnset,
      color: '#94a3b8',
      match: (p) => !p || (p !== 1 && p !== 2 && p !== 3 && p !== 4)
    }
  ];

  return priorityDefs.map((d) => ({
    id: d.id,
    title: d.title,
    color: d.color,
    cards: cards.filter((c) => d.match(c.topic.task?.priority ?? c.taskInfo?.priority))
  }));
}

/**
 * Computes the topic mutation required when a Kanban card is dropped onto `targetColId`
 * (optionally originating from `sourceColId` to cleanly replace source labels in Label mode).
 */
export function computeKanbanDropMutation(
  groupBy: KanbanGroupBy,
  topic: Topic,
  targetColId: string,
  sourceColId?: string | null
): KanbanDropMutation {
  if (groupBy === 'status') {
    return { kind: 'task', patch: { status: targetColId as TaskStatus } };
  }

  if (groupBy === 'assignee') {
    return {
      kind: 'task',
      patch: {
        assignee: targetColId === KANBAN_UNASSIGNED_COL ? undefined : targetColId
      }
    };
  }

  if (groupBy === 'priority') {
    return {
      kind: 'task',
      patch: {
        priority:
          targetColId === KANBAN_UNSET_PRIORITY_COL
            ? undefined
            : (Number(targetColId) as 1 | 2 | 3 | 4)
      }
    };
  }

  // groupBy === 'label'
  if (targetColId === KANBAN_UNTAGGED_COL) {
    return { kind: 'labels', nextLabels: [] };
  }

  const existing = (topic.labels || []).map((l) => l.trim()).filter(Boolean);
  const filtered = existing.filter(
    (l) => !(sourceColId && sourceColId !== KANBAN_UNTAGGED_COL && sourceColId !== targetColId && l === sourceColId)
  );
  if (!filtered.includes(targetColId)) {
    filtered.push(targetColId);
  }
  return { kind: 'labels', nextLabels: filtered };
}
