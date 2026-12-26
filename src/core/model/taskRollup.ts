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
        isOverdue,
        ...(explicit?.dependsOn && explicit.dependsOn.length > 0
          ? { dependsOn: [...explicit.dependsOn] }
          : {}),
        ...(explicit?.isMilestone ? { isMilestone: true } : {})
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
        isOverdue,
        ...(explicit.dependsOn && explicit.dependsOn.length > 0
          ? { dependsOn: [...explicit.dependsOn] }
          : {}),
        ...(explicit.isMilestone ? { isMilestone: true } : {})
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

export interface TaskDependencyEdge {
  fromId: string;
  toId: string;
  violated: boolean;
}

export interface TaskDependencyGraphResult {
  edges: TaskDependencyEdge[];
  criticalTopicIds: Set<string>;
  criticalEdgeKeys: Set<string>;
}

export function dependencyEdgeKey(fromId: string, toId: string): string {
  return `${fromId}->${toId}`;
}

/**
 * Checks whether adding `predecessorId` to `topicId`'s `dependsOn` list would
 * create a self-dependency or a direct/transitive dependency cycle.
 */
export function wouldCreateDependencyCycle(
  rootTopic: Topic,
  topicId: string,
  predecessorId: string
): boolean {
  if (!topicId || !predecessorId) return false;
  if (topicId === predecessorId) return true;

  const topicMap = new Map<string, Topic>();
  walkTopics(rootTopic, (t) => {
    topicMap.set(t.id, t);
  });

  // Adding edge predecessorId -> topicId forms a cycle iff predecessorId
  // already depends (directly or transitively) on topicId.
  const visited = new Set<string>();
  const queue: string[] = [predecessorId];

  while (queue.length > 0) {
    const curId = queue.shift()!;
    if (visited.has(curId)) continue;
    visited.add(curId);

    const curTopic = topicMap.get(curId);
    const deps = curTopic?.task?.dependsOn;
    if (!deps || deps.length === 0) continue;

    for (const depId of deps) {
      if (depId === topicId) return true;
      if (!visited.has(depId)) {
        queue.push(depId);
      }
    }
  }

  return false;
}

function getTaskDurationDays(info: ResolvedTaskInfo | undefined): number {
  if (!info) return 1;
  if (info.isMilestone) return 1;
  if (info.startDate && info.dueDate) {
    return Math.max(1, diffIsoDays(info.startDate, info.dueDate) + 1);
  }
  return 1;
}

/**
 * Computes all task dependency edges, detects schedule violations
 * (`successor.startDate < predecessor.dueDate`), and identifies the critical path
 * via cycle-safe DAG longest-duration dynamic programming.
 */
