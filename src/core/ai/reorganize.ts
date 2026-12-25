import { createTopic } from '../model/factory';
import {
  canMoveTopic,
  findTopicPath,
  findTopicWithParent,
  moveTopic
} from '../model/treeUtils';
import type { Sheet, TaskStatus, Topic, TopicTask, Workbook } from '../model/types';
import { diffWorkbooks, type WorkbookDiffSummary } from '../model/workbookDiff';
import { resolveTargetLanguageInstruction } from './prompts';
import { stripReasoningBlocks } from './treeParser';
import type { AIOutputLanguage } from './types';

export type AIReorganizeMode = 'reorganize-floating' | 'fill-gaps' | 'plan-tasks';

export type AIReorganizeProposalKind =
  | 'add-child'
  | 'move-topic'
  | 'rename-topic'
  | 'update-task'
  | 'add-label';

export interface AIReorganizeAddChildPayload {
  title: string;
  note?: string;
}

export interface AIReorganizeMoveTopicPayload {
  newParentId: string;
  newParentTitle?: string;
}

export interface AIReorganizeRenameTopicPayload {
  newTitle: string;
}

export interface AIReorganizeUpdateTaskPayload {
  task: Partial<TopicTask>;
}

export interface AIReorganizeAddLabelPayload {
  label: string;
}

export type AIReorganizeProposal =
  | {
      id: string;
      kind: 'add-child';
      targetTopicId: string;
      targetTitle: string;
      reason: string;
      payload: AIReorganizeAddChildPayload;
    }
  | {
      id: string;
      kind: 'move-topic';
      targetTopicId: string;
      targetTitle: string;
      reason: string;
      payload: AIReorganizeMoveTopicPayload;
    }
  | {
      id: string;
      kind: 'rename-topic';
      targetTopicId: string;
      targetTitle: string;
      reason: string;
      payload: AIReorganizeRenameTopicPayload;
    }
  | {
      id: string;
      kind: 'update-task';
      targetTopicId: string;
      targetTitle: string;
      reason: string;
      payload: AIReorganizeUpdateTaskPayload;
    }
  | {
      id: string;
      kind: 'add-label';
      targetTopicId: string;
      targetTitle: string;
      reason: string;
      payload: AIReorganizeAddLabelPayload;
    };

export interface AIReorganizeApplyResult {
  nextSheet: Sheet;
  appliedCount: number;
  diffSummary: WorkbookDiffSummary;
}

function formatTopicMeta(topic: Topic): string {
  const parts: string[] = [];
  if (topic.labels && topic.labels.length > 0) {
    parts.push(`{${topic.labels.join(', ')}}`);
  }
  if (topic.task) {
    const taskBits: string[] = [];
    if (topic.task.status) taskBits.push(`status=${topic.task.status}`);
    if (typeof topic.task.priority === 'number') taskBits.push(`P${topic.task.priority}`);
    if (typeof topic.task.progress === 'number') taskBits.push(`${topic.task.progress}%`);
    if (topic.task.startDate) taskBits.push(`start=${topic.task.startDate}`);
    if (topic.task.dueDate) taskBits.push(`due=${topic.task.dueDate}`);
    if (topic.task.assignee) taskBits.push(`assignee=${topic.task.assignee}`);
    if (typeof topic.task.effortHours === 'number') taskBits.push(`${topic.task.effortHours}h`);
    if (taskBits.length > 0) {
      parts.push(`[Task: ${taskBits.join(', ')}]`);
    }
  }
  if (topic.notes?.plain) {
    parts.push(`[Note: ${topic.notes.plain.replace(/\s+/g, ' ').slice(0, 72)}]`);
  }
  return parts.length > 0 ? ` ${parts.join(' ')}` : '';
}

/**
 * Serializes the sheet's attached hierarchy AND detached floating topics
 * with exact `[id]` tags so the LLM can generate grounded structural proposals.
 */
