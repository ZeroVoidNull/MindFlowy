import { codecRegistry } from '../src/core/io/codecRegistry';
import { exportToMarkdown, importFromMarkdown } from '../src/core/io/markdownIO';
import {
  createEmptyWorkbook,
  createTopic,
  createWorkbookFromTemplate,
  makeId,
  TEMPLATE_LIST
} from '../src/core/model/factory';
import { searchWorkbookTopics } from '../src/core/model/topicSearch';
import {
  countTopics,
  findTopicPath,
  findTopicWithParent
} from '../src/core/model/treeUtils';
import type {
  CustomMarkerDef,
  Sheet,
  StructureType,
  TaskStatus,
  Topic,
  TopicTask,
  Workbook
} from '../src/core/model/types';
import { diffWorkbooks } from '../src/core/model/workbookDiff';
import {
  ensureMindmapExtension,
  type MindmapBackend,
  PathSecurityError,
  sanitizeRelativePath
} from './backend';

export interface JsonSchema {
  type?: string | string[];
  description?: string;
  enum?: readonly unknown[];
  items?: JsonSchema;
  properties?: Record<string, JsonSchema>;
  required?: readonly string[];
  additionalProperties?: boolean;
  minimum?: number;
  maximum?: number;
  default?: unknown;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: JsonSchema;
}

export interface McpResourceDefinition {
  uri: string;
  name: string;
  description?: string;
  mimeType: string;
}

export interface McpResourceContent {
  uri: string;
  mimeType: string;
  text: string;
}

export class McpToolInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'McpToolInputError';
  }
}

export interface TopicNodeInput {
  title: string;
  notes?: string;
  labels?: string[];
  markers?: string[];
  href?: string;
  folded?: boolean;
  task?: TopicTask;
  callout?: string;
  children?: TopicNodeInput[];
}

export interface CompactTopicNode {
  id: string;
  title: string;
  notes?: string;
  labels?: string[];
  markers?: string[];
  task?: TopicTask;
  href?: string;
  callout?: string;
  folded?: boolean;
  children?: CompactTopicNode[];
  truncatedChildrenCount?: number;
}

const VALID_EXPORT_FORMATS = ['md', 'opml', 'csv', 'txt', 'canvas', 'svg'] as const;
type ExportFormat = (typeof VALID_EXPORT_FORMATS)[number];

const VALID_TASK_STATUSES: readonly TaskStatus[] = ['todo', 'in-progress', 'done', 'blocked'];

const VALID_STRUCTURES: readonly StructureType[] = [
  'mind-map',
  'logic-right',
  'logic-left',
  'org-down',
  'org-up',
  'tree-right',
  'fishbone-left',
  'fishbone-right',
  'timeline-horizontal',
  'timeline-vertical',
  'brace-right',
  'tree-table',
  'quadrant',
  'matrix'
];

const TEMPLATE_IDS = TEMPLATE_LIST.map((t) => t.id);

const TASK_INPUT_SCHEMA: JsonSchema = {
  type: 'object',
  description: 'Optional task metadata for a topic.',
  additionalProperties: false,
  properties: {
    status: { type: 'string', enum: VALID_TASK_STATUSES },
    progress: { type: 'number', minimum: 0, maximum: 100 },
    startDate: { type: 'string', description: 'ISO date string YYYY-MM-DD' },
    dueDate: { type: 'string', description: 'ISO date string YYYY-MM-DD' },
    assignee: { type: 'string' },
    priority: { type: 'integer', enum: [1, 2, 3, 4] },
    effortHours: { type: 'number', minimum: 0 },
    autoRollup: { type: 'boolean' }
  }
};

const TOPIC_NODE_INPUT_SCHEMA: JsonSchema = {
  type: 'object',
  required: ['title'],
  additionalProperties: false,
  properties: {
    title: { type: 'string', description: 'Topic title text' },
    notes: { type: 'string', description: 'Plain text / markdown note attached to the topic' },
    labels: { type: 'array', items: { type: 'string' }, description: 'Tag labels' },
    markers: { type: 'array', items: { type: 'string' }, description: 'Marker IDs (e.g. priority-1, task-done)' },
    href: { type: 'string', description: 'External hyperlink URL' },
    folded: { type: 'boolean', description: 'Whether child branch is collapsed' },
    callout: { type: 'string', description: 'Optional callout text' },
    task: TASK_INPUT_SCHEMA,
    children: {
      type: 'array',
      description: 'Nested child topic nodes (recursive)',
      items: { type: 'object' }
    }
  }
};

