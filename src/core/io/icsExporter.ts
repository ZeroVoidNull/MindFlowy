import { isoDateToUtcMs, shiftIsoDate } from '../model/taskRollup';
import { walkTopics } from '../model/treeUtils';
import type { Sheet, TaskStatus, Topic, Workbook } from '../model/types';

export interface ICSExportOptions {
  calendarName?: string;
  prodId?: string;
  dtStamp?: string;
}

const DEFAULT_PROD_ID = '-//MindFlowy//Task Schedule 1.3//EN';

/**
 * Escapes TEXT values according to RFC 5545 Section 3.3.11.
 */
export function escapeIcsText(value: string): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function utf8CharByteLength(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0;
  if (cp <= 0x7f) return 1;
  if (cp <= 0x7ff) return 2;
  if (cp <= 0xffff) return 3;
  return 4;
}

/**
 * Folds a content line at 75 UTF-8 octets per RFC 5545 Section 3.1
 * without ever splitting a multi-byte UTF-8 sequence.
 */
export function foldIcsLine(line: string, maxOctets = 75): string {
  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const ch of line) {
    const chBytes = utf8CharByteLength(ch);
    const limit = chunks.length === 0 ? maxOctets : maxOctets - 1; // continuation line starts with 1-byte space
    if (currentBytes + chBytes > limit && current.length > 0) {
      chunks.push(current);
      current = ch;
      currentBytes = chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0 || chunks.length === 0) {
    chunks.push(current);
  }

  return chunks.join('\r\n ');
}

function formatUtcTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}` +
    `${pad(date.getUTCMonth() + 1)}` +
    `${pad(date.getUTCDate())}T` +
    `${pad(date.getUTCHours())}` +
    `${pad(date.getUTCMinutes())}` +
    `${pad(date.getUTCSeconds())}Z`
  );
}

function isoToIcsDate(iso: string): string {
  return iso.replace(/-/g, '');
}

function sanitizeUidSegment(raw: string): string {
  const clean = String(raw || '').replace(/[^a-zA-Z0-9._-]/g, '_');
  return clean || 'item';
}

function mapPriorityToIcs(priority: 1 | 2 | 3 | 4 | undefined): number | undefined {
  switch (priority) {
    case 1:
      return 1;
    case 2:
      return 5;
    case 3:
      return 7;
    case 4:
      return 9;
    default:
      return undefined;
  }
}

function mapStatusToIcs(status: TaskStatus | undefined): 'COMPLETED' | 'CONFIRMED' | 'TENTATIVE' {
  if (status === 'done') return 'COMPLETED';
  if (status === 'in-progress') return 'CONFIRMED';
  return 'TENTATIVE';
}

function buildDescription(topic: Topic): string {
  const task = topic.task;
  const parts: string[] = [];
  const notesPlain = topic.notes?.plain?.trim();
  if (notesPlain) {
    parts.push(notesPlain);
  }
  if (task) {
    const meta: string[] = [];
    if (task.assignee?.trim()) meta.push(`Assignee: ${task.assignee.trim()}`);
    if (task.status) meta.push(`Status: ${task.status}`);
    if (typeof task.progress === 'number' && Number.isFinite(task.progress)) {
      meta.push(`Progress: ${Math.max(0, Math.min(100, Math.round(task.progress)))}%`);
    }
    if (typeof task.effortHours === 'number' && task.effortHours > 0) {
      meta.push(`Effort: ${task.effortHours}h`);
    }
    if (meta.length > 0) {
      parts.push(meta.join('\n'));
    }
  }
  return parts.join('\n\n');
}

function buildSheetEvents(sheet: Sheet, dtStamp: string): string[] {
  const eventLines: string[] = [];

  walkTopics(sheet.rootTopic, (topic) => {
    const task = topic.task;
    if (!task) return;

    const validStart = task.startDate && isoDateToUtcMs(task.startDate) !== null ? task.startDate : undefined;
    const validDue = task.dueDate && isoDateToUtcMs(task.dueDate) !== null ? task.dueDate : undefined;
    if (!validStart && !validDue) return;

    const isMilestone = Boolean(task.isMilestone);
    const startIso = isMilestone ? validDue || validStart! : validStart || validDue!;
    const endInclusiveIso = isMilestone
      ? startIso
      : validDue && validDue >= startIso
        ? validDue
        : startIso;
    const dtEndExclusiveIso = shiftIsoDate(endInclusiveIso, 1);

    const rawTitle = topic.title || 'Untitled Task';
    const summaryText =
      isMilestone && !rawTitle.startsWith('◆ ') ? `◆ ${rawTitle}` : rawTitle;

    const uid = `${sanitizeUidSegment(sheet.id)}-${sanitizeUidSegment(topic.id)}@mindflowy.app`;
    const description = buildDescription(topic);
    const icsPriority = mapPriorityToIcs(task.priority);
    const icsStatus = mapStatusToIcs(task.status);

    eventLines.push('BEGIN:VEVENT');
    eventLines.push(`UID:${uid}`);
    eventLines.push(`DTSTAMP:${dtStamp}`);
    eventLines.push(`DTSTART;VALUE=DATE:${isoToIcsDate(startIso)}`);
    eventLines.push(`DTEND;VALUE=DATE:${isoToIcsDate(dtEndExclusiveIso)}`);
    eventLines.push(`SUMMARY:${escapeIcsText(summaryText)}`);
    if (description) {
      eventLines.push(`DESCRIPTION:${escapeIcsText(description)}`);
    }
    if (icsPriority !== undefined) {
      eventLines.push(`PRIORITY:${icsPriority}`);
    }
    eventLines.push(`STATUS:${icsStatus}`);
    if (topic.labels && topic.labels.length > 0) {
      const cats = topic.labels
        .map((l) => l.trim())
        .filter(Boolean)
        .map(escapeIcsText);
      if (cats.length > 0) {
        eventLines.push(`CATEGORIES:${cats.join(',')}`);
      }
    }
    eventLines.push('END:VEVENT');
  });

  return eventLines;
}

function wrapCalendar(calendarName: string, prodId: string, eventLines: string[]): string {
  const headerLines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${prodId}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName || 'MindFlowy')}`
  ];

  const allLines = [...headerLines, ...eventLines, 'END:VCALENDAR'];
  return allLines.map((line) => foldIcsLine(line)).join('\r\n') + '\r\n';
}

/**
 * Exports all scheduled tasks and milestones in a single Sheet to an RFC 5545 `.ics` calendar string.
 */
export function exportSheetToICS(sheet: Sheet, options: ICSExportOptions = {}): string {
  const dtStamp = options.dtStamp || formatUtcTimestamp();
  const prodId = options.prodId || DEFAULT_PROD_ID;
  const calendarName = options.calendarName || sheet.title || 'MindFlowy';
  const events = buildSheetEvents(sheet, dtStamp);
  return wrapCalendar(calendarName, prodId, events);
}

/**
 * Exports all scheduled tasks and milestones across all sheets in a Workbook to an RFC 5545 `.ics` calendar string.
 */
export function exportWorkbookToICS(workbook: Workbook, options: ICSExportOptions = {}): string {
  const dtStamp = options.dtStamp || formatUtcTimestamp();
  const prodId = options.prodId || DEFAULT_PROD_ID;
  const activeSheet =
    workbook.sheets.find((s) => s.id === workbook.activeSheetId) || workbook.sheets[0];
  const calendarName = options.calendarName || activeSheet?.title || 'MindFlowy';

  const events: string[] = [];
  for (const sheet of workbook.sheets) {
    events.push(...buildSheetEvents(sheet, dtStamp));
  }
  return wrapCalendar(calendarName, prodId, events);
}