export function serializeSheetForReorganize(sheet: Sheet, maxChars = 7600): string {
  const detachedTopics = sheet.rootTopic.children?.detached || [];
  const floatingReserve = detachedTopics.length > 0 ? Math.min(2200, Math.floor(maxChars * 0.35)) : 0;
  const attachedBudget = Math.max(1200, maxChars - floatingReserve);

  const attachedLines: string[] = [];
  let attachedChars = 0;
  let attachedTruncated = false;

  const walkAttached = (topic: Topic, depth: number) => {
    if (attachedTruncated) return;
    const indent = '  '.repeat(depth);
    const title = topic.title.replace(/\r?\n/g, ' ').trim();
    const roleTag = depth === 0 ? ' (root)' : '';
    const line = `${indent}- [${topic.id}] ${title}${roleTag}${formatTopicMeta(topic)}`;
    if (attachedChars + line.length + 1 > attachedBudget) {
      attachedTruncated = true;
      return;
    }
    attachedLines.push(line);
    attachedChars += line.length + 1;
    for (const child of topic.children?.attached || []) {
      walkAttached(child, depth + 1);
    }
  };

  walkAttached(sheet.rootTopic, 0);
  if (attachedTruncated) {
    attachedLines.push('... (attached outline truncated for context budget)');
  }

  const sections: string[] = [
    `Sheet Title: ${sheet.title}`,
    `Root Topic ID: [${sheet.rootTopic.id}]`,
    `Structure: ${sheet.rootTopic.structure || 'mind-map'}`,
    '',
    'Attached Hierarchy:',
    attachedLines.join('\n')
  ];

  if (detachedTopics.length > 0) {
    const floatLines: string[] = [];
    let floatChars = 0;
    let floatTruncated = false;

    const walkDetached = (topic: Topic, depth: number) => {
      if (floatTruncated) return;
      const indent = '  '.repeat(depth);
      const title = topic.title.replace(/\r?\n/g, ' ').trim();
      const tag = depth === 0 ? ' (floating)' : '';
      const line = `${indent}- [${topic.id}] ${title}${tag}${formatTopicMeta(topic)}`;
      if (floatChars + line.length + 1 > Math.max(600, floatingReserve)) {
        floatTruncated = true;
        return;
      }
      floatLines.push(line);
      floatChars += line.length + 1;
      for (const child of topic.children?.attached || []) {
        walkDetached(child, depth + 1);
      }
    };

    for (const floating of detachedTopics) {
      walkDetached(floating, 0);
    }
    if (floatTruncated) {
      floatLines.push('... (floating topics truncated)');
    }

    sections.push('', 'Floating / Detached Topics:', floatLines.join('\n'));
  } else {
    sections.push('', 'Floating / Detached Topics: (None)');
  }

  return sections.join('\n');
}

