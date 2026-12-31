import { createEmptyWorkbook } from '../model/factory';
import type {
  Relationship,
  Sheet,
  Topic,
  Workbook
} from '../model/types';

// ---------------------------------------------------------------------------
// Logical Clock (Lamport + deterministic clientId total order)
// ---------------------------------------------------------------------------

export interface CollabClock {
  ts: number;
  clientId: string;
}

export const ZERO_CLOCK: CollabClock = { ts: 0, clientId: '' };

/**
 * Total-order comparator for logical clocks.
 * Returns < 0 if a < b, > 0 if a > b, 0 if identical.
 */
export function compareClocks(a: CollabClock, b: CollabClock): number {
  if (a.ts !== b.ts) return a.ts - b.ts;
  if (a.clientId < b.clientId) return -1;
  if (a.clientId > b.clientId) return 1;
  return 0;
}

/**
 * Produces the next strictly greater logical clock for `clientId`.
 */
export function nextClock(prev: CollabClock | number, clientId: string): CollabClock {
  const prevTs = typeof prev === 'number' ? prev : prev.ts;
  return { ts: Math.max(0, prevTs) + 1, clientId };
}

/**
 * Advances a local Lamport timestamp upon observing a remote timestamp.
 */
export function advanceClock(localTs: number, remoteTs: number): number {
  return Math.max(localTs, remoteTs) + 1;
}

function maxClock(a: CollabClock | undefined, b: CollabClock): CollabClock {
  if (!a) return b;
  return compareClocks(b, a) > 0 ? b : a;
}

// ---------------------------------------------------------------------------
// Fine-Grained CRDT Operations
// ---------------------------------------------------------------------------

export type TopicContainerKind = 'attached' | 'detached' | 'summary';

export const TOPIC_LWW_FIELDS = [
  'title',
  'notes',
  'style',
  'task',
  'labels',
  'markers',
  'folded',
  'href',
  'topicLinkId',
  'equation',
  'callout',
  'position',
  'side',
  'structure',
  'comments',
  'image',
  'attachments',
  'boundaries',
  'summaries'
] as const;

export type TopicLwwField = (typeof TOPIC_LWW_FIELDS)[number];

export type TopicPatchFields = Partial<{
  title: string;
  notes: Topic['notes'] | null;
  style: Topic['style'] | null;
  task: Topic['task'] | null;
  labels: Topic['labels'] | null;
  markers: Topic['markers'] | null;
  folded: boolean | null;
  href: string | null;
  topicLinkId: string | null;
  equation: Topic['equation'] | null;
  callout: Topic['callout'] | null;
  position: Topic['position'] | null;
  side: Topic['side'] | null;
  structure: Topic['structure'] | null;
  comments: Topic['comments'] | null;
  image: Topic['image'] | null;
  attachments: Topic['attachments'] | null;
  boundaries: Topic['boundaries'] | null;
  summaries: Topic['summaries'] | null;
}>;

export const SHEET_CONFIG_FIELDS = [
  'title',
  'themeId',
  'themeOverrides',
  'nodeShape',
  'lineStyle',
  'rainbowBranches',
  'taperedLines',
  'sketchMode',
  'autoNumbering',
  'layoutDensity',
  'backgroundColor'
] as const;

export type SheetConfigField = (typeof SHEET_CONFIG_FIELDS)[number];

export type SheetConfigFields = Partial<{
  title: string;
  themeId: string;
  themeOverrides: Sheet['themeOverrides'] | null;
  nodeShape: Sheet['nodeShape'] | null;
  lineStyle: Sheet['lineStyle'] | null;
  rainbowBranches: boolean | null;
  taperedLines: boolean | null;
  sketchMode: boolean | null;
  autoNumbering: Sheet['autoNumbering'] | null;
  layoutDensity: Sheet['layoutDensity'] | null;
  backgroundColor: string | null;
}>;

export interface TopicUpsertOp {
  opId: string;
  clock: CollabClock;
  kind: 'topic.upsert';
  sheetId: string;
  topicId: string;
  parentId?: string | null;
  container?: TopicContainerKind;
  orderIndex?: number;
  fields: TopicPatchFields;
}

export interface TopicMoveOp {
  opId: string;
  clock: CollabClock;
  kind: 'topic.move';
  sheetId: string;
  topicId: string;
  parentId: string;
  container: TopicContainerKind;
  orderIndex: number;
  side?: Topic['side'] | null;
}

export interface TopicDeleteOp {
  opId: string;
  clock: CollabClock;
  kind: 'topic.delete';
  sheetId: string;
  topicId: string;
}

export interface SheetUpsertOp {
  opId: string;
  clock: CollabClock;
  kind: 'sheet.upsert';
  sheetId: string;
  title: string;
  rootTopicId: string;
  rootTopicTitle: string;
  themeId: string;
  orderIndex: number;
  config?: SheetConfigFields;
}

export interface SheetDeleteOp {
  opId: string;
  clock: CollabClock;
  kind: 'sheet.delete';
  sheetId: string;
}

