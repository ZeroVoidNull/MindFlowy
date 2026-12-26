import type { Topic, TopicComment, Workbook } from './types';

export interface CommentContentToken {
  type: 'text' | 'mention';
  text: string;
  handle?: string;
}

export interface WorkbookCommentEntry {
  sheetId: string;
  sheetTitle: string;
  topicId: string;
  topicTitle: string;
  breadcrumb: string[];
  comment: TopicComment;
  replies: TopicComment[];
}

export interface CommentFilterCriteria {
  status?: 'all' | 'open' | 'resolved';
  mention?: string;
  query?: string;
  sheetId?: string;
}

export interface ActiveMentionQuery {
  query: string;
  startIndex: number;
}

interface MentionMatch {
  start: number;
  end: number;
  raw: string;
  handle: string;
}

// Matches @handle supporting ASCII (dots/hyphens/underscores inside) and Unicode/CJK names.
// Negative lookbehind prevents matching email addresses (e.g. alice@example.com, a+b@sub.org)
// and double-@@ prefixes. Negative lookahead avoids partial matches before another @ or word char.
const MENTION_REGEX =
  /(?<![A-Za-z0-9._%+@-])@([\p{L}\p{N}_](?:[\p{L}\p{N}._-]{0,46}[\p{L}\p{N}_])?)(?![\p{L}\p{N}_@])/gu;

const EMAIL_PRECEDING_CHAR_RE = /[A-Za-z0-9._%+@-]/;
const VALID_ACTIVE_MENTION_QUERY_RE = /^[\p{L}\p{N}._-]{0,48}$/u;

function findMentionMatches(content: string): MentionMatch[] {
  if (!content || !content.includes('@')) return [];
  const matches: MentionMatch[] = [];
  MENTION_REGEX.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = MENTION_REGEX.exec(content)) !== null) {
    const raw = m[0];
    const handle = m[1];
    const start = m.index;
    const end = start + raw.length;
    matches.push({ start, end, raw, handle });
  }
  return matches;
}

/**
 * Extracts unique `@handle` mentions from comment content.
 * Supports ASCII handles (`@alice`, `@bob.chen`, `@team-lead`) and Unicode/CJK names
 * (`@张三`, `@田中`), while ignoring email addresses (`alice@example.com`).
 */
export function extractMentions(content: string): string[] {
  const matches = findMentionMatches(content);
  if (matches.length === 0) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const m of matches) {
    const key = m.handle.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(m.handle);
  }
  return result;
}

/**
 * Splits comment content into ordered plain-text and `@mention` tokens for safe rendering.
 */
export function tokenizeCommentContent(content: string): CommentContentToken[] {
  if (!content) return [];
  const matches = findMentionMatches(content);
  if (matches.length === 0) {
    return [{ type: 'text', text: content }];
  }

  const tokens: CommentContentToken[] = [];
  let cursor = 0;
  for (const m of matches) {
    if (m.start > cursor) {
      tokens.push({ type: 'text', text: content.slice(cursor, m.start) });
    }
    tokens.push({
      type: 'mention',
      text: m.raw,
      handle: m.handle
    });
    cursor = m.end;
  }
  if (cursor < content.length) {
    tokens.push({ type: 'text', text: content.slice(cursor) });
  }
  return tokens;
}

/**
 * Detects whether the user is actively typing an `@mention` right before `cursorPos`.
 * Returns `{ query, startIndex }` (where `startIndex` points to `@`) or `null`.
 */
export function getActiveMentionQuery(
  text: string,
  cursorPos: number
): ActiveMentionQuery | null {
  if (typeof text !== 'string' || text.length === 0) return null;
  const clampedCursor = Math.max(0, Math.min(text.length, Math.floor(cursorPos)));
  if (clampedCursor === 0) return null;

  const before = text.slice(0, clampedCursor);
  const atIndex = before.lastIndexOf('@');
  if (atIndex === -1) return null;

  if (atIndex > 0 && EMAIL_PRECEDING_CHAR_RE.test(before[atIndex - 1])) {
    return null;
  }

  const query = before.slice(atIndex + 1);
  if (!VALID_ACTIVE_MENTION_QUERY_RE.test(query)) {
    return null;
  }

  return { query, startIndex: atIndex };
}