export function buildReorganizeMessages(
  sheet: Sheet,
  mode: AIReorganizeMode,
  outputLanguage: AIOutputLanguage
): Array<{ role: 'system' | 'user'; content: string }> {
  const langRule = resolveTargetLanguageInstruction(outputLanguage);
  const serialized = serializeSheetForReorganize(sheet);
  const todayIso = new Date().toISOString().slice(0, 10);

  let modeGoal = '';
  let userDirective = '';

  switch (mode) {
    case 'reorganize-floating':
      modeGoal = [
        'Mode: Reorganize & Classify.',
        'Primary goal: Attach loose/floating topics into the most logical parent branch using "move-topic", regroup misplaced subtopics under clearer categories, tighten unclear or redundant topic titles via "rename-topic", add missing umbrella categories via "add-child" when needed, and tag cross-cutting themes with "add-label".',
        'Prioritize organizing detached floating topics first if any exist.'
      ].join('\n');
      userDirective =
        'Analyze the mind map hierarchy and floating topics above. Propose high-impact reorganization & classification edits so every concept lives in the cleanest branch.';
      break;

    case 'fill-gaps':
      modeGoal = [
        'Mode: Fill Knowledge Gaps.',
        'Primary goal: Audit the mind map for missing dimensions, blind spots, edge cases, risks, dependencies, or thin branches.',
        'Focus on proposing concrete missing subtopics via "add-child" (with optional concise "note"), clarifying vague titles via "rename-topic", and highlighting key domains with "add-label".'
      ].join('\n');
      userDirective =
        'Audit the mind map above for missing perspectives, risks, prerequisites, or under-developed branches, and propose concrete additions and refinements.';
      break;

    case 'plan-tasks':
      modeGoal = [
        'Mode: Smart Task Planning.',
        `Today's date is ${todayIso}.`,
        'Primary goal: Turn topics and deliverables into an actionable execution plan using "update-task" (status, priority 1-4 where 1 is highest, progress 0-100, startDate/dueDate in YYYY-MM-DD, effortHours, assignee), add missing milestone/actionable subtopics via "add-child", and add workflow tags via "add-label".'
      ].join('\n');
      userDirective =
        'Review the mind map above and produce an actionable project execution plan with realistic priorities, schedules, effort estimates, and missing action steps.';
      break;
  }

  const system = [
    'You are an expert information architect and project strategist analyzing a MindFlowy mind map.',
    langRule,
    modeGoal,
    '',
    'Strict Grounding Rules:',
    '1. Every "targetTopicId" (and "newParentId" for "move-topic") MUST be an EXACT existing topic ID copied from the `[id]` tags in the provided sheet outline. NEVER invent or alter topic IDs.',
    '2. NEVER move the root topic, NEVER move a topic into itself, and NEVER move a topic into one of its own descendants.',
    '3. Keep each "reason" concise (1 clear sentence explaining the benefit).',
    '4. Return 3 to 12 high-value, non-redundant proposals.',
    '',
    'Return ONLY valid JSON matching this schema (no prose outside JSON):',
    '{"proposals":[',
    '  {"kind":"move-topic","targetTopicId":"<existing_id>","payload":{"newParentId":"<existing_parent_id>"},"reason":"..."},',
    '  {"kind":"add-child","targetTopicId":"<existing_parent_id>","payload":{"title":"...","note":"optional"},"reason":"..."},',
    '  {"kind":"rename-topic","targetTopicId":"<existing_id>","payload":{"newTitle":"..."},"reason":"..."},',
    '  {"kind":"update-task","targetTopicId":"<existing_id>","payload":{"task":{"status":"todo","priority":1,"progress":0,"startDate":"YYYY-MM-DD","dueDate":"YYYY-MM-DD","effortHours":4,"assignee":"optional"}},"reason":"..."},',
    '  {"kind":"add-label","targetTopicId":"<existing_id>","payload":{"label":"..."},"reason":"..."}',
    ']}'
  ].join('\n');

  const user = `${serialized}\n\n${userDirective}`;

  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ];
}

function extractBalancedSlice(text: string, openChar: '{' | '['): string | null {
  const closeChar = openChar === '{' ? '}' : ']';
  const start = text.indexOf(openChar);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === openChar) depth += 1;
    else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  return null;
}

function tryParseJsonFaultTolerant(candidate: string): unknown | undefined {
  const trimmed = candidate.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    // Strip trailing commas before } or ] as a common LLM formatting mistake
    const repaired = trimmed.replace(/,\s*([}\]])/g, '$1');
    try {
      return JSON.parse(repaired);
    } catch {
      return undefined;
    }
  }
}

function extractJsonCandidates(rawText: string): unknown[] {
  const cleaned = stripReasoningBlocks(rawText);
  const rawCandidates: string[] = [];

  const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRe.exec(cleaned)) !== null) {
    if (match[1]?.trim()) rawCandidates.push(match[1].trim());
  }

  rawCandidates.push(cleaned);

  const objSlice = extractBalancedSlice(cleaned, '{');
  if (objSlice) rawCandidates.push(objSlice);
  const arrSlice = extractBalancedSlice(cleaned, '[');
  if (arrSlice) rawCandidates.push(arrSlice);

  const parsed: unknown[] = [];
  for (const cand of rawCandidates) {
    const val = tryParseJsonFaultTolerant(cand);
    if (val !== undefined) parsed.push(val);
  }
  return parsed;
}

