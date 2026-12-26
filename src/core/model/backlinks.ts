import type { Topic, Workbook } from './types';

export interface ParsedTopicLinkRef {
  sheetId?: string;
  topicId: string;
}

export interface TopicBacklinkItem {
  sourceSheetId: string;
  sourceSheetTitle: string;
  sourceTopicId: string;
  sourceTitle: string;
  breadcrumb: string[];
}

/**
 * Parses internal topic link references across all supported MindFlowy / XMind formats:
 * - bare topic id: `t_123`
 * - sheet hash ref: `sheet_1#t_123`
 * - sheet double-colon ref: `sheet_1::t_123`
 * - XMind internal URI: `xmind:#t_123` (or `xmind:#sheet_1#t_123` / `#t_123`)
 */
export function parseTopicLinkRef(rawRef: string | undefined | null): ParsedTopicLinkRef | null {
  if (typeof rawRef !== 'string') return null;
  let clean = rawRef.trim();
  if (!clean) return null;

  if (/^xmind:/i.test(clean)) {
    clean = clean.slice('xmind:'.length).trim();
  }
  if (clean.startsWith('#')) {
    clean = clean.slice(1).trim();
  }
  if (!clean) return null;

  const colonIdx = clean.indexOf('::');
  if (colonIdx !== -1) {
    const sheetPart = clean.slice(0, colonIdx).trim();
    const topicPart = clean.slice(colonIdx + 2).trim();
    if (!topicPart) return null;
    return sheetPart ? { sheetId: sheetPart, topicId: topicPart } : { topicId: topicPart };
  }

  const hashIdx = clean.indexOf('#');
  if (hashIdx !== -1) {
    const sheetPart = clean.slice(0, hashIdx).trim();
    const topicPart = clean.slice(hashIdx + 1).trim();
    if (!topicPart) return null;
    return sheetPart ? { sheetId: sheetPart, topicId: topicPart } : { topicId: topicPart };
  }

  return { topicId: clean };
}

function collectSheetTopicIds(root: Topic | undefined): Set<string> {
  const ids = new Set<string>();
  if (!root) return ids;
  const visited = new Set<Topic>();

  const visit = (topic: Topic): void => {
    if (!topic || visited.has(topic)) return;
    visited.add(topic);
    if (topic.id) ids.add(topic.id);
    const children = topic.children;
    if (!children) return;
    for (const c of children.attached || []) visit(c);
    for (const d of children.detached || []) visit(d);
    for (const s of children.summary || []) visit(s);
  };

  visit(root);
  return ids;
}

/**
 * Scans every sheet in `workbook` for topics referencing `targetTopicId` via `topicLinkId`.
 * Guards cleanly against self-links, duplicate entries, and cyclic topic graphs.
 */
export function collectTopicBacklinks(
  workbook: Workbook,
  targetTopicId: string,
  targetSheetId?: string
): TopicBacklinkItem[] {
  const cleanTargetId = (targetTopicId || '').trim();
  if (!cleanTargetId) return [];

  const sheets = workbook.sheets || [];
  const sheetsContainingTarget = new Set<string>();
  for (const sheet of sheets) {
    if (collectSheetTopicIds(sheet.rootTopic).has(cleanTargetId)) {
      sheetsContainingTarget.add(sheet.id);
    }
  }

  const resolvedTargetSheetId =
    targetSheetId ??
    (sheetsContainingTarget.size === 1 ? Array.from(sheetsContainingTarget)[0] : undefined);

  const results: TopicBacklinkItem[] = [];
  const seenSources = new Set<string>();

  for (const sheet of sheets) {
    if (!sheet?.rootTopic) continue;
    const visited = new Set<Topic>();

    const visit = (topic: Topic, ancestors: string[]): void => {
      if (!topic || visited.has(topic)) return;
      visited.add(topic);

      const title = (topic.title || '').trim();

      if (topic.topicLinkId && topic.id !== cleanTargetId) {
        const parsed = parseTopicLinkRef(topic.topicLinkId);
        if (parsed && parsed.topicId === cleanTargetId) {
          const explicitlyTargetsOtherSheetWithId =
            Boolean(parsed.sheetId) &&
            Boolean(resolvedTargetSheetId) &&
            parsed.sheetId !== resolvedTargetSheetId &&
            sheetsContainingTarget.has(parsed.sheetId!);

          if (!explicitlyTargetsOtherSheetWithId) {
            const dedupeKey = `${sheet.id}::${topic.id}`;
            if (!seenSources.has(dedupeKey)) {
              seenSources.add(dedupeKey);
              results.push({
                sourceSheetId: sheet.id,
                sourceSheetTitle: sheet.title || '',
                sourceTopicId: topic.id,
                sourceTitle: topic.title || '',
                breadcrumb: ancestors
              });
            }
          }
        }
      }

      const nextAncestors = title ? [...ancestors, title] : ancestors;
      const children = topic.children;
      if (!children) return;

      for (const child of children.attached || []) {
        visit(child, nextAncestors);
      }
      for (const detached of children.detached || []) {
        visit(detached, nextAncestors);
      }
      for (const summary of children.summary || []) {
        visit(summary, nextAncestors);
      }
    };

    visit(sheet.rootTopic, []);
  }

  return results;
}
