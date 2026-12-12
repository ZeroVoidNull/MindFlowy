import type { ResolvedTaskInfo, Topic, TopicFilterCriteria } from './types';
import { computeTaskRollupMap } from './taskRollup';
import { walkTopics } from './treeUtils';

export function isFilterActive(criteria: TopicFilterCriteria): boolean {
  return Boolean(
    (criteria.query && criteria.query.trim().length > 0) ||
      (criteria.markers && criteria.markers.length > 0) ||
      (criteria.labels && criteria.labels.length > 0) ||
      (criteria.taskStatuses && criteria.taskStatuses.length > 0) ||
      (criteria.priorities && criteria.priorities.length > 0) ||
      (criteria.assignee && criteria.assignee.trim().length > 0) ||
      criteria.onlyOverdue ||
      criteria.onlyWithNotes ||
      criteria.onlyWithLinks ||
      criteria.onlyWithEquations
  );
}

export interface TopicFilterEvaluation {
  active: boolean;
  matchedIds: Set<string>;
  visibleIds: Set<string>;
  totalCount: number;
}

/**
 * Evaluates multi-facet filter criteria over a sheet's topic tree.
 * `matchedIds` contains topics matching all active facets;
 * `visibleIds` includes `matchedIds` plus all ancestor paths so isolated views stay connected.
 */
export function evaluateTopicFilter(
  root: Topic,
  criteria: TopicFilterCriteria,
  rollupMap?: Map<string, ResolvedTaskInfo>
): TopicFilterEvaluation {
  const active = isFilterActive(criteria);
  const matchedIds = new Set<string>();
  const visibleIds = new Set<string>();
  let totalCount = 0;

  if (!active) {
    walkTopics(root, (t) => {
      totalCount += 1;
      matchedIds.add(t.id);
      visibleIds.add(t.id);
    });
    return { active: false, matchedIds, visibleIds, totalCount };
  }

  const tasks = rollupMap || computeTaskRollupMap(root);
  const q = criteria.query?.trim().toLowerCase() || '';
  const assigneeQ = criteria.assignee?.trim().toLowerCase() || '';

  const matchesTopic = (topic: Topic): boolean => {
    const taskInfo = tasks.get(topic.id);

    if (q) {
      const hay = [
        topic.title,
        ...(topic.labels || []),
        topic.notes?.plain || '',
        topic.notes?.markdown || '',
        topic.callout?.title || '',
        topic.task?.assignee || ''
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    if (criteria.markers && criteria.markers.length > 0) {
      const topicMarkers = topic.markers || [];
      if (!criteria.markers.some((m) => topicMarkers.includes(m))) return false;
    }

    if (criteria.labels && criteria.labels.length > 0) {
      const topicLabels = topic.labels || [];
      if (!criteria.labels.some((l) => topicLabels.includes(l))) return false;
    }

    if (criteria.taskStatuses && criteria.taskStatuses.length > 0) {
      if (!taskInfo || !criteria.taskStatuses.includes(taskInfo.status)) return false;
    }

    if (criteria.priorities && criteria.priorities.length > 0) {
      const p = topic.task?.priority ?? taskInfo?.priority;
      if (!p || !criteria.priorities.includes(p)) return false;
    }

    if (assigneeQ) {
      const a = (topic.task?.assignee || taskInfo?.assignee || '').toLowerCase();
      if (!a.includes(assigneeQ)) return false;
    }

    if (criteria.onlyOverdue) {
      if (!taskInfo?.isOverdue) return false;
    }

    if (criteria.onlyWithNotes) {
      const hasNote = Boolean(topic.notes?.plain?.trim() || topic.notes?.markdown?.trim());
      if (!hasNote) return false;
    }

    if (criteria.onlyWithLinks) {
      const hasLink = Boolean(topic.href?.trim() || topic.topicLinkId?.trim());
      if (!hasLink) return false;
    }

    if (criteria.onlyWithEquations) {
      if (!topic.equation?.latex?.trim()) return false;
    }

    return true;
  };

  const dfs = (topic: Topic): boolean => {
    totalCount += 1;
    const selfHit = matchesTopic(topic);
    if (selfHit) matchedIds.add(topic.id);

    let anyDescendantHit = false;
    for (const c of topic.children?.attached || []) {
      if (dfs(c)) anyDescendantHit = true;
    }
    for (const d of topic.children?.detached || []) {
      if (dfs(d)) anyDescendantHit = true;
    }
    for (const s of topic.children?.summary || []) {
      if (dfs(s)) anyDescendantHit = true;
    }

    if (selfHit || anyDescendantHit) {
      visibleIds.add(topic.id);
      return true;
    }
    return false;
  };

  dfs(root);
  visibleIds.add(root.id);
  return { active: true, matchedIds, visibleIds, totalCount };
}

export function collectFilterFacets(root: Topic): {
  labels: string[];
  markers: string[];
  assignees: string[];
} {
  const labels = new Set<string>();
  const markers = new Set<string>();
  const assignees = new Set<string>();
  walkTopics(root, (t) => {
    for (const lb of t.labels || []) labels.add(lb);
    for (const m of t.markers || []) markers.add(m);
    if (t.task?.assignee?.trim()) assignees.add(t.task.assignee.trim());
  });
  return {
    labels: Array.from(labels).sort(),
    markers: Array.from(markers),
    assignees: Array.from(assignees).sort()
  };
}