/**
 * Replaces the active `@query` at `cursorPos` with `@handle ` and returns the updated text & caret.
 */
export function insertMentionAtCursor(
  text: string,
  cursorPos: number,
  handle: string
): { text: string; cursorPos: number } {
  const cleanHandle = handle.trim().replace(/^@+/, '');
  if (!cleanHandle) return { text, cursorPos };

  const active = getActiveMentionQuery(text, cursorPos);
  const clampedCursor = Math.max(0, Math.min(text.length, Math.floor(cursorPos)));
  if (!active) {
    const inserted = `@${cleanHandle} `;
    const nextText = text.slice(0, clampedCursor) + inserted + text.slice(clampedCursor);
    return { text: nextText, cursorPos: clampedCursor + inserted.length };
  }

  const after = text.slice(clampedCursor);
  const needsTrailingSpace = !after.startsWith(' ');
  const replacement = `@${cleanHandle}${needsTrailingSpace ? ' ' : ''}`;
  const nextText = text.slice(0, active.startIndex) + replacement + after;
  const nextCursor = active.startIndex + replacement.length + (needsTrailingSpace ? 0 : 1);
  return { text: nextText, cursorPos: nextCursor };
}

function compareIsoDesc(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
    return tb - ta;
  }
  return b.localeCompare(a);
}

function compareIsoAsc(a: string, b: string): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
    return ta - tb;
  }
  return a.localeCompare(b);
}

/**
 * Groups a single topic's comments into top-level threads + chronologically sorted replies.
 */
export function groupTopicComments(
  comments: readonly TopicComment[] | undefined
): Array<{ comment: TopicComment; replies: TopicComment[] }> {
  if (!comments || comments.length === 0) return [];

  const byId = new Map<string, TopicComment>();
  for (const c of comments) {
    byId.set(c.id, c);
  }

  const resolveRootParentId = (c: TopicComment): string | null => {
    if (!c.parentId || c.parentId === c.id || !byId.has(c.parentId)) return null;
    const visited = new Set<string>([c.id]);
    let cur = byId.get(c.parentId)!;
    while (cur.parentId && cur.parentId !== cur.id && byId.has(cur.parentId) && !visited.has(cur.id)) {
      visited.add(cur.id);
      cur = byId.get(cur.parentId)!;
    }
    return cur.id === c.id ? null : cur.id;
  };

  const repliesByParent = new Map<string, TopicComment[]>();
  const topLevel: TopicComment[] = [];

  for (const c of comments) {
    const rootParentId = resolveRootParentId(c);
    if (!rootParentId) {
      topLevel.push(c);
    } else {
      const list = repliesByParent.get(rootParentId) || [];
      list.push(c);
      repliesByParent.set(rootParentId, list);
    }
  }

  return topLevel.map((comment) => {
    const replies = (repliesByParent.get(comment.id) || []).slice().sort((a, b) =>
      compareIsoAsc(a.createdAt, b.createdAt)
    );
    return { comment, replies };
  });
}

/**
 * Aggregates top-level comment threads across all sheets and topics in a workbook,
 * attaching child replies via `parentId` and sorting unresolved threads first, then newest first.
 */
export function collectWorkbookComments(workbook: Workbook): WorkbookCommentEntry[] {
  const entries: WorkbookCommentEntry[] = [];

  for (const sheet of workbook.sheets || []) {
    if (!sheet?.rootTopic) continue;
    const visited = new Set<Topic>();

    const visit = (topic: Topic, ancestors: string[]): void => {
      if (!topic || visited.has(topic)) return;
      visited.add(topic);

      const title = (topic.title || '').trim();
      if (topic.comments && topic.comments.length > 0) {
        const threads = groupTopicComments(topic.comments);
        for (const thread of threads) {
          entries.push({
            sheetId: sheet.id,
            sheetTitle: sheet.title || '',
            topicId: topic.id,
            topicTitle: title,
            breadcrumb: ancestors,
            comment: thread.comment,
            replies: thread.replies
          });
        }
      }

      const nextAncestors = title ? [...ancestors, title] : ancestors;
      const children = topic.children;
      if (!children) return;
      for (const child of children.attached || []) {
        visit(child, nextAncestors);
      }
      for (const child of children.detached || []) {
        visit(child, nextAncestors);
      }
      for (const child of children.summary || []) {
        visit(child, nextAncestors);
      }
    };

    visit(sheet.rootTopic, []);
  }

  entries.sort((a, b) => {
    const aResolved = Boolean(a.comment.resolved);
    const bResolved = Boolean(b.comment.resolved);
    if (aResolved !== bResolved) {
      return aResolved ? 1 : -1;
    }
    return compareIsoDesc(a.comment.createdAt, b.comment.createdAt);
  });

  return entries;
}