const VALID_TASK_STATUSES = new Set<TaskStatus>(['todo', 'in-progress', 'done', 'blocked']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function normalizeTaskStatus(raw: unknown): TaskStatus | undefined {
  if (typeof raw !== 'string') return undefined;
  const norm = raw.trim().toLowerCase().replace(/[_\s]+/g, '-');
  if (VALID_TASK_STATUSES.has(norm as TaskStatus)) return norm as TaskStatus;
  if (norm === 'completed' || norm === 'complete' || norm === 'finished') return 'done';
  if (norm === 'doing' || norm === 'active' || norm === 'wip' || norm === 'started') {
    return 'in-progress';
  }
  if (norm === 'not-started' || norm === 'pending' || norm === 'open' || norm === 'backlog') {
    return 'todo';
  }
  if (norm === 'stuck' || norm === 'on-hold') return 'blocked';
  return undefined;
}

function normalizePriority(raw: unknown): 1 | 2 | 3 | 4 | undefined {
  let num: number | undefined;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    num = Math.round(raw);
  } else if (typeof raw === 'string') {
    const m = raw.trim().match(/^p?([1-4])$/i);
    if (m) num = Number(m[1]);
  }
  if (num === 1 || num === 2 || num === 3 || num === 4) return num;
  return undefined;
}

function normalizeProgress(raw: unknown): number | undefined {
  let num: number | undefined;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    num = raw;
  } else if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/%$/, '');
    if (cleaned.length > 0) {
      const parsed = Number(cleaned);
      if (Number.isFinite(parsed)) num = parsed;
    }
  }
  if (num === undefined) return undefined;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function normalizeDateString(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, 10);
  if (!ISO_DATE_RE.test(trimmed)) return undefined;
  const [y, m, d] = trimmed.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1970 || y > 2199) return undefined;
  return trimmed;
}

function normalizeEffortHours(raw: unknown): number | undefined {
  let num: number | undefined;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    num = raw;
  } else if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/h(ours?)?$/i, '').trim();
    if (cleaned.length > 0) {
      const parsed = Number(cleaned);
      if (Number.isFinite(parsed)) num = parsed;
    }
  }
  if (num === undefined || num < 0) return undefined;
  return Math.min(10000, Math.round(num * 10) / 10);
}

export function normalizeProposalTask(raw: unknown): Partial<TopicTask> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const task: Partial<TopicTask> = {};

  const status = normalizeTaskStatus(obj.status);
  if (status) task.status = status;

  const progress = normalizeProgress(obj.progress);
  if (progress !== undefined) task.progress = progress;

  const priority = normalizePriority(obj.priority);
  if (priority !== undefined) task.priority = priority;

  const startDate = normalizeDateString(obj.startDate ?? obj.start_date);
  if (startDate) task.startDate = startDate;

  const dueDate = normalizeDateString(obj.dueDate ?? obj.due_date ?? obj.endDate ?? obj.end_date);
  if (dueDate) task.dueDate = dueDate;

  const rawAssignee = obj.assignee ?? obj.owner;
  if (typeof rawAssignee === 'string' && rawAssignee.trim()) {
    task.assignee = rawAssignee.trim().slice(0, 64);
  }

  const effortHours = normalizeEffortHours(obj.effortHours ?? obj.effort_hours ?? obj.hours);
  if (effortHours !== undefined) task.effortHours = effortHours;

  if (typeof obj.autoRollup === 'boolean') {
    task.autoRollup = obj.autoRollup;
  }

  // Keep status/progress coherent if done was set with no progress
  if (task.status === 'done' && task.progress === undefined) {
    task.progress = 100;
  }

  return Object.keys(task).length > 0 ? task : null;
}

function extractRawProposalList(candidates: unknown[]): unknown[] {
  for (const cand of candidates) {
    if (Array.isArray(cand)) {
      return cand;
    }
    if (cand && typeof cand === 'object') {
      const obj = cand as Record<string, unknown>;
      const list =
        obj.proposals ?? obj.changes ?? obj.actions ?? obj.suggestions ?? obj.items;
      if (Array.isArray(list)) {
        return list;
      }
    }
  }
  return [];
}

