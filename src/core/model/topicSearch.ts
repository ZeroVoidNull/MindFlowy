import type { Sheet, Topic, Workbook } from './types';
import { findTopicWithParent, walkTopics } from './treeUtils';

export type TopicSearchScope = 'sheet' | 'workbook';

export type TopicSearchField = 'title' | 'notes' | 'labels' | 'callout';

export interface TopicSearchOptions {
  scope?: TopicSearchScope;
  caseSensitive?: boolean;
  useRegex?: boolean;
  includeNotes?: boolean;
  includeLabels?: boolean;
  includeCallouts?: boolean;
}

export interface TopicReplaceOptions {
  caseSensitive?: boolean;
  useRegex?: boolean;
  includeNotes?: boolean;
  includeLabels?: boolean;
  includeCallouts?: boolean;
}

export interface TopicSearchMatch {
  sheetId: string;
  sheetTitle: string;
  topicId: string;
  matchedFields: TopicSearchField[];
}

export interface TopicSearchResult {
  matches: TopicSearchMatch[];
  invalidRegex?: string;
}

export interface TopicReplaceResult {
  changed: boolean;
  replacements: number;
  invalidRegex?: string;
}

export interface WorkbookReplaceResult {
  changed: boolean;
  replacedTopics: number;
  replacedOccurrences: number;
  affectedSheetIds: string[];
  invalidRegex?: string;
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface CompiledMatcher {
  test: (text: string) => boolean;
  replace: (text: string, replacement: string) => { next: string; count: number };
}

function compileMatcher(
  query: string,
  options: { caseSensitive?: boolean; useRegex?: boolean }
): { matcher?: CompiledMatcher; invalidRegex?: string } {
  const caseSensitive = Boolean(options.caseSensitive);
  const useRegex = Boolean(options.useRegex);

  if (useRegex) {
    try {
      const testRegex = new RegExp(query, caseSensitive ? '' : 'i');
      const replaceRegex = new RegExp(query, caseSensitive ? 'g' : 'gi');
      return {
        matcher: {
          test: (text) => testRegex.test(text),
          replace: (text, replacement) => {
            let count = 0;
            replaceRegex.lastIndex = 0;
            text.replace(replaceRegex, () => {
              count += 1;
              return '';
            });
            if (count === 0) return { next: text, count: 0 };
            replaceRegex.lastIndex = 0;
            const next = text.replace(replaceRegex, replacement);
            return { next, count };
          }
        }
      };
    } catch (err) {
      return {
        invalidRegex: err instanceof Error ? err.message : String(err)
      };
    }
  }

  const escaped = escapeRegExp(query);
  const replaceRegex = new RegExp(escaped, caseSensitive ? 'g' : 'gi');
  const queryLower = query.toLowerCase();

  return {
    matcher: {
      test: (text) =>
        caseSensitive ? text.includes(query) : text.toLowerCase().includes(queryLower),
      replace: (text, replacement) => {
        let count = 0;
        replaceRegex.lastIndex = 0;
        const next = text.replace(replaceRegex, () => {
          count += 1;
          return replacement;
        });
        return { next, count };
      }
    }
  };
}

function getTargetSheets(workbook: Workbook, scope: TopicSearchScope): Sheet[] {
  if (scope === 'workbook') {
    return workbook.sheets;
  }
  const active =
    workbook.sheets.find((s) => s.id === workbook.activeSheetId) || workbook.sheets[0];
  return active ? [active] : [];
}

/**
 * Searches topics across either the active sheet or the entire workbook.
 * Supports case sensitivity, regex matching (with safe invalid-regex reporting),
 * and configurable field inclusion (notes, labels, callouts).
 */
export function searchWorkbookTopics(
  workbook: Workbook,
  query: string,
  options: TopicSearchOptions = {}
): TopicSearchResult {
  if (!query || (!options.useRegex && !query.trim())) {
    return { matches: [] };
  }

  const scope: TopicSearchScope = options.scope ?? 'sheet';
  const includeNotes = options.includeNotes ?? true;
  const includeLabels = options.includeLabels ?? true;
  const includeCallouts = options.includeCallouts ?? true;

  const { matcher, invalidRegex } = compileMatcher(query, options);
  if (invalidRegex || !matcher) {
    return { matches: [], invalidRegex };
  }

  const matches: TopicSearchMatch[] = [];
  const sheets = getTargetSheets(workbook, scope);

  for (const sheet of sheets) {
    walkTopics(sheet.rootTopic, (topic) => {
      const matchedFields: TopicSearchField[] = [];
      if (matcher.test(topic.title || '')) {
        matchedFields.push('title');
      }
      if (includeNotes) {
        const plain = topic.notes?.plain || '';
        const markdown = topic.notes?.markdown || '';
        if ((plain && matcher.test(plain)) || (markdown && matcher.test(markdown))) {
          matchedFields.push('notes');
        }
      }
      if (includeLabels && topic.labels && topic.labels.length > 0) {
        if (topic.labels.some((lbl) => matcher.test(lbl))) {
          matchedFields.push('labels');
        }
      }
      if (includeCallouts && topic.callout?.title) {
        if (matcher.test(topic.callout.title)) {
          matchedFields.push('callout');
        }
      }
      if (matchedFields.length > 0) {
        matches.push({
          sheetId: sheet.id,
          sheetTitle: sheet.title,
          topicId: topic.id,
          matchedFields
        });
      }
    });
  }

  return { matches };
}

/**
 * Replaces matching text inside a single topic (mutates `topic` in place so it works
 * seamlessly inside Immer `mutate` drafts as well as plain objects).
 */
export function replaceTopicText(
  topic: Topic,
  query: string,
  replacement: string,
  options: TopicReplaceOptions = {}
): TopicReplaceResult {
  if (!query || (!options.useRegex && !query.trim())) {
    return { changed: false, replacements: 0 };
  }

  const { matcher, invalidRegex } = compileMatcher(query, options);
  if (invalidRegex || !matcher) {
    return { changed: false, replacements: 0, invalidRegex };
  }

  let changed = false;
  let replacements = 0;

  if (typeof topic.title === 'string') {
    const res = matcher.replace(topic.title, replacement);
    if (res.count > 0 && res.next !== topic.title) {
      topic.title = res.next;
      changed = true;
      replacements += res.count;
    }
  }

  if (options.includeNotes && topic.notes) {
    let notesChanged = false;
    let countedNoteReplacements = 0;

    if (typeof topic.notes.plain === 'string') {
      const res = matcher.replace(topic.notes.plain, replacement);
      if (res.count > 0 && res.next !== topic.notes.plain) {
        topic.notes.plain = res.next;
        notesChanged = true;
        countedNoteReplacements = res.count;
      }
    }

    if (typeof topic.notes.markdown === 'string') {
      const res = matcher.replace(topic.notes.markdown, replacement);
      if (res.count > 0 && res.next !== topic.notes.markdown) {
        topic.notes.markdown = res.next;
        notesChanged = true;
        if (countedNoteReplacements === 0) {
          countedNoteReplacements = res.count;
        }
      }
    }

    if (notesChanged) {
      if (topic.notes.html !== undefined) {
        delete topic.notes.html;
      }
      changed = true;
      replacements += countedNoteReplacements;
    }
  }

  const includeLabels = options.includeLabels ?? true;
  const includeCallouts = options.includeCallouts ?? true;

  if (includeLabels && topic.labels && topic.labels.length > 0) {
    let labelsChanged = false;
    const nextLabels = topic.labels.map((lbl) => {
      const res = matcher.replace(lbl, replacement);
      if (res.count > 0 && res.next !== lbl) {
        labelsChanged = true;
        replacements += res.count;
        return res.next;
      }
      return lbl;
    });
    if (labelsChanged) {
      topic.labels = nextLabels;
      changed = true;
    }
  }

  if (includeCallouts && topic.callout && typeof topic.callout.title === 'string') {
    const res = matcher.replace(topic.callout.title, replacement);
    if (res.count > 0 && res.next !== topic.callout.title) {
      topic.callout.title = res.next;
      changed = true;
      replacements += res.count;
    }
  }

  return { changed, replacements };
}

/**
 * Replaces matching text for a single search match inside a workbook (mutates `workbook` in place).
 */
export function replaceSingleMatchInWorkbook(
  workbook: Workbook,
  match: TopicSearchMatch,
  query: string,
  replacement: string,
  options: TopicReplaceOptions = {}
): WorkbookReplaceResult {
  if (!query || (!options.useRegex && !query.trim())) {
    return { changed: false, replacedTopics: 0, replacedOccurrences: 0, affectedSheetIds: [] };
  }

  const { invalidRegex } = compileMatcher(query, options);
  if (invalidRegex) {
    return {
      changed: false,
      replacedTopics: 0,
      replacedOccurrences: 0,
      affectedSheetIds: [],
      invalidRegex
    };
  }

  const sheet = workbook.sheets.find((s) => s.id === match.sheetId);
  if (!sheet) {
    return { changed: false, replacedTopics: 0, replacedOccurrences: 0, affectedSheetIds: [] };
  }

  const found = findTopicWithParent(sheet.rootTopic, match.topicId);
  if (!found) {
    return { changed: false, replacedTopics: 0, replacedOccurrences: 0, affectedSheetIds: [] };
  }

  const res = replaceTopicText(found.topic, query, replacement, options);
  return {
    changed: res.changed,
    replacedTopics: res.changed ? 1 : 0,
    replacedOccurrences: res.replacements,
    affectedSheetIds: res.changed ? [sheet.id] : [],
    invalidRegex: res.invalidRegex
  };
}

/**
 * Replaces all matches across the active sheet or entire workbook (mutates `workbook` in place).
 */
export function replaceAllInWorkbook(
  workbook: Workbook,
  query: string,
  replacement: string,
  options: TopicSearchOptions = {}
): WorkbookReplaceResult {
  if (!query || (!options.useRegex && !query.trim())) {
    return { changed: false, replacedTopics: 0, replacedOccurrences: 0, affectedSheetIds: [] };
  }

  const { invalidRegex } = compileMatcher(query, options);
  if (invalidRegex) {
    return {
      changed: false,
      replacedTopics: 0,
      replacedOccurrences: 0,
      affectedSheetIds: [],
      invalidRegex
    };
  }

  const scope: TopicSearchScope = options.scope ?? 'sheet';
  const replaceOpts: TopicReplaceOptions = {
    caseSensitive: options.caseSensitive,
    useRegex: options.useRegex,
    includeNotes: options.includeNotes ?? false,
    includeLabels: options.includeLabels ?? true,
    includeCallouts: options.includeCallouts ?? true
  };

  let replacedTopics = 0;
  let replacedOccurrences = 0;
  const affectedSheetIds: string[] = [];

  for (const sheet of getTargetSheets(workbook, scope)) {
    let sheetTouched = false;
    walkTopics(sheet.rootTopic, (topic) => {
      const res = replaceTopicText(topic, query, replacement, replaceOpts);
      if (res.changed) {
        replacedTopics += 1;
        replacedOccurrences += res.replacements;
        sheetTouched = true;
      }
    });
    if (sheetTouched) {
      affectedSheetIds.push(sheet.id);
    }
  }

  return {
    changed: replacedTopics > 0,
    replacedTopics,
    replacedOccurrences,
    affectedSheetIds
  };
}
