import type { Topic, Workbook } from './types';
import { findTopicWithParent } from './treeUtils';

export type WorkspaceSearchField = 'title' | 'label' | 'callout' | 'notes';

export interface IndexedTopicItem {
  sheetId: string;
  sheetTitle: string;
  topicId: string;
  title: string;
  labels: string[];
  noteText: string;
  calloutTitle: string;
  breadcrumb: string[];
}

export interface WorkspaceDocIndexMeta {
  filePath: string;
  relPath?: string;
  docTitle?: string;
  updatedAt?: string;
}

export interface WorkspaceDocIndexEntry {
  filePath: string;
  relPath: string;
  docTitle: string;
  updatedAt: string;
  nodes: IndexedTopicItem[];
}

export interface WorkspaceSearchOptions {
  limit?: number;
  snippetRadius?: number;
  caseSensitive?: boolean;
}

export interface WorkspaceSearchHit {
  filePath: string;
  relPath: string;
  docTitle: string;
  sheetId: string;
  sheetTitle: string;
  topicId: string;
  title: string;
  breadcrumb: string[];
  matchedField: WorkspaceSearchField;
  matchedFields: WorkspaceSearchField[];
  snippet: string;
  score: number;
}

const FIELD_PRIORITY: readonly WorkspaceSearchField[] = ['title', 'label', 'callout', 'notes'];

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function deriveDocTitle(meta: WorkspaceDocIndexMeta, workbook: Workbook): string {
  if (meta.docTitle && meta.docTitle.trim()) {
    return meta.docTitle.trim();
  }
  const sourcePath = meta.relPath || meta.filePath || workbook.filePath || '';
  const leaf = sourcePath.split(/[/\\]/).pop() || '';
  const withoutExt = leaf.replace(/\.[^.]+$/, '').trim();
  if (withoutExt) return withoutExt;
  return workbook.sheets[0]?.rootTopic?.title?.trim() || workbook.sheets[0]?.title?.trim() || 'Untitled';
}

function extractNoteText(topic: Topic): string {
  const plain = topic.notes?.plain ? normalizeWhitespace(topic.notes.plain) : '';
  if (plain) return plain;
  const md = topic.notes?.markdown ? normalizeWhitespace(topic.notes.markdown) : '';
  return md;
}

/**
 * Walks every sheet and topic (attached, detached, summary) in `workbook`
 * to produce a lightweight, framework-free full-text search index entry.
 */