/**
 * Fault-tolerant parser for AI reorganize proposals.
 * Validates all IDs against `sheet`, rejects moving root or creating cycles via `canMoveTopic`,
 * normalizes task payloads, and deduplicates redundant proposals.
 */
export function parseReorganizeProposals(
  rawText: string,
  sheet: Sheet
): AIReorganizeProposal[] {
  const candidates = extractJsonCandidates(rawText);
  const rawItems = extractRawProposalList(candidates);
  if (rawItems.length === 0) return [];

  const proposals: AIReorganizeProposal[] = [];
  const seenDedupKeys = new Set<string>();
  const usedIds = new Set<string>();

  const allocateId = (rawId: unknown, idx: number): string => {
    if (typeof rawId === 'string' && rawId.trim() && !usedIds.has(rawId.trim())) {
      const id = rawId.trim();
      usedIds.add(id);
      return id;
    }
    let counter = idx + 1;
    let id = `prop-${counter}`;
    while (usedIds.has(id)) {
      counter += 1;
      id = `prop-${counter}`;
    }
    usedIds.add(id);
    return id;
  };

  for (let i = 0; i < rawItems.length; i++) {
    const item = rawItems[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;

    const kind = typeof rec.kind === 'string' ? rec.kind.trim() : '';
    if (
      kind !== 'add-child' &&
      kind !== 'move-topic' &&
      kind !== 'rename-topic' &&
      kind !== 'update-task' &&
      kind !== 'add-label'
    ) {
      continue;
    }

    const rawTargetId = rec.targetTopicId ?? rec.topicId ?? rec.targetId;
    if (typeof rawTargetId !== 'string' || !rawTargetId.trim()) continue;
    const targetTopicId = rawTargetId.trim();

    const targetFound = findTopicWithParent(sheet.rootTopic, targetTopicId);
    if (!targetFound) continue;

    const payloadObj: Record<string, unknown> =
      rec.payload && typeof rec.payload === 'object' && !Array.isArray(rec.payload)
        ? { ...rec, ...(rec.payload as Record<string, unknown>) }
        : rec;

    const reason =
      typeof rec.reason === 'string'
        ? rec.reason.trim()
        : typeof rec.rationale === 'string'
          ? rec.rationale.trim()
          : '';

    const targetTitle = targetFound.topic.title;

    if (kind === 'add-child') {
      if (targetFound.container === 'summary') continue;
      const rawTitle = payloadObj.title ?? payloadObj.text ?? payloadObj.name;
      if (typeof rawTitle !== 'string' || !rawTitle.trim()) continue;
      const title = rawTitle.trim();

      const rawNote = payloadObj.note ?? payloadObj.notes ?? payloadObj.description;
      const note = typeof rawNote === 'string' && rawNote.trim() ? rawNote.trim() : undefined;

      const dedupKey = `add-child|${targetTopicId}|${title.toLowerCase()}`;
      if (seenDedupKeys.has(dedupKey)) continue;
      seenDedupKeys.add(dedupKey);

      proposals.push({
        id: allocateId(rec.id, i),
        kind: 'add-child',
        targetTopicId,
        targetTitle,
        reason,
        payload: note ? { title, note } : { title }
      });
    } else if (kind === 'move-topic') {
      const rawNewParentId =
        payloadObj.newParentId ??
        payloadObj.parentId ??
        payloadObj.destinationId ??
        payloadObj.targetParentId;
      if (typeof rawNewParentId !== 'string' || !rawNewParentId.trim()) continue;
      const newParentId = rawNewParentId.trim();

      const newParentFound = findTopicWithParent(sheet.rootTopic, newParentId);
      if (!newParentFound || newParentFound.container === 'summary') continue;

      if (!canMoveTopic(sheet.rootTopic, targetTopicId, newParentId)) continue;

      // Reject no-op move if already attached directly under the exact same parent
      if (
        targetFound.container === 'attached' &&
        targetFound.parent?.id === newParentId
      ) {
        continue;
      }

      const dedupKey = `move-topic|${targetTopicId}`;
      if (seenDedupKeys.has(dedupKey)) continue;
      seenDedupKeys.add(dedupKey);

      proposals.push({
        id: allocateId(rec.id, i),
        kind: 'move-topic',
        targetTopicId,
        targetTitle,
        reason,
        payload: {
          newParentId,
          newParentTitle: newParentFound.topic.title
        }
      });
    } else if (kind === 'rename-topic') {
      const rawNewTitle = payloadObj.newTitle ?? payloadObj.title;
      if (typeof rawNewTitle !== 'string' || !rawNewTitle.trim()) continue;
      const newTitle = rawNewTitle.trim();
      if (newTitle === targetTitle) continue;

      const dedupKey = `rename-topic|${targetTopicId}`;
      if (seenDedupKeys.has(dedupKey)) continue;
      seenDedupKeys.add(dedupKey);

      proposals.push({
        id: allocateId(rec.id, i),
        kind: 'rename-topic',
        targetTopicId,
        targetTitle,
        reason,
        payload: { newTitle }
      });
    } else if (kind === 'update-task') {
      const rawTask =
        payloadObj.task && typeof payloadObj.task === 'object'
          ? payloadObj.task
          : payloadObj;
      const normalizedTask = normalizeProposalTask(rawTask);
      if (!normalizedTask) continue;

      const dedupKey = `update-task|${targetTopicId}`;
      if (seenDedupKeys.has(dedupKey)) continue;
      seenDedupKeys.add(dedupKey);

      proposals.push({
        id: allocateId(rec.id, i),
        kind: 'update-task',
        targetTopicId,
        targetTitle,
        reason,
        payload: { task: normalizedTask }
      });
    } else if (kind === 'add-label') {
      const rawLabel = payloadObj.label ?? payloadObj.tag;
      if (typeof rawLabel !== 'string' || !rawLabel.trim()) continue;
      const label = rawLabel.trim().slice(0, 40);

      const alreadyHas = (targetFound.topic.labels || []).some(
        (existing) => existing.trim().toLowerCase() === label.toLowerCase()
      );
      if (alreadyHas) continue;

      const dedupKey = `add-label|${targetTopicId}|${label.toLowerCase()}`;
      if (seenDedupKeys.has(dedupKey)) continue;
      seenDedupKeys.add(dedupKey);

      proposals.push({
        id: allocateId(rec.id, i),
        kind: 'add-label',
        targetTopicId,
        targetTitle,
        reason,
        payload: { label }
      });
    }
  }

  return proposals;
}

function toIdSet(selectedIds: ReadonlySet<string> | readonly string[]): ReadonlySet<string> {
  return selectedIds instanceof Set ? selectedIds : new Set(selectedIds);
}

/**
 * Applies selected proposals directly to a mutable draft Sheet (e.g. inside `mutate` or a clone).
 * Dynamically re-validates move constraints to guarantee cycle-free trees even across combined moves.
 */
export function applyProposalsToSheetInPlace(
  draftSheet: Sheet,
  proposals: readonly AIReorganizeProposal[],
  selectedIds: ReadonlySet<string> | readonly string[]
): number {
  const idSet = toIdSet(selectedIds);
  if (idSet.size === 0 || proposals.length === 0) return 0;

  let appliedCount = 0;

  for (const proposal of proposals) {
    if (!idSet.has(proposal.id)) continue;

    switch (proposal.kind) {
      case 'move-topic': {
        const { targetTopicId, payload } = proposal;
        const dest = findTopicWithParent(draftSheet.rootTopic, payload.newParentId);
        if (!dest || dest.container === 'summary') {
          break;
        }
        if (!canMoveTopic(draftSheet.rootTopic, targetTopicId, payload.newParentId)) {
          break;
        }
        const cur = findTopicWithParent(draftSheet.rootTopic, targetTopicId);
        if (cur && cur.container === 'attached' && cur.parent?.id === payload.newParentId) {
          break;
        }
        if (moveTopic(draftSheet.rootTopic, targetTopicId, payload.newParentId, 'inside')) {
          appliedCount += 1;
        }
        break;
      }

      case 'add-child': {
        const found = findTopicWithParent(draftSheet.rootTopic, proposal.targetTopicId);
        if (!found || found.container === 'summary') break;
        const child = createTopic(proposal.payload.title, {
          ...(proposal.payload.note ? { notes: { plain: proposal.payload.note } } : {})
        });
        found.topic.folded = false;
        found.topic.children.attached.push(child);
        appliedCount += 1;
        break;
      }

      case 'rename-topic': {
        const found = findTopicWithParent(draftSheet.rootTopic, proposal.targetTopicId);
        if (!found) break;
        if (found.topic.title !== proposal.payload.newTitle) {
          found.topic.title = proposal.payload.newTitle;
          appliedCount += 1;
        }
        break;
      }

      case 'update-task': {
        const found = findTopicWithParent(draftSheet.rootTopic, proposal.targetTopicId);
        if (!found) break;
        const prevTask = found.topic.task || {};
        const nextTask: TopicTask = {
          ...prevTask,
          ...proposal.payload.task
        };
        if (JSON.stringify(prevTask) !== JSON.stringify(nextTask)) {
          found.topic.task = nextTask;
          appliedCount += 1;
        }
        break;
      }

      case 'add-label': {
        const found = findTopicWithParent(draftSheet.rootTopic, proposal.targetTopicId);
        if (!found) break;
        const labels = found.topic.labels || [];
        const exists = labels.some(
          (l) => l.trim().toLowerCase() === proposal.payload.label.toLowerCase()
        );
        if (!exists) {
          found.topic.labels = [...labels, proposal.payload.label];
          appliedCount += 1;
        }
        break;
      }
    }
  }

  return appliedCount;
}

function wrapSingleSheetWorkbook(sheet: Sheet): Workbook {
  return {
    id: `wb-${sheet.id}`,
    activeSheetId: sheet.id,
    sheets: [sheet],
    resources: {},
    embeddedCustomMarkers: []
  };
}

/**
 * Purely applies selected proposals to a cloned copy of `sheet` and computes
 * the exact `diffWorkbooks` summary against the original sheet.
 */
export function applyProposalsToSheet(
  sheet: Sheet,
  proposals: readonly AIReorganizeProposal[],
  selectedIds: ReadonlySet<string> | readonly string[]
): AIReorganizeApplyResult {
  const nextSheet = structuredClone(sheet);
  const appliedCount = applyProposalsToSheetInPlace(nextSheet, proposals, selectedIds);
  const diffSummary = diffWorkbooks(
    wrapSingleSheetWorkbook(sheet),
    wrapSingleSheetWorkbook(nextSheet)
  );
  return { nextSheet, appliedCount, diffSummary };
}

/**
 * Purely previews the diff of applying selected proposals to `sheetId` inside `workbook`
 * without mutating the live workbook.
 */
export function previewProposalsDiff(
  workbook: Workbook,
  sheetId: string,
  proposals: readonly AIReorganizeProposal[],
  selectedIds: ReadonlySet<string> | readonly string[]
): AIReorganizeApplyResult {
  const targetSheet = workbook.sheets.find((s) => s.id === sheetId) || workbook.sheets[0];
  const nextSheet = structuredClone(targetSheet);
  const appliedCount = applyProposalsToSheetInPlace(nextSheet, proposals, selectedIds);

  const nextWorkbook: Workbook = {
    ...workbook,
    sheets: workbook.sheets.map((s) => (s.id === targetSheet.id ? nextSheet : s))
  };
  const diffSummary = diffWorkbooks(workbook, nextWorkbook);

  return { nextSheet, appliedCount, diffSummary };
}

/**
 * Utility for building a human-readable ancestor breadcrumb for any topic in a sheet.
 */
export function getTopicBreadcrumb(sheet: Sheet, topicId: string): string[] {
  const path = findTopicPath(sheet.rootTopic, topicId);
  if (!path || path.length === 0) return [];
  return path.map((t) => t.title);
}
