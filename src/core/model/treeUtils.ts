import { makeId } from './factory';
import type { LayoutNode, Sheet, Topic } from './types';

export interface FoundTopic {
  topic: Topic;
  parent: Topic | null;
  index: number;
  container: 'root' | 'attached' | 'detached' | 'summary';
}

export function findTopicWithParent(
  root: Topic,
  targetId: string,
  parent: Topic | null = null,
  index = -1,
  container: FoundTopic['container'] = 'root'
): FoundTopic | null {
  if (root.id === targetId) {
    return { topic: root, parent, index, container };
  }

  const attached = root.children?.attached || [];
  for (let i = 0; i < attached.length; i++) {
    const found = findTopicWithParent(attached[i], targetId, root, i, 'attached');
    if (found) return found;
  }

  const detached = root.children?.detached || [];
  for (let i = 0; i < detached.length; i++) {
    const found = findTopicWithParent(detached[i], targetId, root, i, 'detached');
    if (found) return found;
  }

  const summary = root.children?.summary || [];
  for (let i = 0; i < summary.length; i++) {
    const found = findTopicWithParent(summary[i], targetId, root, i, 'summary');
    if (found) return found;
  }

  return null;
}

export function walkTopics(root: Topic, visitor: (topic: Topic, depth: number, parent: Topic | null) => void, depth = 0, parent: Topic | null = null): void {
  visitor(root, depth, parent);
  for (const c of root.children?.attached || []) {
    walkTopics(c, visitor, depth + 1, root);
  }
  for (const d of root.children?.detached || []) {
    walkTopics(d, visitor, depth + 1, root);
  }
  for (const s of root.children?.summary || []) {
    walkTopics(s, visitor, depth + 1, root);
  }
}

export function countTopics(root: Topic, includeRoot = true): number {
  let count = includeRoot ? 1 : 0;
  for (const c of root.children?.attached || []) {
    count += countTopics(c, true);
  }
  for (const d of root.children?.detached || []) {
    count += countTopics(d, true);
  }
  for (const s of root.children?.summary || []) {
    count += countTopics(s, true);
  }
  return count;
}

/**
 * Returns the ordered path from root down to targetId (inclusive), or null if not found.
 */
export function findTopicPath(root: Topic, targetId: string): Topic[] | null {
  if (root.id === targetId) return [root];
  for (const c of root.children?.attached || []) {
    const sub = findTopicPath(c, targetId);
    if (sub) return [root, ...sub];
  }
  for (const d of root.children?.detached || []) {
    const sub = findTopicPath(d, targetId);
    if (sub) return [root, ...sub];
  }
  for (const s of root.children?.summary || []) {
    const sub = findTopicPath(s, targetId);
    if (sub) return [root, ...sub];
  }
  return null;
}

/**
 * Computes total topic count and non-whitespace character count across a topic tree.
 */
export function computeTopicTreeStats(root: Topic): { topicCount: number; charCount: number } {
  let topicCount = 0;
  let charCount = 0;
  walkTopics(root, (topic) => {
    topicCount += 1;
    charCount += topic.title.replace(/\s+/g, '').length;
    if (topic.notes?.plain) {
      charCount += topic.notes.plain.replace(/\s+/g, '').length;
    }
  });
  return { topicCount, charCount };
}

/**
 * Constructs a virtual drilled Sheet view rooted at drillRootTopicId (if valid and non-root),
 * keeping only relationships whose endpoints are both inside the drilled branch.
 */
export function buildDrilledSheet(
  sheet: Sheet,
  drillRootTopicId: string | null
): { effectiveSheet: Sheet; breadcrumb: Topic[]; isDrilled: boolean } {
  if (!drillRootTopicId || drillRootTopicId === sheet.rootTopic.id) {
    return { effectiveSheet: sheet, breadcrumb: [sheet.rootTopic], isDrilled: false };
  }
  const path = findTopicPath(sheet.rootTopic, drillRootTopicId);
  if (!path || path.length <= 1) {
    return { effectiveSheet: sheet, breadcrumb: [sheet.rootTopic], isDrilled: false };
  }
  const targetRoot = path[path.length - 1];
  const memberIds = new Set<string>();
  walkTopics(targetRoot, (t) => memberIds.add(t.id));

  const effectiveRoot: Topic = {
    ...targetRoot,
    folded: false,
    structure: targetRoot.structure || sheet.rootTopic.structure || 'mind-map'
  };

  const effectiveSheet: Sheet = {
    ...sheet,
    rootTopic: effectiveRoot,
    relationships: sheet.relationships.filter(
      (r) => memberIds.has(r.end1Id) && memberIds.has(r.end2Id)
    )
  };
  return { effectiveSheet, breadcrumb: path, isDrilled: true };
}