function getCommentMentionsLower(comment: TopicComment): Set<string> {
  const set = new Set<string>();
  for (const m of comment.mentions || []) {
    const norm = m.trim().replace(/^@+/, '').toLowerCase();
    if (norm) set.add(norm);
  }
  for (const m of extractMentions(comment.content)) {
    set.add(m.toLowerCase());
  }
  return set;
}

/**
 * Filters aggregated workbook comment entries by status, mentioned handle, keyword query, and sheet.
 */
export function filterWorkbookComments(
  entries: readonly WorkbookCommentEntry[],
  criteria: CommentFilterCriteria
): WorkbookCommentEntry[] {
  const status = criteria.status || 'all';
  const mentionTarget = (criteria.mention || '').trim().replace(/^@+/, '').toLowerCase();
  const query = (criteria.query || '').trim().toLowerCase();
  const sheetId = (criteria.sheetId || '').trim();

  return entries.filter((entry) => {
    if (status === 'open' && entry.comment.resolved) return false;
    if (status === 'resolved' && !entry.comment.resolved) return false;
    if (sheetId && entry.sheetId !== sheetId) return false;

    if (mentionTarget) {
      const topMentions = getCommentMentionsLower(entry.comment);
      let hasMention = topMentions.has(mentionTarget);
      if (!hasMention) {
        for (const reply of entry.replies) {
          if (getCommentMentionsLower(reply).has(mentionTarget)) {
            hasMention = true;
            break;
          }
        }
      }
      if (!hasMention) return false;
    }

    if (query) {
      const haystackParts: string[] = [
        entry.sheetTitle,
        entry.topicTitle,
        ...entry.breadcrumb,
        entry.comment.author,
        entry.comment.content,
        ...(entry.comment.mentions || [])
      ];
      for (const reply of entry.replies) {
        haystackParts.push(reply.author, reply.content, ...(reply.mentions || []));
      }
      const haystack = haystackParts.join(' ').toLowerCase();
      if (!haystack.includes(query)) return false;
    }

    return true;
  });
}

/**
 * Collects deduplicated `@mention` autocomplete candidates from comment authors,
 * mentioned handles, task assignees across all sheets, and optional extra names.
 */
export function collectMentionCandidates(
  workbook: Workbook,
  extraNames?: readonly string[]
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const addCandidate = (raw: string | undefined | null) => {
    if (!raw || typeof raw !== 'string') return;
    const clean = raw.trim().replace(/^@+/, '');
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(clean);
  };

  for (const sheet of workbook.sheets || []) {
    if (!sheet?.rootTopic) continue;
    const visited = new Set<Topic>();
    const visit = (topic: Topic): void => {
      if (!topic || visited.has(topic)) return;
      visited.add(topic);

      if (topic.task?.assignee) {
        for (const part of topic.task.assignee.split(/[,，;；/]/)) {
          addCandidate(part);
        }
      }

      for (const c of topic.comments || []) {
        addCandidate(c.author);
        for (const m of c.mentions || []) {
          addCandidate(m);
        }
        for (const m of extractMentions(c.content)) {
          addCandidate(m);
        }
      }

      const children = topic.children;
      if (!children) return;
      for (const child of children.attached || []) visit(child);
      for (const child of children.detached || []) visit(child);
      for (const child of children.summary || []) visit(child);
    };
    visit(sheet.rootTopic);
  }

  for (const name of extraNames || []) {
    addCandidate(name);
  }

  return result.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}