export function extractDocSearchIndex(
  workbook: Workbook,
  meta: WorkspaceDocIndexMeta
): WorkspaceDocIndexEntry {
  const nodes: IndexedTopicItem[] = [];
  const docTitle = deriveDocTitle(meta, workbook);
  const relPath = meta.relPath ?? meta.filePath;
  const updatedAt = meta.updatedAt ?? '';

  for (const sheet of workbook.sheets || []) {
    if (!sheet?.rootTopic) continue;
    const visited = new Set<Topic>();

    const visit = (topic: Topic, ancestors: string[]): void => {
      if (!topic || visited.has(topic)) return;
      visited.add(topic);

      const title = (topic.title || '').trim();
      const labels = (topic.labels || [])
        .map((lbl) => (typeof lbl === 'string' ? lbl.trim() : ''))
        .filter(Boolean);
      const noteText = extractNoteText(topic);
      const calloutTitle = (topic.callout?.title || '').trim();

      nodes.push({
        sheetId: sheet.id,
        sheetTitle: sheet.title || '',
        topicId: topic.id,
        title,
        labels,
        noteText,
        calloutTitle,
        breadcrumb: ancestors
      });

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

  return {
    filePath: meta.filePath,
    relPath,
    docTitle,
    updatedAt,
    nodes
  };
}

function buildMatchSnippet(
  rawText: string,
  tokens: readonly string[],
  radius: number,
  caseSensitive: boolean
): string {
  const clean = normalizeWhitespace(rawText);
  if (!clean) return '';

  const maxLen = Math.max(24, radius * 2 + 24);
  if (clean.length <= maxLen) return clean;

  const haystack = caseSensitive ? clean : clean.toLowerCase();
  let earliestIdx = -1;
  let matchedLen = 0;

  for (const tok of tokens) {
    const idx = haystack.indexOf(tok);
    if (idx !== -1 && (earliestIdx === -1 || idx < earliestIdx)) {
      earliestIdx = idx;
      matchedLen = tok.length;
    }
  }

  if (earliestIdx === -1) {
    return `${clean.slice(0, maxLen).trimEnd()}…`;
  }

  let start = Math.max(0, earliestIdx - radius);
  let end = Math.min(clean.length, earliestIdx + matchedLen + radius);

  // Snap boundaries softly to nearby word breaks when available
  if (start > 0) {
    const spaceAfter = clean.indexOf(' ', start);
    if (spaceAfter !== -1 && spaceAfter < earliestIdx && spaceAfter - start <= 10) {
      start = spaceAfter + 1;
    }
  }
  if (end < clean.length) {
    const spaceBefore = clean.lastIndexOf(' ', end);
    if (spaceBefore > earliestIdx + matchedLen && end - spaceBefore <= 10) {
      end = spaceBefore;
    }
  }

  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

/**
 * Multi-term tokenized search across indexed workspace documents with relevance scoring:
 * exact title > title prefix/substring > label > callout > notes.
 */
export function searchWorkspaceIndex(
  entries: readonly WorkspaceDocIndexEntry[],
  query: string,
  opts: WorkspaceSearchOptions = {}
): WorkspaceSearchHit[] {
  const trimmed = (query || '').trim();
  if (!trimmed) return [];

  const caseSensitive = Boolean(opts.caseSensitive);
  const limit = opts.limit ?? 50;
  const snippetRadius = opts.snippetRadius ?? 42;
  if (limit <= 0) return [];

  const normalize = (s: string) => (caseSensitive ? s : s.toLowerCase());
  const rawTokens = trimmed.split(/\s+/).filter(Boolean);
  if (rawTokens.length === 0) return [];

  const tokens: string[] = [];
  const seenTokens = new Set<string>();
  for (const raw of rawTokens) {
    const tok = normalize(raw);
    if (!seenTokens.has(tok)) {
      seenTokens.add(tok);
      tokens.push(tok);
    }
  }

  const normalizedQuery = normalize(rawTokens.join(' '));
  const hits: WorkspaceSearchHit[] = [];

  for (const entry of entries) {
    for (const item of entry.nodes) {
      const titleNorm = normalize(item.title);
      const labelsNorm = item.labels.map(normalize);
      const calloutNorm = normalize(item.calloutTitle);
      const noteNorm = normalize(item.noteText);

      let score = 0;
      let allTokensMatched = true;
      let allTokensInTitle = true;
      const matchedFieldSet = new Set<WorkspaceSearchField>();
      const nonTitleOnlyTokens: Array<{ token: string; field: Exclude<WorkspaceSearchField, 'title'> }> = [];

      for (const tok of tokens) {
        const inTitle = titleNorm.length > 0 && titleNorm.includes(tok);
        const matchingLabelIdx = labelsNorm.findIndex((lbl) => lbl.includes(tok));
        const inLabel = matchingLabelIdx !== -1;
        const inCallout = calloutNorm.length > 0 && calloutNorm.includes(tok);
        const inNotes = noteNorm.length > 0 && noteNorm.includes(tok);

        if (!inTitle && !inLabel && !inCallout && !inNotes) {
          allTokensMatched = false;
          break;
        }

        if (inTitle) {
          matchedFieldSet.add('title');
          if (titleNorm === tok) {
            score += 120;
          } else if (titleNorm.startsWith(tok)) {
            score += 90;
          } else {
            score += 70;
          }
        } else {
          allTokensInTitle = false;
          if (inLabel) {
            matchedFieldSet.add('label');
            score += labelsNorm[matchingLabelIdx] === tok ? 45 : 35;
            nonTitleOnlyTokens.push({ token: tok, field: 'label' });
          } else if (inCallout) {
            matchedFieldSet.add('callout');
            score += 22;
            nonTitleOnlyTokens.push({ token: tok, field: 'callout' });
          } else {
            matchedFieldSet.add('notes');
            score += 10;
            nonTitleOnlyTokens.push({ token: tok, field: 'notes' });
          }
        }
      }

      if (!allTokensMatched) continue;

      // Whole-query phrase & field-cohesion bonuses preserve strict tier ordering:
      // exact title > title prefix/substring > label > callout > notes
      if (titleNorm === normalizedQuery) {
        score += 1000;
      } else if (titleNorm.startsWith(normalizedQuery)) {
        score += 400;
      } else if (titleNorm.includes(normalizedQuery)) {
        score += 250;
      } else if (allTokensInTitle) {
        score += 150;
      } else if (labelsNorm.some((lbl) => lbl === normalizedQuery)) {
        score += 40;
      } else if (labelsNorm.some((lbl) => lbl.includes(normalizedQuery))) {
        score += 20;
      } else if (calloutNorm.includes(normalizedQuery)) {
        score += 12;
      } else if (noteNorm.includes(normalizedQuery)) {
        score += 5;
      }

      const matchedFields = FIELD_PRIORITY.filter((f) => matchedFieldSet.has(f));
      const matchedField = matchedFields[0] ?? 'notes';

      let snippet = '';
      if (matchedField === 'title') {
        if (nonTitleOnlyTokens.length > 0) {
          const secondary = nonTitleOnlyTokens[0];
          if (secondary.field === 'label') {
            const matchedLabels = item.labels.filter((lbl) =>
              nonTitleOnlyTokens.some((nt) => normalize(lbl).includes(nt.token))
            );
            snippet = matchedLabels.join(', ') || buildMatchSnippet(item.title, tokens, snippetRadius, caseSensitive);
          } else if (secondary.field === 'callout') {
            snippet = buildMatchSnippet(item.calloutTitle, [secondary.token], snippetRadius, caseSensitive);
          } else {
            snippet = buildMatchSnippet(item.noteText, [secondary.token], snippetRadius, caseSensitive);
          }
        } else {
          snippet = buildMatchSnippet(item.title, tokens, snippetRadius, caseSensitive);
        }
      } else if (matchedField === 'label') {
        const matchedLabels = item.labels.filter((lbl) => {
          const ln = normalize(lbl);
          return tokens.some((tok) => ln.includes(tok));
        });
        snippet = matchedLabels.join(', ') || item.labels.join(', ');
      } else if (matchedField === 'callout') {
        snippet = buildMatchSnippet(item.calloutTitle, tokens, snippetRadius, caseSensitive);
      } else {
        snippet = buildMatchSnippet(item.noteText, tokens, snippetRadius, caseSensitive);
      }

      hits.push({
        filePath: entry.filePath,
        relPath: entry.relPath,
        docTitle: entry.docTitle,
        sheetId: item.sheetId,
        sheetTitle: item.sheetTitle,
        topicId: item.topicId,
        title: item.title,
        breadcrumb: item.breadcrumb,
        matchedField,
        matchedFields,
        snippet,
        score
      });
    }
  }

  hits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.title.length !== b.title.length) return a.title.length - b.title.length;
    const docCmp = a.docTitle.localeCompare(b.docTitle);
    if (docCmp !== 0) return docCmp;
    const sheetCmp = a.sheetTitle.localeCompare(b.sheetTitle);
    if (sheetCmp !== 0) return sheetCmp;
    return a.topicId.localeCompare(b.topicId);
  });

  return hits.slice(0, limit);
}