export const MCP_TOOL_DEFINITIONS: McpToolDefinition[] = [
  {
    name: 'list_mindmaps',
    description:
      'List mindmap files in the MindFlowy workspace (.mm, .xmind, .md, .opml, .canvas), optionally filtered to a relative folder.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        folder: {
          type: 'string',
          description: 'Optional relative folder path inside the workspace (e.g. "projects/2026").'
        }
      }
    }
  },
  {
    name: 'read_mindmap',
    description:
      'Read a mindmap as a compact JSON topic tree or Markdown outline, with optional sheetIndex and maxDepth.',
    inputSchema: {
      type: 'object',
      required: ['path'],
      additionalProperties: false,
      properties: {
        path: {
          type: 'string',
          description: 'Workspace-relative path to the mindmap file (e.g. "roadmap.mm").'
        },
        format: {
          type: 'string',
          enum: ['json', 'markdown'],
          default: 'json',
          description: 'Output format: "json" (compact topic tree) or "markdown" (outline).'
        },
        sheetIndex: {
          type: 'integer',
          minimum: 0,
          description: 'Optional 0-based sheet index; defaults to the workbook active sheet.'
        },
        maxDepth: {
          type: 'integer',
          minimum: 0,
          description: 'Optional maximum topic depth to return (0 = root only, 1 = root + main branches).'
        }
      }
    }
  },
  {
    name: 'create_mindmap',
    description:
      'Create a new FreeMind (.mm) mindmap from a rootTitle + nested nodes array, Markdown outline, or built-in templateId. Refuses to overwrite existing files unless overwrite is true.',
    inputSchema: {
      type: 'object',
      required: ['path'],
      additionalProperties: false,
      properties: {
        path: {
          type: 'string',
          description: 'Workspace-relative path for the new .mm file (e.g. "plans/q3.mm").'
        },
        rootTitle: {
          type: 'string',
          description: 'Root topic title (required when neither markdown nor templateId is provided).'
        },
        nodes: {
          type: 'array',
          items: TOPIC_NODE_INPUT_SCHEMA,
          description: 'Optional nested child topic nodes under the root topic.'
        },
        markdown: {
          type: 'string',
          description: 'Optional Markdown outline to convert into the new mindmap.'
        },
        templateId: {
          type: 'string',
          enum: TEMPLATE_IDS,
          description: `Optional built-in MindFlowy template ID (${TEMPLATE_IDS.join(', ')}).`
        },
        structure: {
          type: 'string',
          enum: VALID_STRUCTURES,
          description: 'Optional layout structure for the root topic (default "mind-map").'
        },
        overwrite: {
          type: 'boolean',
          default: false,
          description: 'Set to true to overwrite an existing file at path (default false).'
        }
      }
    }
  },
  {
    name: 'add_topics',
    description:
      'Append one or more child topic trees under a specified parentTopicId (or the root topic) and save the mindmap.',
    inputSchema: {
      type: 'object',
      required: ['path', 'topics'],
      additionalProperties: false,
      properties: {
        path: {
          type: 'string',
          description: 'Workspace-relative path to the mindmap file.'
        },
        parentTopicId: {
          type: 'string',
          description: 'Target parent topic ID; defaults to the selected sheet root topic.'
        },
        sheetIndex: {
          type: 'integer',
          minimum: 0,
          description: 'Optional 0-based sheet index.'
        },
        topics: {
          type: 'array',
          items: TOPIC_NODE_INPUT_SCHEMA,
          description: 'One or more topic trees to append as attached children.'
        }
      }
    }
  },
  {
    name: 'update_topic',
    description:
      'Update title, notes, labels, markers, task metadata, or folded state on a topic identified by topicId.',
    inputSchema: {
      type: 'object',
      required: ['path', 'topicId'],
      additionalProperties: false,
      properties: {
        path: {
          type: 'string',
          description: 'Workspace-relative path to the mindmap file.'
        },
        topicId: {
          type: 'string',
          description: 'ID of the topic to update.'
        },
        sheetIndex: {
          type: 'integer',
          minimum: 0,
          description: 'Optional 0-based sheet index; if omitted, all sheets are searched for topicId.'
        },
        title: {
          type: 'string',
          description: 'New topic title.'
        },
        notes: {
          type: ['string', 'null'],
          description: 'New plain-text/Markdown note; pass empty string or null to clear notes.'
        },
        labels: {
          type: 'array',
          items: { type: 'string' },
          description: 'Replacement list of tag labels (empty array clears labels).'
        },
        markers: {
          type: 'array',
          items: { type: 'string' },
          description: 'Replacement list of marker IDs (empty array clears markers).'
        },
        task: {
          type: ['object', 'null'],
          description: 'Task metadata fields to merge onto the topic, or null to remove task metadata.',
          properties: TASK_INPUT_SCHEMA.properties
        },
        folded: {
          type: 'boolean',
          description: 'Whether the topic branch is folded/collapsed.'
        }
      }
    }
  },
  {
    name: 'search_mindmaps',
    description:
      'Search across all mindmaps in the workspace by query string across topic titles, labels, notes, and callouts.',
    inputSchema: {
      type: 'object',
      required: ['query'],
      additionalProperties: false,
      properties: {
        query: {
          type: 'string',
          description: 'Search query text or regular expression pattern.'
        },
        folder: {
          type: 'string',
          description: 'Optional relative folder filter.'
        },
        caseSensitive: {
          type: 'boolean',
          default: false
        },
        useRegex: {
          type: 'boolean',
          default: false
        },
        includeNotes: {
          type: 'boolean',
          default: true
        },
        includeLabels: {
          type: 'boolean',
          default: true
        },
        includeCallouts: {
          type: 'boolean',
          default: true
        },
        maxResults: {
          type: 'integer',
          minimum: 1,
          maximum: 500,
          default: 50
        }
      }
    }
  },
  {
    name: 'export_mindmap',
    description:
      'Export a mindmap to md, opml, csv, txt, canvas (Obsidian JSON Canvas), or svg.',
    inputSchema: {
      type: 'object',
      required: ['path', 'format'],
      additionalProperties: false,
      properties: {
        path: {
          type: 'string',
          description: 'Workspace-relative path to the mindmap file.'
        },
        format: {
          type: 'string',
          enum: VALID_EXPORT_FORMATS,
          description: 'Target export format: md, opml, csv, txt, canvas, or svg.'
        },
        sheetIndex: {
          type: 'integer',
          minimum: 0,
          description: 'Optional 0-based sheet index; defaults to active sheet.'
        },
        mdMode: {
          type: 'string',
          enum: ['heading', 'list'],
          description: 'Markdown export style (only used when format is "md").'
        },
        svgTransparent: {
          type: 'boolean',
          description: 'Export SVG with transparent background (only used when format is "svg").'
        }
      }
    }
  },
  {
    name: 'diff_mindmaps',
    description:
      'Compare two mindmap files and return added, removed, and modified topics.',
    inputSchema: {
      type: 'object',
      required: ['basePath', 'targetPath'],
      additionalProperties: false,
      properties: {
        basePath: {
          type: 'string',
          description: 'Workspace-relative path to the older/base mindmap.'
        },
        targetPath: {
          type: 'string',
          description: 'Workspace-relative path to the newer/target mindmap.'
        }
      }
    }
  }
];