export function cloneSubtreeWithNewIds(topic: Topic): Topic {
  const summaryIdMap = new Map<string, string>();
  const clonedSummary = (topic.children?.summary || []).map((s) => {
    const cloned = cloneSubtreeWithNewIds(s);
    summaryIdMap.set(s.id, cloned.id);
    return cloned;
  });

  return {
    ...structuredClone(topic),
    id: makeId('t'),
    children: {
      attached: (topic.children?.attached || []).map(cloneSubtreeWithNewIds),
      detached: (topic.children?.detached || []).map(cloneSubtreeWithNewIds),
      summary: clonedSummary
    },
    boundaries: (topic.boundaries || []).map((b) => ({ ...b, id: makeId('bnd') })),
    summaries: (topic.summaries || []).map((s) => ({
      ...s,
      id: makeId('sum'),
      topicId: summaryIdMap.get(s.topicId) || s.topicId
    }))
  };
}

export function isDescendant(ancestor: Topic, candidateId: string): boolean {
  if (ancestor.id === candidateId) return true;
  for (const c of ancestor.children?.attached || []) {
    if (isDescendant(c, candidateId)) return true;
  }
  for (const s of ancestor.children?.summary || []) {
    if (isDescendant(s, candidateId)) return true;
  }
  for (const d of ancestor.children?.detached || []) {
    if (isDescendant(d, candidateId)) return true;
  }
  return false;
}

export function canMoveTopic(root: Topic, sourceId: string, targetParentId: string): boolean {
  if (sourceId === root.id) return false;
  if (sourceId === targetParentId) return false;
  const sourceFound = findTopicWithParent(root, sourceId);
  if (!sourceFound || sourceFound.container === 'summary') return false;
  if (isDescendant(sourceFound.topic, targetParentId)) return false;
  return true;
}