export interface SheetConfigOp {
  opId: string;
  clock: CollabClock;
  kind: 'sheet.config';
  sheetId: string;
  fields: SheetConfigFields;
}

export interface RelationshipUpsertOp {
  opId: string;
  clock: CollabClock;
  kind: 'relationship.upsert';
  sheetId: string;
  relationship: Relationship;
}

export interface RelationshipDeleteOp {
  opId: string;
  clock: CollabClock;
  kind: 'relationship.delete';
  sheetId: string;
  relationshipId: string;
}

export type CollabOp =
  | TopicUpsertOp
  | TopicMoveOp
  | TopicDeleteOp
  | SheetUpsertOp
  | SheetDeleteOp
  | SheetConfigOp
  | RelationshipUpsertOp
  | RelationshipDeleteOp;

// ---------------------------------------------------------------------------
// Internal Normalized CRDT Records (guarantee commutative materialization)
// ---------------------------------------------------------------------------

export interface CrdtMoveEntry {
  opId: string;
  clock: CollabClock;
  topicId: string;
  parentId: string;
  container: TopicContainerKind;
  orderIndex: number;
}

export interface CrdtTopicRecord {
  id: string;
  createClock: CollabClock;
  fields: Record<string, unknown>;
}

export interface CrdtSheetRecord {
  id: string;
  rootTopicId: string;
  createClock: CollabClock;
  orderIndex: number;
  orderClock: CollabClock;
  config: Record<string, unknown>;
}

export interface CrdtRelationshipRecord {
  id: string;
  createClock: CollabClock;
  clock: CollabClock;
  data: Relationship;
}

export interface CollabDocState {
  workbook: Workbook;
  fieldClocks: Record<string, CollabClock>;
  tombstones: Record<string, CollabClock>;
  seenOpIds: Set<string>;
  lamport: number;
  /** Internal normalized tables for deterministic, cycle-free tree reconstruction */
  topicsBySheet: Record<string, Record<string, CrdtTopicRecord>>;
  sheetsById: Record<string, CrdtSheetRecord>;
  relationshipsBySheet: Record<string, Record<string, CrdtRelationshipRecord>>;
  moveLogsBySheet: Record<string, CrdtMoveEntry[]>;
}