function asRecord(value: unknown, label = 'arguments'): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new McpToolInputError(`${label} must be a JSON object.`);
  }
  return value as Record<string, unknown>;
}

function requireString(obj: Record<string, unknown>, field: string): string {
  const val = obj[field];
  if (typeof val !== 'string' || !val.trim()) {
    throw new McpToolInputError(`"${field}" must be a non-empty string.`);
  }
  return val;
}

function optionalString(obj: Record<string, unknown>, field: string): string | undefined {
  const val = obj[field];
  if (val === undefined) return undefined;
  if (typeof val !== 'string') {
    throw new McpToolInputError(`"${field}" must be a string.`);
  }
  return val;
}

function optionalNonNegativeInt(obj: Record<string, unknown>, field: string): number | undefined {
  const val = obj[field];
  if (val === undefined) return undefined;
  if (typeof val !== 'number' || !Number.isInteger(val) || val < 0) {
    throw new McpToolInputError(`"${field}" must be a non-negative integer.`);
  }
  return val;
}

function optionalStringArray(obj: Record<string, unknown>, field: string): string[] | undefined {
  const val = obj[field];
  if (val === undefined) return undefined;
  if (!Array.isArray(val) || !val.every((item) => typeof item === 'string')) {
    throw new McpToolInputError(`"${field}" must be an array of strings.`);
  }
  return val.map((s) => s.trim()).filter((s) => s.length > 0);
}

function validateTaskInput(raw: unknown, fieldLabel = 'task'): TopicTask {
  const obj = asRecord(raw, fieldLabel);
  const task: TopicTask = {};

  if (obj.status !== undefined) {
    if (
      typeof obj.status !== 'string' ||
      !(VALID_TASK_STATUSES as readonly string[]).includes(obj.status)
    ) {
      throw new McpToolInputError(
        `${fieldLabel}.status must be one of: ${VALID_TASK_STATUSES.join(', ')}`
      );
    }
    task.status = obj.status as TaskStatus;
  }

  if (obj.progress !== undefined) {
    if (typeof obj.progress !== 'number' || Number.isNaN(obj.progress) || obj.progress < 0 || obj.progress > 100) {
      throw new McpToolInputError(`${fieldLabel}.progress must be a number between 0 and 100.`);
    }
    task.progress = obj.progress;
  }

  if (obj.startDate !== undefined) {
    if (typeof obj.startDate !== 'string') {
      throw new McpToolInputError(`${fieldLabel}.startDate must be a string.`);
    }
    task.startDate = obj.startDate;
  }

  if (obj.dueDate !== undefined) {
    if (typeof obj.dueDate !== 'string') {
      throw new McpToolInputError(`${fieldLabel}.dueDate must be a string.`);
    }
    task.dueDate = obj.dueDate;
  }

  if (obj.assignee !== undefined) {
    if (typeof obj.assignee !== 'string') {
      throw new McpToolInputError(`${fieldLabel}.assignee must be a string.`);
    }
    task.assignee = obj.assignee;
  }

  if (obj.priority !== undefined) {
    if (obj.priority !== 1 && obj.priority !== 2 && obj.priority !== 3 && obj.priority !== 4) {
      throw new McpToolInputError(`${fieldLabel}.priority must be 1, 2, 3, or 4.`);
    }
    task.priority = obj.priority;
  }

  if (obj.effortHours !== undefined) {
    if (typeof obj.effortHours !== 'number' || Number.isNaN(obj.effortHours) || obj.effortHours < 0) {
      throw new McpToolInputError(`${fieldLabel}.effortHours must be a non-negative number.`);
    }
    task.effortHours = obj.effortHours;
  }

  if (obj.autoRollup !== undefined) {
    if (typeof obj.autoRollup !== 'boolean') {
      throw new McpToolInputError(`${fieldLabel}.autoRollup must be a boolean.`);
    }
    task.autoRollup = obj.autoRollup;
  }

  return task;
}