export function reconcileRangesAfterRemove(parent: Topic, removedIndex: number): void {
  const maxLen = parent.children.attached.length;
  if (parent.boundaries) {
    parent.boundaries = parent.boundaries
      .map((b): typeof b | null => {
        let [start, end] = b.range;
        if (removedIndex < start) {
          start -= 1;
          end -= 1;
        } else if (removedIndex >= start && removedIndex <= end) {
          end -= 1;
        }
        if (start > end || start < 0 || end >= maxLen) return null;
        return { ...b, range: [start, end] };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }
  if (parent.summaries) {
    const removedSummaryTopicIds = new Set<string>();
    parent.summaries = parent.summaries
      .map((s): typeof s | null => {
        let [start, end] = s.range;
        if (removedIndex < start) {
          start -= 1;
          end -= 1;
        } else if (removedIndex >= start && removedIndex <= end) {
          end -= 1;
        }
        if (start > end || start < 0 || end >= maxLen) {
          removedSummaryTopicIds.add(s.topicId);
          return null;
        }
        return { ...s, range: [start, end] };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    if (removedSummaryTopicIds.size > 0 && parent.children.summary) {
      parent.children.summary = parent.children.summary.filter((st) => !removedSummaryTopicIds.has(st.id));
    }
  }
}

export function moveTopic(
  root: Topic,
  sourceId: string,
  targetId: string,
  position: 'inside' | 'before' | 'after',
  preferredSide?: 'left' | 'right'
): boolean {
  const sourceFound = findTopicWithParent(root, sourceId);
  const targetFound = findTopicWithParent(root, targetId);
  if (!sourceFound || !targetFound || !sourceFound.parent) return false;

  const destParent = position === 'inside' ? targetFound.topic : targetFound.parent;
  if (!destParent) return false;
  if (!canMoveTopic(root, sourceId, destParent.id)) return false;

  // Remove from old parent
  const oldParent = sourceFound.parent;
  let moved: Topic | undefined;
  if (sourceFound.container === 'detached') {
    moved = oldParent.children.detached?.splice(sourceFound.index, 1)[0];
  } else if (sourceFound.container === 'attached') {
    moved = oldParent.children.attached.splice(sourceFound.index, 1)[0];
    reconcileRangesAfterRemove(oldParent, sourceFound.index);
  }
  if (!moved) return false;

  delete moved.position;

  if (position === 'inside') {
    if (destParent.id === root.id && preferredSide) {
      moved.side = preferredSide;
    } else if (destParent.id !== root.id) {
      delete moved.side;
    }
    destParent.folded = false;
    destParent.children.attached.push(moved);
    return true;
  }

  if (destParent.id === root.id) {
    if (targetFound.topic.side) {
      moved.side = targetFound.topic.side;
    } else {
      delete moved.side;
    }
  } else {
    delete moved.side;
  }

  // Insert before or after target in destParent.children.attached
  const targetIdx = destParent.children.attached.findIndex((c) => c.id === targetId);
  if (targetIdx === -1) {
    destParent.children.attached.push(moved);
    return true;
  }
  const insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
  destParent.children.attached.splice(insertIdx, 0, moved);
  return true;
}

export function findNearestNodeInDirection(
  nodes: LayoutNode[],
  currentId: string,
  direction: 'up' | 'down' | 'left' | 'right'
): string | null {
  const current = nodes.find((n) => n.id === currentId);
  if (!current) return nodes[0]?.id ?? null;

  let bestId: string | null = null;
  let bestScore = Infinity;

  for (const cand of nodes) {
    if (cand.id === currentId) continue;
    const dx = cand.x - current.x;
    const dy = cand.y - current.y;

    let valid = false;
    let primary = 0;
    let secondary = 0;

    if (direction === 'left' && dx < -10) {
      valid = true;
      primary = -dx;
      secondary = Math.abs(dy);
    } else if (direction === 'right' && dx > 10) {
      valid = true;
      primary = dx;
      secondary = Math.abs(dy);
    } else if (direction === 'up' && dy < -8) {
      valid = true;
      primary = -dy;
      secondary = Math.abs(dx);
    } else if (direction === 'down' && dy > 8) {
      valid = true;
      primary = dy;
      secondary = Math.abs(dx);
    }

    if (!valid) continue;
    const score = primary + secondary * 1.85;
    if (score < bestScore) {
      bestScore = score;
      bestId = cand.id;
    }
  }

  return bestId;
}

export function parseIndentedTextToTopics(text: string): Topic[] {
  const rawLines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\t/g, '  '))
    .filter((line) => line.trim().length > 0);
  if (rawLines.length === 0) return [];

  const roots: Topic[] = [];
  const stack: Array<{ indent: number; topic: Topic }> = [];

  for (const raw of rawLines) {
    const indent = raw.search(/\S/);
    const cleanTitle = raw.trim().replace(/^[-*•+]\s+/, '').replace(/^#+\s+/, '');
    if (!cleanTitle) continue;
    const node: Topic = {
      id: makeId('t'),
      title: cleanTitle,
      children: { attached: [] }
    };

    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1].topic.children.attached.push(node);
    }
    stack.push({ indent, topic: node });
  }

  return roots;
}

export function pruneDescendantTopicIds(root: Topic, ids: readonly string[]): string[] {
  const idSet = new Set(ids);
  if (idSet.size <= 1) return Array.from(idSet);

  const result: string[] = [];
  const visit = (topic: Topic, ancestorSelected: boolean) => {
    const isSelected = idSet.has(topic.id);
    if (isSelected && !ancestorSelected) {
      result.push(topic.id);
    }
    const nextAncestorSelected = ancestorSelected || isSelected;
    for (const c of topic.children?.attached || []) {
      visit(c, nextAncestorSelected);
    }
    for (const d of topic.children?.detached || []) {
      visit(d, nextAncestorSelected);
    }
    for (const s of topic.children?.summary || []) {
      visit(s, nextAncestorSelected);
    }
  };
  visit(root, false);
  return result;
}
