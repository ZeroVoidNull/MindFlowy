import type { ResolvedTaskInfo, TaskStatus, Topic } from './types';
import { walkTopics } from './treeUtils';

const MS_PER_DAY = 86_400_000;

export function getTodayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isoDateToUtcMs(iso: string | undefined): number | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const ms = Date.UTC(y, m - 1, d);
  return Number.isFinite(ms) ? ms : null;
}

export function utcMsToIsoDate(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function shiftIsoDate(iso: string, deltaDays: number): string {
  const ms = isoDateToUtcMs(iso);
  if (ms === null) return iso;
  return utcMsToIsoDate(ms + Math.round(deltaDays) * MS_PER_DAY);
}

export function diffIsoDays(startIso: string, endIso: string): number {
  const a = isoDateToUtcMs(startIso);
  const b = isoDateToUtcMs(endIso);
  if (a === null || b === null) return 0;
  return Math.round((b - a) / MS_PER_DAY);
}

function minDate(dates: Array<string | undefined>): string | undefined {
  let best: string | undefined;
  for (const d of dates) {
    if (!d) continue;
    if (!best || d < best) best = d;
  }
  return best;
}

function maxDate(dates: Array<string | undefined>): string | undefined {
  let best: string | undefined;
  for (const d of dates) {
    if (!d) continue;
    if (!best || d > best) best = d;
  }
  return best;
}

/**
 * Computes resolved task metadata for every topic in the tree, including bottom-up roll-up
 * of progress %, date span, effort hours, and subtask completion counts for parent topics.
 */
export function computeTaskRollupMap(
  root: Topic,
  todayIso = getTodayIsoDate()
): Map<string, ResolvedTaskInfo> {
  const map = new Map<string, ResolvedTaskInfo>();

  const visit = (topic: Topic): ResolvedTaskInfo | null => {
    const childResults: ResolvedTaskInfo[] = [];
    for (const c of topic.children?.attached || []) {
      const r = visit(c);
      if (r) childResults.push(r);
    }
    for (const d of topic.children?.detached || []) {
      visit(d);
    }
    for (const s of topic.children?.summary || []) {
      visit(s);
    }

    const explicit = topic.task;
    const allowRollup = explicit?.autoRollup !== false;

    if (childResults.length > 0 && allowRollup) {
      const totalProgress = childResults.reduce((acc, c) => acc + c.progress, 0);
      const progress = Math.round(totalProgress / childResults.length);
      const startDate = minDate([explicit?.startDate, ...childResults.map((c) => c.startDate)]);
      const dueDate = maxDate([explicit?.dueDate, ...childResults.map((c) => c.dueDate)]);
      const childEffort = childResults.reduce((acc, c) => acc + c.effortHours, 0);
      const effortHours = childEffort > 0 ? childEffort : explicit?.effortHours || 0;

      let totalSubtasks = 0;
      let completedSubtasks = 0;
      for (const c of childResults) {
        if (c.totalSubtasks > 0) {
          totalSubtasks += c.totalSubtasks;
          completedSubtasks += c.completedSubtasks;
        } else {
          totalSubtasks += 1;
          if (c.status === 'done' || c.progress >= 100) completedSubtasks += 1;
        }
      }

      let status: TaskStatus = 'todo';
      if (progress >= 100 && completedSubtasks === totalSubtasks) status = 'done';
      else if (childResults.some((c) => c.status === 'blocked')) status = 'blocked';
      else if (progress > 0 || childResults.some((c) => c.status === 'in-progress')) status = 'in-progress';

      const isOverdue = Boolean(dueDate && dueDate < todayIso && status !== 'done' && progress < 100);

      const resolved: ResolvedTaskInfo = {
        hasExplicitTask: Boolean(explicit),
        isRolledUp: true,
        status,
        progress,
        startDate,
        dueDate,
        assignee: explicit?.assignee,
        priority: explicit?.priority,
        effortHours,
        totalSubtasks,
        completedSubtasks,
        isOverdue
      };
      map.set(topic.id, resolved);
      return resolved;
    }

    if (explicit) {
      const status: TaskStatus =
        explicit.status || (explicit.progress && explicit.progress >= 100 ? 'done' : explicit.progress && explicit.progress > 0 ? 'in-progress' : 'todo');
      const progress =
        explicit.progress !== undefined
          ? Math.max(0, Math.min(100, Math.round(explicit.progress)))
          : status === 'done'
            ? 100
            : status === 'in-progress'
              ? 50
              : 0;
      const isOverdue = Boolean(
        explicit.dueDate && explicit.dueDate < todayIso && status !== 'done' && progress < 100
      );

      const resolved: ResolvedTaskInfo = {
        hasExplicitTask: true,
        isRolledUp: false,
        status,
        progress,
        startDate: explicit.startDate,
        dueDate: explicit.dueDate,
        assignee: explicit.assignee,
        priority: explicit.priority,
        effortHours: explicit.effortHours || 0,
        totalSubtasks: 0,
        completedSubtasks: 0,
        isOverdue
      };
      map.set(topic.id, resolved);
      return resolved;
    }

    return null;
  };

  visit(root);
  return map;
}

export function collectSheetAssignees(root: Topic): string[] {
  const set = new Set<string>();
  walkTopics(root, (t) => {
    const a = t.task?.assignee?.trim();
    if (a) set.add(a);
  });
  return Array.from(set).sort();
}