function buildTopicFromInput(raw: unknown, label = 'node'): Topic {
  const obj = asRecord(raw, label);
  const title = requireString(obj, 'title').trim();
  const notes = optionalString(obj, 'notes');
  const labels = optionalStringArray(obj, 'labels');
  const markers = optionalStringArray(obj, 'markers');
  const href = optionalString(obj, 'href');
  const callout = optionalString(obj, 'callout');

  if (obj.folded !== undefined && typeof obj.folded !== 'boolean') {
    throw new McpToolInputError(`${label}.folded must be a boolean.`);
  }
  const task = obj.task !== undefined ? validateTaskInput(obj.task, `${label}.task`) : undefined;

  let attached: Topic[] = [];
  if (obj.children !== undefined) {
    if (!Array.isArray(obj.children)) {
      throw new McpToolInputError(`${label}.children must be an array.`);
    }
    attached = obj.children.map((child, idx) =>
      buildTopicFromInput(child, `${label}.children[${idx}]`)
    );
  }

  return createTopic(title, {
    ...(notes && notes.length > 0 ? { notes: { plain: notes } } : {}),
    ...(labels && labels.length > 0 ? { labels } : {}),
    ...(markers && markers.length > 0 ? { markers } : {}),
    ...(href && href.trim() ? { href: href.trim() } : {}),
    ...(obj.folded === true ? { folded: true } : {}),
    ...(task && Object.keys(task).length > 0 ? { task } : {}),
    ...(callout && callout.trim() ? { callout: { id: makeId('co'), title: callout.trim() } } : {}),
    children: { attached }
  });
}

function selectSheet(
  workbook: Workbook,
  sheetIndex?: number
): { sheet: Sheet; sheetIndex: number } {
  if (!workbook.sheets || workbook.sheets.length === 0) {
    throw new Error('Workbook contains no sheets.');
  }
  if (sheetIndex !== undefined) {
    if (sheetIndex < 0 || sheetIndex >= workbook.sheets.length) {
      throw new McpToolInputError(
        `sheetIndex ${sheetIndex} out of range (workbook has ${workbook.sheets.length} sheet(s)).`
      );
    }
    return { sheet: workbook.sheets[sheetIndex], sheetIndex };
  }
  const activeIdx = workbook.sheets.findIndex((s) => s.id === workbook.activeSheetId);
  const idx = activeIdx >= 0 ? activeIdx : 0;
  return { sheet: workbook.sheets[idx], sheetIndex: idx };
}

export function buildCompactTopicTree(
  topic: Topic,
  maxDepth?: number,
  currentDepth = 0
): CompactTopicNode {
  const node: CompactTopicNode = {
    id: topic.id,
    title: topic.title
  };

  if (topic.notes?.plain) node.notes = topic.notes.plain;
  if (topic.labels && topic.labels.length > 0) node.labels = [...topic.labels];
  if (topic.markers && topic.markers.length > 0) node.markers = [...topic.markers];
  if (topic.task && Object.keys(topic.task).length > 0) node.task = { ...topic.task };
  if (topic.href) node.href = topic.href;
  if (topic.callout?.title) node.callout = topic.callout.title;
  if (topic.folded) node.folded = true;

  const attached = topic.children?.attached || [];
  if (attached.length > 0) {
    if (maxDepth !== undefined && currentDepth >= maxDepth) {
      node.truncatedChildrenCount = attached.length;
    } else {
      node.children = attached.map((child) =>
        buildCompactTopicTree(child, maxDepth, currentDepth + 1)
      );
    }
  }

  return node;
}

function pruneTopicToDepth(topic: Topic, maxDepth: number, currentDepth = 0): Topic {
  if (currentDepth >= maxDepth) {
    return {
      ...topic,
      children: { attached: [] }
    };
  }
  return {
    ...topic,
    children: {
      attached: (topic.children?.attached || []).map((child) =>
        pruneTopicToDepth(child, maxDepth, currentDepth + 1)
      ),
      detached: topic.children?.detached,
      summary: topic.children?.summary
    }
  };
}

function collectCustomMarkers(workbook: Workbook): CustomMarkerDef[] {
  const list: CustomMarkerDef[] = [];
  for (const grp of workbook.embeddedCustomMarkers || []) {
    list.push(...grp.markers);
  }
  return list;
}

export function encodeResourceUri(relPath: string): string {
  const encoded = relPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `mindflowy://map/${encoded}`;
}

export function decodeResourceUri(uri: string): string {
  const prefix = 'mindflowy://map/';
  if (typeof uri !== 'string' || !uri.startsWith(prefix)) {
    throw new PathSecurityError(`Invalid MindFlowy resource URI: "${uri}". Expected "mindflowy://map/<relPath>".`);
  }
  const rawSuffix = uri.slice(prefix.length);
  if (!rawSuffix) {
    throw new PathSecurityError('Resource URI is missing mindmap path.');
  }
  let decoded: string;
  try {
    decoded = rawSuffix
      .split('/')
      .map((seg) => decodeURIComponent(seg))
      .join('/');
  } catch {
    throw new PathSecurityError(`Malformed percent-encoding in resource URI: "${uri}"`);
  }
  return sanitizeRelativePath(decoded);
}