export interface CreateCollabDocStateOptions {
  fieldClocks?: Record<string, CollabClock>;
  tombstones?: Record<string, CollabClock>;
  lamport?: number;
  seenOpIds?: Iterable<string>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function cloneValue<T>(val: T): T {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  return structuredClone(val);
}

function stableJsonStringify(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableJsonStringify(v)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJsonStringify(obj[k])}`).join(',')}}`;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if ((a === undefined || a === null) && (b === undefined || b === null)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  return stableJsonStringify(a) === stableJsonStringify(b);
}

function topicFieldKey(sheetId: string, topicId: string, field: string): string {
  return `topic:${sheetId}:${topicId}:${field}`;
}

function topicTombstoneKey(sheetId: string, topicId: string): string {
  return `topic:${sheetId}:${topicId}`;
}

function sheetConfigKey(sheetId: string, field: string): string {
  return `sheet:${sheetId}:${field}`;
}

function sheetTombstoneKey(sheetId: string): string {
  return `sheet:${sheetId}`;
}

function relFieldKey(sheetId: string, relId: string): string {
  return `rel:${sheetId}:${relId}`;
}

function relTombstoneKey(sheetId: string, relId: string): string {
  return `rel:${sheetId}:${relId}`;
}

function makeOpId(clock: CollabClock, suffix: string): string {
  return `${clock.ts}:${clock.clientId}:${suffix}`;
}

function extractTopicFields(topic: Topic): Record<string, unknown> {
  const fields: Record<string, unknown> = { title: topic.title };
  for (const f of TOPIC_LWW_FIELDS) {
    if (f === 'title') continue;
    const val = topic[f];
    if (val !== undefined) {
      fields[f] = cloneValue(val);
    }
  }
  return fields;
}

function extractSheetConfig(sheet: Sheet): Record<string, unknown> {
  const cfg: Record<string, unknown> = {
    title: sheet.title,
    themeId: sheet.themeId
  };
  for (const f of SHEET_CONFIG_FIELDS) {
    if (f === 'title' || f === 'themeId') continue;
    const val = sheet[f];
    if (val !== undefined) {
      cfg[f] = cloneValue(val);
    }
  }
  return cfg;
}

interface FlatTopicInfo {
  topic: Topic;
  parentId: string | null;
  container: TopicContainerKind | 'root';
  orderIndex: number;
}

function flattenSheetTopics(root: Topic): Map<string, FlatTopicInfo> {
  const map = new Map<string, FlatTopicInfo>();
  const visit = (
    topic: Topic,
    parentId: string | null,
    container: TopicContainerKind | 'root',
    orderIndex: number
  ) => {
    map.set(topic.id, { topic, parentId, container, orderIndex });
    const attached = topic.children?.attached || [];
    for (let i = 0; i < attached.length; i++) {
      visit(attached[i], topic.id, 'attached', i);
    }
    const detached = topic.children?.detached || [];
    for (let i = 0; i < detached.length; i++) {
      visit(detached[i], topic.id, 'detached', i);
    }
    const summary = topic.children?.summary || [];
    for (let i = 0; i < summary.length; i++) {
      visit(summary[i], topic.id, 'summary', i);
    }
  };
  visit(root, null, 'root', 0);
  return map;
}

// ---------------------------------------------------------------------------
// State Initialization & Deterministic Materialization
// ---------------------------------------------------------------------------

/**
 * Creates a CRDT document state initialized from an existing Workbook snapshot.
 */
export function createCollabDocState(
  workbook: Workbook,
  _clientId: string,
  opts: CreateCollabDocStateOptions = {}
): CollabDocState {
  const clonedWb = cloneValue(workbook);
  const fieldClocks: Record<string, CollabClock> = opts.fieldClocks
    ? cloneValue(opts.fieldClocks)
    : {};
  const tombstones: Record<string, CollabClock> = opts.tombstones
    ? cloneValue(opts.tombstones)
    : {};
  const seenOpIds = new Set<string>(opts.seenOpIds || []);
  let lamport = opts.lamport ?? 0;

  for (const clk of Object.values(fieldClocks)) {
    if (clk.ts > lamport) lamport = clk.ts;
  }
  for (const clk of Object.values(tombstones)) {
    if (clk.ts > lamport) lamport = clk.ts;
  }

  const topicsBySheet: Record<string, Record<string, CrdtTopicRecord>> = {};
  const sheetsById: Record<string, CrdtSheetRecord> = {};
  const relationshipsBySheet: Record<string, Record<string, CrdtRelationshipRecord>> = {};
  const moveLogsBySheet: Record<string, CrdtMoveEntry[]> = {};

  clonedWb.sheets.forEach((sheet, sheetIdx) => {
    const baseCfg = extractSheetConfig(sheet);
    sheetsById[sheet.id] = {
      id: sheet.id,
      rootTopicId: sheet.rootTopic.id,
      createClock: ZERO_CLOCK,
      orderIndex: sheetIdx,
      orderClock: ZERO_CLOCK,
      config: baseCfg
    };
    for (const f of Object.keys(baseCfg)) {
      const k = sheetConfigKey(sheet.id, f);
      if (!fieldClocks[k]) fieldClocks[k] = ZERO_CLOCK;
    }

    const topicTable: Record<string, CrdtTopicRecord> = {};
    const moves: CrdtMoveEntry[] = [];
    const flat = flattenSheetTopics(sheet.rootTopic);

    for (const [topicId, info] of flat.entries()) {
      const fields = extractTopicFields(info.topic);
      topicTable[topicId] = {
        id: topicId,
        createClock: ZERO_CLOCK,
        fields
      };
      for (const f of Object.keys(fields)) {
        const k = topicFieldKey(sheet.id, topicId, f);
        if (!fieldClocks[k]) fieldClocks[k] = ZERO_CLOCK;
      }
      if (info.parentId && info.container !== 'root') {
        moves.push({
          opId: `init:${sheet.id}:${topicId}`,
          clock: ZERO_CLOCK,
          topicId,
          parentId: info.parentId,
          container: info.container,
          orderIndex: info.orderIndex
        });
      }
    }
    topicsBySheet[sheet.id] = topicTable;
    moveLogsBySheet[sheet.id] = moves;

    const relTable: Record<string, CrdtRelationshipRecord> = {};
    for (const rel of sheet.relationships || []) {
      const rk = relFieldKey(sheet.id, rel.id);
      const rClk = fieldClocks[rk] || ZERO_CLOCK;
      if (!fieldClocks[rk]) fieldClocks[rk] = ZERO_CLOCK;
      relTable[rel.id] = {
        id: rel.id,
        createClock: ZERO_CLOCK,
        clock: rClk,
        data: cloneValue(rel)
      };
    }
    relationshipsBySheet[sheet.id] = relTable;
  });

  const state: CollabDocState = {
    workbook: clonedWb,
    fieldClocks,
    tombstones,
    seenOpIds,
    lamport,
    topicsBySheet,
    sheetsById,
    relationshipsBySheet,
    moveLogsBySheet
  };
  return state;
}

function isTopicAlive(
  state: CollabDocState,
  sheetId: string,
  topicId: string,
  rootTopicId: string
): boolean {
  if (topicId === rootTopicId) return true;
  const rec = state.topicsBySheet[sheetId]?.[topicId];
  if (!rec) return false;
  const tomb = state.tombstones[topicTombstoneKey(sheetId, topicId)];
  if (!tomb) return true;
  // Alive only if creation clock is strictly newer than tombstone clock
  return compareClocks(rec.createClock, tomb) > 0;
}

function isSheetAlive(state: CollabDocState, sheetId: string): boolean {
  const rec = state.sheetsById[sheetId];
  if (!rec) return false;
  const tomb = state.tombstones[sheetTombstoneKey(sheetId)];
  if (!tomb) return true;
  return compareClocks(rec.createClock, tomb) > 0;
}

function isRelAlive(state: CollabDocState, sheetId: string, relId: string): boolean {
  const rec = state.relationshipsBySheet[sheetId]?.[relId];
  if (!rec) return false;
  const tomb = state.tombstones[relTombstoneKey(sheetId, relId)];
  if (!tomb) return true;
  return compareClocks(rec.createClock, tomb) > 0;
}

/**
 * Checks whether `ancestorId` is an ancestor of `nodeId` (or equal) in `parentMap`.
 */
function isAncestorInParentMap(
  parentMap: Map<string, { parentId: string; container: TopicContainerKind; orderIndex: number; clock: CollabClock }>,
  ancestorId: string,
  nodeId: string
): boolean {
  let cur: string | undefined = nodeId;
  const visited = new Set<string>();
  while (cur) {
    if (cur === ancestorId) return true;
    if (visited.has(cur)) return true; // defensive cycle guard
    visited.add(cur);
    cur = parentMap.get(cur)?.parentId;
  }
  return false;
}

function buildTopicObject(rec: CrdtTopicRecord): Topic {
  const topic: Topic = {
    id: rec.id,
    title: typeof rec.fields.title === 'string' ? rec.fields.title : '',
    children: { attached: [] }
  };
  for (const f of TOPIC_LWW_FIELDS) {
    if (f === 'title') continue;
    const val = rec.fields[f];
    if (val !== undefined && val !== null) {
      (topic as unknown as Record<string, unknown>)[f] = cloneValue(val);
    }
  }
  return topic;
}

/**
 * Deterministically materializes a cycle-free Workbook from the CRDT state.
 * Because moveLog entries are replayed in strict total clock order (`compareClocks`),
 * concurrent conflicting moves ALWAYS resolve identically on all replicas with zero cycles.
 */
function materializeWorkbook(state: CollabDocState): Workbook {
  const aliveSheets = Object.values(state.sheetsById)
    .filter((s) => isSheetAlive(state, s.id))
    .sort(
      (a, b) =>
        a.orderIndex - b.orderIndex ||
        compareClocks(a.orderClock, b.orderClock) ||
        a.id.localeCompare(b.id)
    );

  // Never produce an empty sheets array
  const sheetRecords =
    aliveSheets.length > 0
      ? aliveSheets
      : Object.values(state.sheetsById)
          .sort((a, b) => a.id.localeCompare(b.id))
          .slice(0, 1);

  const materializedSheets: Sheet[] = [];

  for (const sRec of sheetRecords) {
    const topicTable = state.topicsBySheet[sRec.id] || {};
    const moves = state.moveLogsBySheet[sRec.id] || [];

    // Ensure root exists
    if (!topicTable[sRec.rootTopicId]) {
      topicTable[sRec.rootTopicId] = {
        id: sRec.rootTopicId,
        createClock: ZERO_CLOCK,
        fields: { title: '' }
      };
    }

    // Kleppmann-style canonical replay of all placement & move ops in ascending total clock order
    const sortedMoves = [...moves].sort(
      (a, b) => compareClocks(a.clock, b.clock) || a.opId.localeCompare(b.opId)
    );

    const parentMap = new Map<
      string,
      { parentId: string; container: TopicContainerKind; orderIndex: number; clock: CollabClock }
    >();

    for (const m of sortedMoves) {
      if (m.topicId === sRec.rootTopicId) continue;
      if (m.topicId === m.parentId) continue;
      // Cycle prevention: skip if moving topicId under itself or one of its current descendants
      if (isAncestorInParentMap(parentMap, m.topicId, m.parentId)) {
        continue;
      }
      parentMap.set(m.topicId, {
        parentId: m.parentId,
        container: m.container,
        orderIndex: m.orderIndex,
        clock: m.clock
      });
    }

    // Build Topic nodes for all alive topics
    const aliveNodeMap = new Map<string, Topic>();
    for (const tRec of Object.values(topicTable)) {
      if (!isTopicAlive(state, sRec.id, tRec.id, sRec.rootTopicId)) continue;
      aliveNodeMap.set(tRec.id, buildTopicObject(tRec));
    }

    // Group alive children by parentId & container
    const childBuckets = new Map<
      string,
      Array<{ topicId: string; container: TopicContainerKind; orderIndex: number; clock: CollabClock }>
    >();

    for (const [topicId, placement] of parentMap.entries()) {
      if (!aliveNodeMap.has(topicId)) continue;
      if (!aliveNodeMap.has(placement.parentId)) continue;
      let list = childBuckets.get(placement.parentId);
      if (!list) {
        list = [];
        childBuckets.set(placement.parentId, list);
      }
      list.push({
        topicId,
        container: placement.container,
        orderIndex: placement.orderIndex,
        clock: placement.clock
      });
    }

    // Attach children in deterministic order
    for (const [parentId, items] of childBuckets.entries()) {
      const parentNode = aliveNodeMap.get(parentId);
      if (!parentNode) continue;

      items.sort(
        (a, b) =>
          a.orderIndex - b.orderIndex ||
          compareClocks(a.clock, b.clock) ||
          a.topicId.localeCompare(b.topicId)
      );

      const attached: Topic[] = [];
      const detached: Topic[] = [];
      const summary: Topic[] = [];

      for (const item of items) {
        const childNode = aliveNodeMap.get(item.topicId);
        if (!childNode) continue;
        if (item.container === 'detached') {
          detached.push(childNode);
        } else if (item.container === 'summary') {
          summary.push(childNode);
        } else {
          attached.push(childNode);
        }
      }

      parentNode.children = {
        attached,
        ...(detached.length > 0 ? { detached } : {}),
        ...(summary.length > 0 ? { summary } : {})
      };
    }

    const rootTopic = aliveNodeMap.get(sRec.rootTopicId) || {
      id: sRec.rootTopicId,
      title: '',
      children: { attached: [] }
    };

    // Collect reachable topic IDs so relationships referencing deleted topics are pruned deterministically
    const reachableIds = new Set<string>();
    const collectReachable = (t: Topic) => {
      reachableIds.add(t.id);
      for (const c of t.children.attached) collectReachable(c);
      for (const d of t.children.detached || []) collectReachable(d);
      for (const sm of t.children.summary || []) collectReachable(sm);
    };
    collectReachable(rootTopic);

    const relTable = state.relationshipsBySheet[sRec.id] || {};
    const relationships: Relationship[] = Object.values(relTable)
      .filter(
        (r) =>
          isRelAlive(state, sRec.id, r.id) &&
          reachableIds.has(r.data.end1Id) &&
          reachableIds.has(r.data.end2Id)
      )
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((r) => cloneValue(r.data));

    const sheet: Sheet = {
      id: sRec.id,
      title: typeof sRec.config.title === 'string' ? sRec.config.title : 'Sheet',
      rootTopic,
      relationships,
      themeId: typeof sRec.config.themeId === 'string' ? sRec.config.themeId : 'sky-minimal'
    };

    for (const f of SHEET_CONFIG_FIELDS) {
      if (f === 'title' || f === 'themeId') continue;
      const val = sRec.config[f];
      if (val !== undefined && val !== null) {
        (sheet as unknown as Record<string, unknown>)[f] = cloneValue(val);
      }
    }

    materializedSheets.push(sheet);
  }

  if (materializedSheets.length === 0) {
    return createEmptyWorkbook();
  }

  const prevActiveId = state.workbook.activeSheetId;
  const activeSheetId = materializedSheets.some((s) => s.id === prevActiveId)
    ? prevActiveId
    : materializedSheets[0].id;

  return {
    ...state.workbook,
    activeSheetId,
    sheets: materializedSheets
  };
}

// ---------------------------------------------------------------------------
// Diffing Workbook Snapshots -> Minimal CRDT Ops
// ---------------------------------------------------------------------------

/**
 * Computes minimal fine-grained CRDT operations between two Workbook snapshots.
 * Advances `state.lamport` for each generated op so every local op receives a
 * strictly increasing logical clock.
 */
export function diffWorkbookToCollabOps(
  prevWorkbook: Workbook,
  nextWorkbook: Workbook,
  clientId: string,
  state: CollabDocState
): CollabOp[] {
  const ops: CollabOp[] = [];
  let seq = 0;

  const mintClock = (): CollabClock => {
    const clk = nextClock(state.lamport, clientId);
    state.lamport = clk.ts;
    return clk;
  };

  const prevSheetsMap = new Map<string, Sheet>(prevWorkbook.sheets.map((s) => [s.id, s]));
  const nextSheetsMap = new Map<string, Sheet>(nextWorkbook.sheets.map((s) => [s.id, s]));

  // 1. Deleted sheets
  for (const prevSheet of prevWorkbook.sheets) {
    if (!nextSheetsMap.has(prevSheet.id)) {
      const clock = mintClock();
      ops.push({
        opId: makeOpId(clock, `sd_${++seq}`),
        clock,
        kind: 'sheet.delete',
        sheetId: prevSheet.id
      });
    }
  }

  // 2. Added & modified sheets
  nextWorkbook.sheets.forEach((nextSheet, sheetIdx) => {
    const prevSheet = prevSheetsMap.get(nextSheet.id);

    if (!prevSheet) {
      // Brand new sheet
      const clock = mintClock();
      const cfg = extractSheetConfig(nextSheet);
      ops.push({
        opId: makeOpId(clock, `su_${++seq}`),
        clock,
        kind: 'sheet.upsert',
        sheetId: nextSheet.id,
        title: nextSheet.title,
        rootTopicId: nextSheet.rootTopic.id,
        rootTopicTitle: nextSheet.rootTopic.title,
        themeId: nextSheet.themeId,
        orderIndex: sheetIdx,
        config: cfg as SheetConfigFields
      });

      // Emit topic.upsert for root and all topics in BFS/DFS order
      const flatNext = flattenSheetTopics(nextSheet.rootTopic);
      for (const [topicId, info] of flatNext.entries()) {
        const tClock = mintClock();
        const fields = extractTopicFields(info.topic) as TopicPatchFields;
        ops.push({
          opId: makeOpId(tClock, `tu_${++seq}`),
          clock: tClock,
          kind: 'topic.upsert',
          sheetId: nextSheet.id,
          topicId,
          ...(info.parentId && info.container !== 'root'
            ? {
                parentId: info.parentId,
                container: info.container,
                orderIndex: info.orderIndex
              }
            : { parentId: null }),
          fields
        });
      }

      // Emit relationships
      for (const rel of nextSheet.relationships || []) {
        const rClock = mintClock();
        ops.push({
          opId: makeOpId(rClock, `ru_${++seq}`),
          clock: rClock,
          kind: 'relationship.upsert',
          sheetId: nextSheet.id,
          relationship: cloneValue(rel)
        });
      }
      return;
    }

    // Existing sheet: diff config
    const changedSheetFields: SheetConfigFields = {};
    let hasSheetCfgChange = false;
    for (const f of SHEET_CONFIG_FIELDS) {
      const prevVal = prevSheet[f];
      const nextVal = nextSheet[f];
      if (!deepEqual(prevVal, nextVal)) {
        (changedSheetFields as Record<string, unknown>)[f] =
          nextVal === undefined ? null : cloneValue(nextVal);
        hasSheetCfgChange = true;
      }
    }
    if (hasSheetCfgChange) {
      const clock = mintClock();
      ops.push({
        opId: makeOpId(clock, `sc_${++seq}`),
        clock,
        kind: 'sheet.config',
        sheetId: nextSheet.id,
        fields: changedSheetFields
      });
    }

    // Diff topics
    const prevFlat = flattenSheetTopics(prevSheet.rootTopic);
    const nextFlat = flattenSheetTopics(nextSheet.rootTopic);

    // 2a. Created topics (in nextFlat order, which is parent-before-child)
    for (const [topicId, nextInfo] of nextFlat.entries()) {
      if (!prevFlat.has(topicId)) {
        const clock = mintClock();
        const fields = extractTopicFields(nextInfo.topic) as TopicPatchFields;
        ops.push({
          opId: makeOpId(clock, `tu_${++seq}`),
          clock,
          kind: 'topic.upsert',
          sheetId: nextSheet.id,
          topicId,
          ...(nextInfo.parentId && nextInfo.container !== 'root'
            ? {
                parentId: nextInfo.parentId,
                container: nextInfo.container,
                orderIndex: nextInfo.orderIndex
              }
            : { parentId: null }),
          fields
        });
      }
    }

    // 2b. Modified topic fields
    for (const [topicId, nextInfo] of nextFlat.entries()) {
      const prevInfo = prevFlat.get(topicId);
      if (!prevInfo) continue;

      const patch: TopicPatchFields = {};
      let hasFieldChange = false;
      for (const f of TOPIC_LWW_FIELDS) {
        const prevVal = prevInfo.topic[f];
        const nextVal = nextInfo.topic[f];
        if (!deepEqual(prevVal, nextVal)) {
          (patch as Record<string, unknown>)[f] =
            nextVal === undefined ? null : cloneValue(nextVal);
          hasFieldChange = true;
        }
      }
      if (hasFieldChange) {
        const clock = mintClock();
        ops.push({
          opId: makeOpId(clock, `tu_${++seq}`),
          clock,
          kind: 'topic.upsert',
          sheetId: nextSheet.id,
          topicId,
          fields: patch
        });
      }
    }

    // 2c. Moved or reordered topics
    // Group existing siblings by (parentId, container) to detect true reorders or insertions before an existing sibling
    const nextContainerGroups = new Map<string, string[]>();
    for (const [topicId, nextInfo] of nextFlat.entries()) {
      if (!nextInfo.parentId || nextInfo.container === 'root') continue;
      const gk = `${nextInfo.parentId}::${nextInfo.container}`;
      let arr = nextContainerGroups.get(gk);
      if (!arr) {
        arr = [];
        nextContainerGroups.set(gk, arr);
      }
      arr.push(topicId);
    }

    const topicsNeedingOrderUpdate = new Set<string>();
    for (const [gk, nextSiblingIds] of nextContainerGroups.entries()) {
      const [parentId, container] = gk.split('::');
      const survivingInNextOrder: string[] = [];
      let sawInsertedBefore = false;

      for (const tid of nextSiblingIds) {
        const prevInfo = prevFlat.get(tid);
        const sameParentAndContainer =
          prevInfo && prevInfo.parentId === parentId && prevInfo.container === container;
        if (!sameParentAndContainer) {
          sawInsertedBefore = true;
        } else {
          survivingInNextOrder.push(tid);
          if (sawInsertedBefore) {
            topicsNeedingOrderUpdate.add(tid);
          }
        }
      }

      // Check if surviving siblings changed relative order
      const survivingInPrevOrder = [...survivingInNextOrder].sort(
        (a, b) => (prevFlat.get(a)?.orderIndex ?? 0) - (prevFlat.get(b)?.orderIndex ?? 0)
      );
      for (let i = 0; i < survivingInNextOrder.length; i++) {
        if (survivingInNextOrder[i] !== survivingInPrevOrder[i]) {
          for (const tid of survivingInNextOrder) {
            topicsNeedingOrderUpdate.add(tid);
          }
          break;
        }
      }
    }

    for (const [topicId, nextInfo] of nextFlat.entries()) {
      const prevInfo = prevFlat.get(topicId);
      if (!prevInfo) continue;
      if (!nextInfo.parentId || nextInfo.container === 'root') continue;

      const parentOrContainerChanged =
        prevInfo.parentId !== nextInfo.parentId || prevInfo.container !== nextInfo.container;

      if (parentOrContainerChanged || topicsNeedingOrderUpdate.has(topicId)) {
        const clock = mintClock();
        ops.push({
          opId: makeOpId(clock, `tm_${++seq}`),
          clock,
          kind: 'topic.move',
          sheetId: nextSheet.id,
          topicId,
          parentId: nextInfo.parentId,
          container: nextInfo.container,
          orderIndex: nextInfo.orderIndex,
          ...(nextInfo.topic.side !== prevInfo.topic.side
            ? { side: nextInfo.topic.side ?? null }
            : {})
        });
      }
    }

    // 2d. Deleted topics
    for (const [topicId] of prevFlat.entries()) {
      if (!nextFlat.has(topicId)) {
        const clock = mintClock();
        ops.push({
          opId: makeOpId(clock, `td_${++seq}`),
          clock,
          kind: 'topic.delete',
          sheetId: nextSheet.id,
          topicId
        });
      }
    }

    // 3. Diff relationships
    const prevRels = new Map<string, Relationship>(
      (prevSheet.relationships || []).map((r) => [r.id, r])
    );
    const nextRels = new Map<string, Relationship>(
      (nextSheet.relationships || []).map((r) => [r.id, r])
    );

    for (const [relId, nextRel] of nextRels.entries()) {
      const prevRel = prevRels.get(relId);
      if (!prevRel || !deepEqual(prevRel, nextRel)) {
        const clock = mintClock();
        ops.push({
          opId: makeOpId(clock, `ru_${++seq}`),
          clock,
          kind: 'relationship.upsert',
          sheetId: nextSheet.id,
          relationship: cloneValue(nextRel)
        });
      }
    }

    for (const [relId] of prevRels.entries()) {
      if (!nextRels.has(relId)) {
        const clock = mintClock();
        ops.push({
          opId: makeOpId(clock, `rd_${++seq}`),
          clock,
          kind: 'relationship.delete',
          sheetId: nextSheet.id,
          relationshipId: relId
        });
      }
    }
  });

  return ops;
}

// ---------------------------------------------------------------------------
// Idempotent, Commutative, Associative Op Application
// ---------------------------------------------------------------------------

function ensureSheetBucket(state: CollabDocState, sheetId: string): void {
  if (!state.topicsBySheet[sheetId]) state.topicsBySheet[sheetId] = {};
  if (!state.relationshipsBySheet[sheetId]) state.relationshipsBySheet[sheetId] = {};
  if (!state.moveLogsBySheet[sheetId]) state.moveLogsBySheet[sheetId] = [];
}

function applyFieldLww(
  fieldClocks: Record<string, CollabClock>,
  key: string,
  targetObj: Record<string, unknown>,
  fieldName: string,
  value: unknown,
  clock: CollabClock
): void {
  const curClock = fieldClocks[key];
  if (!curClock || compareClocks(clock, curClock) > 0) {
    fieldClocks[key] = clock;
    if (value === null || value === undefined) {
      delete targetObj[fieldName];
    } else {
      targetObj[fieldName] = cloneValue(value);
    }
  }
}

/**
 * Applies a batch of CRDT operations to `state` in an idempotent, commutative,
 * and associative manner, re-materializing the cycle-free Workbook snapshot.
 */
export function applyCollabOps(
  state: CollabDocState,
  ops: readonly CollabOp[]
): { workbook: Workbook; appliedCount: number } {
  let appliedCount = 0;

  for (const op of ops) {
    if (!op || !op.opId || state.seenOpIds.has(op.opId)) {
      continue;
    }
    state.seenOpIds.add(op.opId);
    appliedCount += 1;

    if (op.clock.ts > state.lamport) {
      state.lamport = op.clock.ts;
    }

    switch (op.kind) {
      case 'topic.upsert': {
        ensureSheetBucket(state, op.sheetId);
        const table = state.topicsBySheet[op.sheetId];
        let rec = table[op.topicId];
        if (!rec) {
          rec = {
            id: op.topicId,
            createClock: op.parentId !== undefined ? op.clock : ZERO_CLOCK,
            fields: { title: '' }
          };
          table[op.topicId] = rec;
        } else if (op.parentId !== undefined) {
          rec.createClock = maxClock(rec.createClock, op.clock);
        }

        // Apply per-field LWW registers
        for (const [f, val] of Object.entries(op.fields || {})) {
          applyFieldLww(
            state.fieldClocks,
            topicFieldKey(op.sheetId, op.topicId, f),
            rec.fields,
            f,
            val,
            op.clock
          );
        }

        // Record initial placement in moveLog when parentId is specified
        if (op.parentId) {
          state.moveLogsBySheet[op.sheetId].push({
            opId: op.opId,
            clock: op.clock,
            topicId: op.topicId,
            parentId: op.parentId,
            container: op.container || 'attached',
            orderIndex: op.orderIndex ?? 0
          });
        }
        break;
      }

      case 'topic.move': {
        ensureSheetBucket(state, op.sheetId);
        const table = state.topicsBySheet[op.sheetId];
        if (!table[op.topicId]) {
          table[op.topicId] = {
            id: op.topicId,
            createClock: ZERO_CLOCK,
            fields: { title: '' }
          };
        }

        state.moveLogsBySheet[op.sheetId].push({
          opId: op.opId,
          clock: op.clock,
          topicId: op.topicId,
          parentId: op.parentId,
          container: op.container || 'attached',
          orderIndex: op.orderIndex
        });

        if (op.side !== undefined) {
          applyFieldLww(
            state.fieldClocks,
            topicFieldKey(op.sheetId, op.topicId, 'side'),
            table[op.topicId].fields,
            'side',
            op.side,
            op.clock
          );
        }
        break;
      }

      case 'topic.delete': {
        const key = topicTombstoneKey(op.sheetId, op.topicId);
        state.tombstones[key] = maxClock(state.tombstones[key], op.clock);
        break;
      }

      case 'sheet.upsert': {
        ensureSheetBucket(state, op.sheetId);
        let sRec = state.sheetsById[op.sheetId];
        if (!sRec) {
          sRec = {
            id: op.sheetId,
            rootTopicId: op.rootTopicId,
            createClock: op.clock,
            orderIndex: op.orderIndex,
            orderClock: op.clock,
            config: {
              title: op.title,
              themeId: op.themeId
            }
          };
          state.sheetsById[op.sheetId] = sRec;
        } else {
          sRec.createClock = maxClock(sRec.createClock, op.clock);
          if (compareClocks(op.clock, sRec.orderClock) > 0) {
            sRec.orderIndex = op.orderIndex;
            sRec.orderClock = op.clock;
          }
        }

        applyFieldLww(
          state.fieldClocks,
          sheetConfigKey(op.sheetId, 'title'),
          sRec.config,
          'title',
          op.title,
          op.clock
        );
        applyFieldLww(
          state.fieldClocks,
          sheetConfigKey(op.sheetId, 'themeId'),
          sRec.config,
          'themeId',
          op.themeId,
          op.clock
        );

        if (op.config) {
          for (const [f, val] of Object.entries(op.config)) {
            applyFieldLww(
              state.fieldClocks,
              sheetConfigKey(op.sheetId, f),
              sRec.config,
              f,
              val,
              op.clock
            );
          }
        }

        const topicTable = state.topicsBySheet[op.sheetId];
        if (!topicTable[op.rootTopicId]) {
          topicTable[op.rootTopicId] = {
            id: op.rootTopicId,
            createClock: op.clock,
            fields: { title: op.rootTopicTitle }
          };
        }
        applyFieldLww(
          state.fieldClocks,
          topicFieldKey(op.sheetId, op.rootTopicId, 'title'),
          topicTable[op.rootTopicId].fields,
          'title',
          op.rootTopicTitle,
          op.clock
        );
        break;
      }

      case 'sheet.delete': {
        const key = sheetTombstoneKey(op.sheetId);
        state.tombstones[key] = maxClock(state.tombstones[key], op.clock);
        break;
      }

      case 'sheet.config': {
        ensureSheetBucket(state, op.sheetId);
        const sRec = state.sheetsById[op.sheetId];
        if (sRec) {
          for (const [f, val] of Object.entries(op.fields || {})) {
            applyFieldLww(
              state.fieldClocks,
              sheetConfigKey(op.sheetId, f),
              sRec.config,
              f,
              val,
              op.clock
            );
          }
        }
        break;
      }

      case 'relationship.upsert': {
        ensureSheetBucket(state, op.sheetId);
        const relTable = state.relationshipsBySheet[op.sheetId];
        const relId = op.relationship.id;
        const rk = relFieldKey(op.sheetId, relId);
        const curClock = state.fieldClocks[rk];
        const existing = relTable[relId];
        if (!existing) {
          relTable[relId] = {
            id: relId,
            createClock: op.clock,
            clock: op.clock,
            data: cloneValue(op.relationship)
          };
          state.fieldClocks[rk] = op.clock;
        } else {
          existing.createClock = maxClock(existing.createClock, op.clock);
          if (!curClock || compareClocks(op.clock, curClock) > 0) {
            state.fieldClocks[rk] = op.clock;
            existing.clock = op.clock;
            existing.data = cloneValue(op.relationship);
          }
        }
        break;
      }

      case 'relationship.delete': {
        const key = relTombstoneKey(op.sheetId, op.relationshipId);
        state.tombstones[key] = maxClock(state.tombstones[key], op.clock);
        break;
      }
    }
  }

  if (appliedCount > 0) {
    state.workbook = materializeWorkbook(state);
  }

  return { workbook: state.workbook, appliedCount };
}
