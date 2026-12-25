import type { Topic, Workbook } from './types';

export interface TopicDiffEntry {
  kind: 'added' | 'removed' | 'modified';
  sheetTitle: string;
  topicId: string;
  title: string;
  previousTitle?: string;
  changes?: string[];
}

export interface WorkbookDiffSummary {
  addedCount: number;
  removedCount: number;
  modifiedCount: number;
  entries: TopicDiffEntry[];
}

interface IndexedTopic {
  sheetTitle: string;
  topic: Topic;
  parentId: string | null;
  parentTitle: string;
  container: 'root' | 'attached' | 'detached' | 'summary';
}

function collectTopicMap(wb: Workbook): Map<string, IndexedTopic> {
  const map = new Map<string, IndexedTopic>();
  for (const sheet of wb.sheets) {
    const visit = (
      topic: Topic,
      parent: Topic | null,
      container: IndexedTopic['container']
    ) => {
      map.set(topic.id, {
        sheetTitle: sheet.title,
        topic,
        parentId: parent ? parent.id : null,
        parentTitle: parent ? parent.title : '',
        container
      });
      for (const c of topic.children?.attached || []) {
        visit(c, topic, 'attached');
      }
      for (const d of topic.children?.detached || []) {
        visit(d, topic, 'detached');
      }
      for (const s of topic.children?.summary || []) {
        visit(s, topic, 'summary');
      }
    };
    visit(sheet.rootTopic, null, 'root');
  }
  return map;
}

/**
 * Compares two MindFlowy Workbooks (e.g. an older snapshot vs the current live workbook)
 * and computes added, removed, and modified topic entries.
 */
export function diffWorkbooks(older: Workbook, newer: Workbook): WorkbookDiffSummary {
  const oldMap = collectTopicMap(older);
  const newMap = collectTopicMap(newer);

  const entries: TopicDiffEntry[] = [];
  let addedCount = 0;
  let removedCount = 0;
  let modifiedCount = 0;

  for (const [id, cur] of newMap.entries()) {
    const prev = oldMap.get(id);
    if (!prev) {
      addedCount += 1;
      entries.push({
        kind: 'added',
        sheetTitle: cur.sheetTitle,
        topicId: id,
        title: cur.topic.title
      });
      continue;
    }

    const changes: string[] = [];
    if (prev.topic.title !== cur.topic.title) {
      changes.push(`title: "${prev.topic.title}" → "${cur.topic.title}"`);
    }
    if (prev.parentId !== cur.parentId || prev.container !== cur.container) {
      changes.push(cur.parentTitle ? `moved → "${cur.parentTitle}"` : 'moved');
    }
    if ((prev.topic.notes?.plain || '') !== (cur.topic.notes?.plain || '')) {
      changes.push('notes');
    }
    if ((prev.topic.labels || []).join(',') !== (cur.topic.labels || []).join(',')) {
      changes.push('labels');
    }
    if ((prev.topic.markers || []).join(',') !== (cur.topic.markers || []).join(',')) {
      changes.push('markers');
    }
    if (JSON.stringify(prev.topic.task || null) !== JSON.stringify(cur.topic.task || null)) {
      changes.push('task');
    }
    if ((prev.topic.callout?.title || '') !== (cur.topic.callout?.title || '')) {
      changes.push('callout');
    }
    if ((prev.topic.equation?.latex || '') !== (cur.topic.equation?.latex || '')) {
      changes.push('equation');
    }

    if (changes.length > 0) {
      modifiedCount += 1;
      entries.push({
        kind: 'modified',
        sheetTitle: cur.sheetTitle,
        topicId: id,
        title: cur.topic.title,
        previousTitle: prev.topic.title !== cur.topic.title ? prev.topic.title : undefined,
        changes
      });
    }
  }

  for (const [id, prev] of oldMap.entries()) {
    if (!newMap.has(id)) {
      removedCount += 1;
      entries.push({
        kind: 'removed',
        sheetTitle: prev.sheetTitle,
        topicId: id,
        title: prev.topic.title
      });
    }
  }

  return { addedCount, removedCount, modifiedCount, entries };
}