export function serializeWorkbookForResource(relPath: string, workbook: Workbook): string {
  const { sheet, sheetIndex } = selectSheet(workbook);
  return JSON.stringify(
    {
      path: relPath,
      sheetCount: workbook.sheets.length,
      sheetIndex,
      sheetId: sheet.id,
      sheetTitle: sheet.title,
      sheets: workbook.sheets.map((s, idx) => ({
        index: idx,
        id: s.id,
        title: s.title,
        topicCount: countTopics(s.rootTopic)
      })),
      root: buildCompactTopicTree(sheet.rootTopic)
    },
    null,
    2
  );
}

export interface MindFlowyToolRegistry {
  listTools(): McpToolDefinition[];
  hasTool(name: string): boolean;
  callTool(name: string, rawArgs: unknown): Promise<unknown>;
  listResources(): Promise<McpResourceDefinition[]>;
  readResource(uri: string): Promise<McpResourceContent>;
}

export function createMindFlowyToolRegistry(backend: MindmapBackend): MindFlowyToolRegistry {
  const toolNames = new Set(MCP_TOOL_DEFINITIONS.map((t) => t.name));

  async function handleListMindmaps(args: Record<string, unknown>) {
    const folder = optionalString(args, 'folder');
    const files = await backend.listMindmaps(folder);
    return {
      mode: backend.mode,
      location: backend.location,
      folder: folder?.trim() || undefined,
      count: files.length,
      files
    };
  }

  async function handleReadMindmap(args: Record<string, unknown>) {
    const relPath = requireString(args, 'path');
    const format = optionalString(args, 'format') || 'json';
    if (format !== 'json' && format !== 'markdown') {
      throw new McpToolInputError('format must be "json" or "markdown".');
    }
    const sheetIndexArg = optionalNonNegativeInt(args, 'sheetIndex');
    const maxDepth = optionalNonNegativeInt(args, 'maxDepth');

    const loaded = await backend.readWorkbook(relPath);
    const { sheet, sheetIndex } = selectSheet(loaded.workbook, sheetIndexArg);

    const sheetList = loaded.workbook.sheets.map((s, idx) => ({
      index: idx,
      id: s.id,
      title: s.title
    }));

    if (format === 'markdown') {
      const effectiveSheet: Sheet =
        maxDepth !== undefined
          ? { ...sheet, rootTopic: pruneTopicToDepth(sheet.rootTopic, maxDepth) }
          : sheet;
      const markdown = exportToMarkdown(loaded.workbook, { mode: 'heading' }, effectiveSheet);
      return {
        path: loaded.relPath,
        format: 'markdown',
        sheetIndex,
        sheetId: sheet.id,
        sheetTitle: sheet.title,
        sheetCount: loaded.workbook.sheets.length,
        sheets: sheetList,
        topicCount: countTopics(sheet.rootTopic),
        etag: loaded.etag,
        updatedAt: loaded.updatedAt,
        markdown
      };
    }

    return {
      path: loaded.relPath,
      format: 'json',
      sheetIndex,
      sheetId: sheet.id,
      sheetTitle: sheet.title,
      sheetCount: loaded.workbook.sheets.length,
      sheets: sheetList,
      topicCount: countTopics(sheet.rootTopic),
      etag: loaded.etag,
      updatedAt: loaded.updatedAt,
      root: buildCompactTopicTree(sheet.rootTopic, maxDepth)
    };
  }

  async function handleCreateMindmap(args: Record<string, unknown>) {
    const rawPath = requireString(args, 'path');
    const targetPath = ensureMindmapExtension(rawPath, '.mm');
    const rootTitle = optionalString(args, 'rootTitle')?.trim();
    const markdown = optionalString(args, 'markdown');
    const templateId = optionalString(args, 'templateId')?.trim();
    const structure = optionalString(args, 'structure')?.trim();
    const overwrite = args.overwrite === true;

    if (args.overwrite !== undefined && typeof args.overwrite !== 'boolean') {
      throw new McpToolInputError('"overwrite" must be a boolean.');
    }
    if (structure && !(VALID_STRUCTURES as readonly string[]).includes(structure)) {
      throw new McpToolInputError(
        `Invalid structure "${structure}". Valid values: ${VALID_STRUCTURES.join(', ')}`
      );
    }

    if (!rootTitle && !markdown && !templateId) {
      throw new McpToolInputError(
        'create_mindmap requires at least one of "rootTitle", "markdown", or "templateId".'
      );
    }

    let workbook: Workbook;
    if (templateId) {
      if (!TEMPLATE_IDS.includes(templateId)) {
        throw new McpToolInputError(
          `Unknown templateId "${templateId}". Valid templates: ${TEMPLATE_IDS.join(', ')}`
        );
      }
      workbook = createWorkbookFromTemplate(templateId);
      if (rootTitle) {
        const activeSheet =
          workbook.sheets.find((s) => s.id === workbook.activeSheetId) || workbook.sheets[0];
        activeSheet.title = rootTitle;
        activeSheet.rootTopic.title = rootTitle;
      }
    } else if (markdown !== undefined) {
      if (!markdown.trim()) {
        throw new McpToolInputError('"markdown" must be a non-empty string.');
      }
      workbook = importFromMarkdown(markdown, targetPath);
      workbook.sourceFormat = 'mm';
      if (rootTitle) {
        workbook.sheets[0].title = rootTitle;
        workbook.sheets[0].rootTopic.title = rootTitle;
      }
    } else {
      workbook = createEmptyWorkbook(rootTitle!);
      const activeSheet = workbook.sheets[0];
      activeSheet.title = rootTitle!;
      activeSheet.rootTopic.children.attached = [];
      if (args.nodes !== undefined) {
        if (!Array.isArray(args.nodes)) {
          throw new McpToolInputError('"nodes" must be an array of topic nodes.');
        }
        activeSheet.rootTopic.children.attached = args.nodes.map((n, idx) =>
          buildTopicFromInput(n, `nodes[${idx}]`)
        );
      }
    }

    if (structure) {
      const activeSheet =
        workbook.sheets.find((s) => s.id === workbook.activeSheetId) || workbook.sheets[0];
      activeSheet.rootTopic.structure = structure as StructureType;
    }

    workbook.filePath = targetPath;
    workbook.sourceFormat = 'mm';

    const saved = await backend.writeWorkbook(targetPath, workbook, { overwrite });
    const activeSheet =
      workbook.sheets.find((s) => s.id === workbook.activeSheetId) || workbook.sheets[0];

    return {
      created: true,
      path: saved.relPath,
      sheetId: activeSheet.id,
      rootTopicId: activeSheet.rootTopic.id,
      topicCount: countTopics(activeSheet.rootTopic),
      size: saved.size,
      etag: saved.etag,
      updatedAt: saved.updatedAt,
      root: buildCompactTopicTree(activeSheet.rootTopic)
    };
  }

  async function handleAddTopics(args: Record<string, unknown>) {
    const relPath = requireString(args, 'path');
    const parentTopicId = optionalString(args, 'parentTopicId')?.trim();
    const sheetIndexArg = optionalNonNegativeInt(args, 'sheetIndex');

    if (!Array.isArray(args.topics) || args.topics.length === 0) {
      throw new McpToolInputError('"topics" must be a non-empty array of topic nodes.');
    }

    const loaded = await backend.readWorkbook(relPath);
    const workbook = loaded.workbook;

    let targetSheet: Sheet | undefined;
    let targetSheetIndex = 0;
    let targetParent: Topic | undefined;

    if (sheetIndexArg !== undefined) {
      const selected = selectSheet(workbook, sheetIndexArg);
      targetSheet = selected.sheet;
      targetSheetIndex = selected.sheetIndex;
      if (parentTopicId) {
        const found = findTopicWithParent(targetSheet.rootTopic, parentTopicId);
        if (!found) {
          throw new McpToolInputError(
            `Parent topic "${parentTopicId}" not found in sheet ${targetSheetIndex}.`
          );
        }
        targetParent = found.topic;
      } else {
        targetParent = targetSheet.rootTopic;
      }
    } else if (parentTopicId) {
      for (let i = 0; i < workbook.sheets.length; i++) {
        const found = findTopicWithParent(workbook.sheets[i].rootTopic, parentTopicId);
        if (found) {
          targetSheet = workbook.sheets[i];
          targetSheetIndex = i;
          targetParent = found.topic;
          break;
        }
      }
      if (!targetSheet || !targetParent) {
        throw new McpToolInputError(
          `Parent topic "${parentTopicId}" not found in "${loaded.relPath}".`
        );
      }
    } else {
      const selected = selectSheet(workbook);
      targetSheet = selected.sheet;
      targetSheetIndex = selected.sheetIndex;
      targetParent = targetSheet.rootTopic;
    }

    const newTopics = args.topics.map((item, idx) =>
      buildTopicFromInput(item, `topics[${idx}]`)
    );

    if (!targetParent.children) {
      targetParent.children = { attached: [] };
    }
    targetParent.children.attached.push(...newTopics);

    const saved = await backend.writeWorkbook(loaded.relPath, workbook, { overwrite: true });

    return {
      path: saved.relPath,
      sheetIndex: targetSheetIndex,
      sheetId: targetSheet.id,
      parentTopicId: targetParent.id,
      addedCount: newTopics.reduce((sum, t) => sum + countTopics(t), 0),
      addedTopics: newTopics.map((t) => buildCompactTopicTree(t)),
      totalTopics: countTopics(targetSheet.rootTopic),
      etag: saved.etag,
      updatedAt: saved.updatedAt
    };
  }

  async function handleUpdateTopic(args: Record<string, unknown>) {
    const relPath = requireString(args, 'path');
    const topicId = requireString(args, 'topicId').trim();
    const sheetIndexArg = optionalNonNegativeInt(args, 'sheetIndex');

    const hasTitle = args.title !== undefined;
    const hasNotes = args.notes !== undefined;
    const hasLabels = args.labels !== undefined;
    const hasMarkers = args.markers !== undefined;
    const hasTask = args.task !== undefined;
    const hasFolded = args.folded !== undefined;

    if (!hasTitle && !hasNotes && !hasLabels && !hasMarkers && !hasTask && !hasFolded) {
      throw new McpToolInputError(
        'update_topic requires at least one field to update: title, notes, labels, markers, task, or folded.'
      );
    }

    if (hasTitle && (typeof args.title !== 'string' || !args.title.trim())) {
      throw new McpToolInputError('"title" must be a non-empty string.');
    }
    if (hasNotes && args.notes !== null && typeof args.notes !== 'string') {
      throw new McpToolInputError('"notes" must be a string or null.');
    }
    const labels = hasLabels ? optionalStringArray(args, 'labels') : undefined;
    const markers = hasMarkers ? optionalStringArray(args, 'markers') : undefined;
    if (hasFolded && typeof args.folded !== 'boolean') {
      throw new McpToolInputError('"folded" must be a boolean.');
    }
    const taskUpdate =
      hasTask && args.task !== null ? validateTaskInput(args.task, 'task') : undefined;

    const loaded = await backend.readWorkbook(relPath);
    const workbook = loaded.workbook;

    let targetSheet: Sheet | undefined;
    let targetSheetIndex = 0;
    let targetTopic: Topic | undefined;

    if (sheetIndexArg !== undefined) {
      const selected = selectSheet(workbook, sheetIndexArg);
      const found = findTopicWithParent(selected.sheet.rootTopic, topicId);
      if (found) {
        targetSheet = selected.sheet;
        targetSheetIndex = selected.sheetIndex;
        targetTopic = found.topic;
      }
    } else {
      for (let i = 0; i < workbook.sheets.length; i++) {
        const found = findTopicWithParent(workbook.sheets[i].rootTopic, topicId);
        if (found) {
          targetSheet = workbook.sheets[i];
          targetSheetIndex = i;
          targetTopic = found.topic;
          break;
        }
      }
    }

    if (!targetSheet || !targetTopic) {
      throw new McpToolInputError(`Topic "${topicId}" not found in "${loaded.relPath}".`);
    }

    const updatedFields: string[] = [];

    if (hasTitle) {
      targetTopic.title = (args.title as string).trim();
      updatedFields.push('title');
    }

    if (hasNotes) {
      if (args.notes === null || (args.notes as string).length === 0) {
        delete targetTopic.notes;
      } else {
        targetTopic.notes = { plain: args.notes as string };
      }
      updatedFields.push('notes');
    }

    if (hasLabels) {
      if (!labels || labels.length === 0) {
        delete targetTopic.labels;
      } else {
        targetTopic.labels = labels;
      }
      updatedFields.push('labels');
    }

    if (hasMarkers) {
      if (!markers || markers.length === 0) {
        delete targetTopic.markers;
      } else {
        targetTopic.markers = markers;
      }
      updatedFields.push('markers');
    }

    if (hasTask) {
      if (args.task === null) {
        delete targetTopic.task;
      } else if (taskUpdate) {
        targetTopic.task = {
          ...(targetTopic.task || {}),
          ...taskUpdate
        };
      }
      updatedFields.push('task');
    }

    if (hasFolded) {
      if (args.folded === true) {
        targetTopic.folded = true;
      } else {
        delete targetTopic.folded;
      }
      updatedFields.push('folded');
    }

    const saved = await backend.writeWorkbook(loaded.relPath, workbook, { overwrite: true });

    return {
      path: saved.relPath,
      sheetIndex: targetSheetIndex,
      sheetId: targetSheet.id,
      topicId: targetTopic.id,
      updatedFields,
      topic: buildCompactTopicTree(targetTopic, 0),
      etag: saved.etag,
      updatedAt: saved.updatedAt
    };
  }

  async function handleSearchMindmaps(args: Record<string, unknown>) {
    const query = requireString(args, 'query');
    const folder = optionalString(args, 'folder');
    const caseSensitive = Boolean(args.caseSensitive);
    const useRegex = Boolean(args.useRegex);
    const includeNotes = args.includeNotes !== false;
    const includeLabels = args.includeLabels !== false;
    const includeCallouts = args.includeCallouts !== false;
    const maxResults = optionalNonNegativeInt(args, 'maxResults') ?? 50;

    if (maxResults < 1 || maxResults > 500) {
      throw new McpToolInputError('"maxResults" must be between 1 and 500.');
    }

    if (useRegex) {
      try {
        new RegExp(query, caseSensitive ? '' : 'i');
      } catch (err) {
        throw new McpToolInputError(
          `Invalid regex pattern: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    const files = await backend.listMindmaps(folder);
    const matches: Array<{
      path: string;
      sheetIndex: number;
      sheetId: string;
      sheetTitle: string;
      topicId: string;
      title: string;
      breadcrumb: string[];
      matchedFields: string[];
      notes?: string;
      labels?: string[];
      callout?: string;
    }> = [];
    const errors: Array<{ path: string; error: string }> = [];
    let totalMatches = 0;

    for (const file of files) {
      let loaded;
      try {
        loaded = await backend.readWorkbook(file.relPath);
      } catch (err) {
        errors.push({
          path: file.relPath,
          error: err instanceof Error ? err.message : String(err)
        });
        continue;
      }

      const result = searchWorkbookTopics(loaded.workbook, query, {
        scope: 'workbook',
        caseSensitive,
        useRegex,
        includeNotes,
        includeLabels,
        includeCallouts
      });

      if (result.invalidRegex) {
        throw new McpToolInputError(`Invalid regex pattern: ${result.invalidRegex}`);
      }

      for (const m of result.matches) {
        totalMatches += 1;
        if (matches.length >= maxResults) continue;

        const sheetIndex = loaded.workbook.sheets.findIndex((s) => s.id === m.sheetId);
        const sheet = sheetIndex >= 0 ? loaded.workbook.sheets[sheetIndex] : loaded.workbook.sheets[0];
        const pathTopics = sheet ? findTopicPath(sheet.rootTopic, m.topicId) : null;
        const topic = pathTopics ? pathTopics[pathTopics.length - 1] : undefined;

        matches.push({
          path: file.relPath,
          sheetIndex: sheetIndex >= 0 ? sheetIndex : 0,
          sheetId: m.sheetId,
          sheetTitle: m.sheetTitle,
          topicId: m.topicId,
          title: topic?.title || '',
          breadcrumb: pathTopics ? pathTopics.map((t) => t.title) : [],
          matchedFields: m.matchedFields,
          ...(topic?.notes?.plain ? { notes: topic.notes.plain } : {}),
          ...(topic?.labels && topic.labels.length > 0 ? { labels: topic.labels } : {}),
          ...(topic?.callout?.title ? { callout: topic.callout.title } : {})
        });
      }
    }

    return {
      query,
      searchedFiles: files.length,
      totalMatches,
      truncated: totalMatches > matches.length,
      matches,
      ...(errors.length > 0 ? { errors } : {})
    };
  }

  async function handleExportMindmap(args: Record<string, unknown>) {
    const relPath = requireString(args, 'path');
    const format = requireString(args, 'format').toLowerCase() as ExportFormat;
    if (!(VALID_EXPORT_FORMATS as readonly string[]).includes(format)) {
      throw new McpToolInputError(
        `Unsupported export format "${format}". Supported formats: ${VALID_EXPORT_FORMATS.join(', ')}`
      );
    }

    const sheetIndexArg = optionalNonNegativeInt(args, 'sheetIndex');
    const mdMode = optionalString(args, 'mdMode');
    if (mdMode !== undefined && mdMode !== 'heading' && mdMode !== 'list') {
      throw new McpToolInputError('"mdMode" must be "heading" or "list".');
    }
    const svgTransparent = Boolean(args.svgTransparent);

    const loaded = await backend.readWorkbook(relPath);
    const { sheet, sheetIndex } = selectSheet(loaded.workbook, sheetIndexArg);

    const exporter = codecRegistry.getExporter(format);
    if (!exporter) {
      throw new Error(`Exporter "${format}" is not registered.`);
    }

    const output = await exporter.export(loaded.workbook, sheet, {
      customMarkers: collectCustomMarkers(loaded.workbook),
      customGroups: loaded.workbook.embeddedCustomMarkers || [],
      options: {
        mdMode: mdMode || 'heading',
        svgTransparent
      }
    });

    const content = typeof output === 'string' ? output : Buffer.from(output).toString('utf8');

    return {
      path: loaded.relPath,
      sheetIndex,
      sheetId: sheet.id,
      sheetTitle: sheet.title,
      format,
      ext: exporter.ext,
      mimeType: exporter.mimeType,
      content
    };
  }

  async function handleDiffMindmaps(args: Record<string, unknown>) {
    const basePath = requireString(args, 'basePath');
    const targetPath = requireString(args, 'targetPath');

    const [base, target] = await Promise.all([
      backend.readWorkbook(basePath),
      backend.readWorkbook(targetPath)
    ]);

    const diff = diffWorkbooks(base.workbook, target.workbook);
    return {
      basePath: base.relPath,
      targetPath: target.relPath,
      addedCount: diff.addedCount,
      removedCount: diff.removedCount,
      modifiedCount: diff.modifiedCount,
      totalChanges: diff.addedCount + diff.removedCount + diff.modifiedCount,
      entries: diff.entries
    };
  }

  return {
    listTools(): McpToolDefinition[] {
      return MCP_TOOL_DEFINITIONS;
    },

    hasTool(name: string): boolean {
      return toolNames.has(name);
    },

    async callTool(name: string, rawArgs: unknown): Promise<unknown> {
      const args = asRecord(rawArgs, 'arguments');
      switch (name) {
        case 'list_mindmaps':
          return handleListMindmaps(args);
        case 'read_mindmap':
          return handleReadMindmap(args);
        case 'create_mindmap':
          return handleCreateMindmap(args);
        case 'add_topics':
          return handleAddTopics(args);
        case 'update_topic':
          return handleUpdateTopic(args);
        case 'search_mindmaps':
          return handleSearchMindmaps(args);
        case 'export_mindmap':
          return handleExportMindmap(args);
        case 'diff_mindmaps':
          return handleDiffMindmaps(args);
        default:
          throw new McpToolInputError(`Unknown tool: "${name}"`);
      }
    },

    async listResources(): Promise<McpResourceDefinition[]> {
      const files = await backend.listMindmaps();
      return files.map((file) => ({
        uri: encodeResourceUri(file.relPath),
        name: file.relPath,
        description: `MindFlowy mindmap (${file.ext}, ${file.size} bytes)`,
        mimeType: 'application/json'
      }));
    },

    async readResource(uri: string): Promise<McpResourceContent> {
      const relPath = decodeResourceUri(uri);
      const loaded = await backend.readWorkbook(relPath);
      return {
        uri: encodeResourceUri(loaded.relPath),
        mimeType: 'application/json',
        text: serializeWorkbookForResource(loaded.relPath, loaded.workbook)
      };
    }
  };
}