export function computeTaskDependencies(
  rootTopic: Topic,
  rollupMap: Map<string, ResolvedTaskInfo>
): TaskDependencyGraphResult {
  const topicMap = new Map<string, Topic>();
  walkTopics(rootTopic, (t) => {
    topicMap.set(t.id, t);
  });

  const edges: TaskDependencyEdge[] = [];
  const seenEdgeKeys = new Set<string>();

  for (const topic of topicMap.values()) {
    const rawDeps = topic.task?.dependsOn ?? rollupMap.get(topic.id)?.dependsOn;
    if (!rawDeps || rawDeps.length === 0) continue;

    for (const fromId of rawDeps) {
      if (!fromId || fromId === topic.id || !topicMap.has(fromId)) continue;
      const key = dependencyEdgeKey(fromId, topic.id);
      if (seenEdgeKeys.has(key)) continue;
      seenEdgeKeys.add(key);

      const predInfo = rollupMap.get(fromId);
      const succInfo = rollupMap.get(topic.id);
      const predEnd = predInfo?.dueDate ?? (predInfo?.isMilestone ? predInfo?.startDate : undefined);
      const succStart = succInfo?.startDate ?? (succInfo?.isMilestone ? succInfo?.dueDate : undefined);
      const violated = Boolean(predEnd && succStart && succStart < predEnd);

      edges.push({ fromId, toId: topic.id, violated });
    }
  }

  const criticalTopicIds = new Set<string>();
  const criticalEdgeKeys = new Set<string>();

  if (edges.length === 0) {
    return { edges, criticalTopicIds, criticalEdgeKeys };
  }

  // Build cycle-safe DAG adjacency lists so malformed cyclic data never loops infinitely.
  const adj = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  const nodes = new Set<string>();

  const canReach = (startId: string, targetId: string): boolean => {
    const seen = new Set<string>();
    const stack = [startId];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (cur === targetId) return true;
      if (seen.has(cur)) continue;
      seen.add(cur);
      const nexts = adj.get(cur);
      if (nexts) {
        for (const n of nexts) {
          if (!seen.has(n)) stack.push(n);
        }
      }
    }
    return false;
  };

  for (const edge of edges) {
    nodes.add(edge.fromId);
    nodes.add(edge.toId);
    if (!inDegree.has(edge.fromId)) inDegree.set(edge.fromId, 0);
    if (!inDegree.has(edge.toId)) inDegree.set(edge.toId, 0);

    // Skip back-edge that would introduce a cycle into the DP DAG
    if (canReach(edge.toId, edge.fromId)) continue;

    const outList = adj.get(edge.fromId) || [];
    outList.push(edge.toId);
    adj.set(edge.fromId, outList);

    const inList = incoming.get(edge.toId) || [];
    inList.push(edge.fromId);
    incoming.set(edge.toId, inList);

    inDegree.set(edge.toId, (inDegree.get(edge.toId) || 0) + 1);
  }

  // Kahn's topological sort
  const queue: string[] = [];
  for (const id of nodes) {
    if ((inDegree.get(id) || 0) === 0) {
      queue.push(id);
    }
  }

  const topoOrder: string[] = [];
  while (queue.length > 0) {
    const u = queue.shift()!;
    topoOrder.push(u);
    for (const v of adj.get(u) || []) {
      const nextDeg = (inDegree.get(v) || 0) - 1;
      inDegree.set(v, nextDeg);
      if (nextDeg === 0) queue.push(v);
    }
  }

  // Longest-duration DP on the DAG
  const dp = new Map<string, number>();
  const bestPreds = new Map<string, string[]>();

  for (const u of topoOrder) {
    const dur = getTaskDurationDays(rollupMap.get(u));
    const preds = incoming.get(u) || [];
    let bestPrev = 0;
    const chosen: string[] = [];

    for (const p of preds) {
      const pScore = dp.get(p) ?? 0;
      if (pScore > bestPrev) {
        bestPrev = pScore;
        chosen.length = 0;
        chosen.push(p);
      } else if (pScore === bestPrev && bestPrev > 0) {
        chosen.push(p);
      }
    }

    dp.set(u, dur + bestPrev);
    if (chosen.length > 0) {
      bestPreds.set(u, chosen);
    }
  }

  let maxDuration = 0;
  for (const score of dp.values()) {
    if (score > maxDuration) maxDuration = score;
  }

  if (maxDuration > 0) {
    const backtrackStack: string[] = [];
    for (const [id, score] of dp.entries()) {
      if (score === maxDuration) {
        backtrackStack.push(id);
      }
    }

    const visitedCrit = new Set<string>();
    while (backtrackStack.length > 0) {
      const cur = backtrackStack.pop()!;
      criticalTopicIds.add(cur);
      if (visitedCrit.has(cur)) continue;
      visitedCrit.add(cur);

      const preds = bestPreds.get(cur) || [];
      for (const p of preds) {
        criticalEdgeKeys.add(dependencyEdgeKey(p, cur));
        criticalTopicIds.add(p);
        if (!visitedCrit.has(p)) {
          backtrackStack.push(p);
        }
      }
    }
  }

  return { edges, criticalTopicIds, criticalEdgeKeys };
}
