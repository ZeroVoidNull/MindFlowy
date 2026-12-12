import { findTopicWithParent } from '../model/treeUtils';
import type { Sheet, Topic } from '../model/types';

export interface TranslatableTopicItem {
  id: string;
  title: string;
  note?: string;
}

export interface TopicContextBundle {
  sheetTitle: string;
  structure: string;
  targetTopic: Topic;
  ancestorPath: string[];
  siblings: string[];
  existingChildren: string[];
  outlineText: string;
  formattedPromptContext: string;
}

function findAncestorTitles(root: Topic, targetId: string, path: string[] = []): string[] | null {
  if (root.id === targetId) return path;
  for (const child of root.children?.attached || []) {
    const res = findAncestorTitles(child, targetId, [...path, root.title]);
    if (res) return res;
  }
  for (const det of root.children?.detached || []) {
    const res = findAncestorTitles(det, targetId, [...path, root.title]);
    if (res) return res;
  }
  for (const sum of root.children?.summary || []) {
    const res = findAncestorTitles(sum, targetId, [...path, root.title]);
    if (res) return res;
  }
  return null;
}

export function serializeSheetOutline(sheet: Sheet, maxChars = 4200): string {
  const lines: string[] = [];
  let charCount = 0;
  let truncated = false;

  const walk = (topic: Topic, depth: number) => {
    if (truncated) return;
    const indent = '  '.repeat(depth);
    const notePreview = topic.notes?.plain
      ? ` [Note: ${topic.notes.plain.replace(/\s+/g, ' ').slice(0, 80)}]`
      : '';
    const labelsPreview =
      topic.labels && topic.labels.length > 0 ? ` {${topic.labels.join(', ')}}` : '';
    const line = `${indent}- ${topic.title.replace(/\r?\n/g, ' ')}${labelsPreview}${notePreview}`;
    if (charCount + line.length + 1 > maxChars) {
      truncated = true;
      return;
    }
    lines.push(line);
    charCount += line.length + 1;
    for (const child of topic.children?.attached || []) {
      walk(child, depth + 1);
    }
  };

  walk(sheet.rootTopic, 0);
  if (truncated) {
    lines.push('... (outline truncated for context budget)');
  }
  return lines.join('\n');
}

export function buildTopicContext(
  sheet: Sheet,
  topicId: string,
  maxChars = 4800
): TopicContextBundle {
  const found = findTopicWithParent(sheet.rootTopic, topicId);
  const targetTopic = found?.topic || sheet.rootTopic;
  const ancestorPath = findAncestorTitles(sheet.rootTopic, targetTopic.id) || [];
  const siblings = (found?.parent?.children.attached || [])
    .filter((s) => s.id !== targetTopic.id)
    .map((s) => s.title)
    .slice(0, 12);
  const existingChildren = (targetTopic.children?.attached || []).map((c) => c.title).slice(0, 20);
  const structure = sheet.rootTopic.structure || 'mind-map';
  const outlineText = serializeSheetOutline(sheet, maxChars);

  const parts: string[] = [
    `Sheet Title: ${sheet.title}`,
    `Map Structure: ${structure}`,
    `Selected Topic: "${targetTopic.title}"`,
    ancestorPath.length > 0 ? `Ancestor Path: ${ancestorPath.join(' > ')}` : 'Ancestor Path: (Root Topic)',
    siblings.length > 0 ? `Sibling Topics: ${siblings.join(' | ')}` : '',
    existingChildren.length > 0 ? `Existing Subtopics: ${existingChildren.join(' | ')}` : 'Existing Subtopics: (None)',
    targetTopic.notes?.plain ? `Selected Topic Note: ${targetTopic.notes.plain}` : '',
    targetTopic.labels?.length ? `Selected Topic Labels: ${targetTopic.labels.join(', ')}` : '',
    '',
    'Full Sheet Outline:',
    outlineText
  ].filter(Boolean);

  return {
    sheetTitle: sheet.title,
    structure,
    targetTopic,
    ancestorPath,
    siblings,
    existingChildren,
    outlineText,
    formattedPromptContext: parts.join('\n')
  };
}

export function collectTranslatableTopics(
  root: Topic,
  targetTopicId: string,
  scope: 'branch' | 'sheet'
): TranslatableTopicItem[] {
  const startNode =
    scope === 'sheet'
      ? root
      : findTopicWithParent(root, targetTopicId)?.topic || root;

  const items: TranslatableTopicItem[] = [];
  const visit = (t: Topic) => {
    items.push({
      id: t.id,
      title: t.title,
      ...(t.notes?.plain ? { note: t.notes.plain } : {})
    });
    for (const c of t.children?.attached || []) visit(c);
    for (const s of t.children?.summary || []) visit(s);
    if (scope === 'sheet' && t.id === root.id) {
      for (const d of t.children?.detached || []) visit(d);
    }
  };

  visit(startNode);
  return items;
}