export interface ResolvedSearchHitTarget {
  sheetId: string;
  topicId: string;
}

/**
 * Resolves a search hit to an actual `(sheetId, topicId)` inside a live `workbook`.
 * 1. Exact ID lookup (checking `hit.sheetId` first, then all sheets) for persistent-ID formats (.mm, .xmind, .canvas).
 * 2. Structural fallback by `(sheetTitle, breadcrumb, title)` for formats whose importers
 *    generate fresh random topic/sheet IDs on each import (.md, .opml).
 */
export function resolveSearchHitTarget(
  workbook: Workbook,
  hit: Pick<WorkspaceSearchHit, 'sheetId' | 'sheetTitle' | 'topicId' | 'title' | 'breadcrumb'>
): ResolvedSearchHitTarget | null {
  const sheets = workbook.sheets || [];
  if (sheets.length === 0) return null;

  // 1. Exact ID match: preferred sheet first, then fallback across all sheets
  if (hit.sheetId) {
    const preferredSheet = sheets.find((s) => s.id === hit.sheetId);
    if (preferredSheet && findTopicWithParent(preferredSheet.rootTopic, hit.topicId)) {
      return { sheetId: preferredSheet.id, topicId: hit.topicId };
    }
  }
  for (const sheet of sheets) {
    if (findTopicWithParent(sheet.rootTopic, hit.topicId)) {
      return { sheetId: sheet.id, topicId: hit.topicId };
    }
  }

  // 2. Structural fallback by title + breadcrumb + sheetTitle
  const targetTitle = hit.title.trim();
  const targetTitleLower = targetTitle.toLowerCase();
  const indexed = extractDocSearchIndex(workbook, { filePath: workbook.filePath || '' });

  let candidates = indexed.nodes.filter((n) => n.title.trim() === targetTitle);
  if (candidates.length === 0 && targetTitleLower) {
    candidates = indexed.nodes.filter((n) => n.title.trim().toLowerCase() === targetTitleLower);
  }
  if (candidates.length === 0) return null;

  let bestNode = candidates[0];
  let bestScore = -1;
  const hitBread = hit.breadcrumb || [];
  const hitSheetTitle = (hit.sheetTitle || '').trim();

  for (const node of candidates) {
    let score = 0;
    if (
      node.breadcrumb.length === hitBread.length &&
      node.breadcrumb.every((seg, idx) => seg === hitBread[idx])
    ) {
      score += 100;
    } else if (
      hitBread.length > 0 &&
      node.breadcrumb.length > 0 &&
      node.breadcrumb[node.breadcrumb.length - 1] === hitBread[hitBread.length - 1]
    ) {
      score += 25;
    }
    if (hitSheetTitle && node.sheetTitle.trim() === hitSheetTitle) {
      score += 40;
    }
    if (score > bestScore) {
      bestScore = score;
      bestNode = node;
    }
  }

  return { sheetId: bestNode.sheetId, topicId: bestNode.topicId };
}
