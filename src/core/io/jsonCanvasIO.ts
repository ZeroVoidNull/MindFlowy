import { computeSheetLayout } from '../layout/engine';
import { makeId } from '../model/factory';
import type {
  Boundary,
  CustomMarkerDef,
  LayoutNode,
  Relationship,
  Sheet,
  Topic,
  Workbook
} from '../model/types';
import { isColorDark } from '../themes/styleResolver';

export type JsonCanvasSide = 'top' | 'right' | 'bottom' | 'left';
export type JsonCanvasEnd = 'none' | 'arrow';

export interface JsonCanvasNodeBase {
  id: string;
  type: 'text' | 'file' | 'link' | 'group';
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
}

export interface JsonCanvasTextNode extends JsonCanvasNodeBase {
  type: 'text';
  text: string;
}

export interface JsonCanvasLinkNode extends JsonCanvasNodeBase {
  type: 'link';
  url: string;
}

export interface JsonCanvasFileNode extends JsonCanvasNodeBase {
  type: 'file';
  file: string;
  subpath?: string;
}

export interface JsonCanvasGroupNode extends JsonCanvasNodeBase {
  type: 'group';
  label?: string;
  background?: string;
  backgroundStyle?: 'cover' | 'ratio' | 'repeat';
}

export type JsonCanvasNode =
  | JsonCanvasTextNode
  | JsonCanvasLinkNode
  | JsonCanvasFileNode
  | JsonCanvasGroupNode;

export interface JsonCanvasEdge {
  id: string;
  fromNode: string;
  fromSide?: JsonCanvasSide;
  fromEnd?: JsonCanvasEnd;
  toNode: string;
  toSide?: JsonCanvasSide;
  toEnd?: JsonCanvasEnd;
  color?: string;
  label?: string;
}

export interface JsonCanvasDocument {
  nodes: JsonCanvasNode[];
  edges: JsonCanvasEdge[];
}

export interface JsonCanvasExportOptions {
  customMarkers?: CustomMarkerDef[];
  adaptDarkCanvas?: boolean;
  pretty?: boolean;
}

/**
 * JSON Canvas 1.0 preset colors ("1"-"6") mapped to MindFlowy hex values.
 */
const CANVAS_PRESET_COLORS: Record<string, string> = {
  '1': '#ef4444', // red
  '2': '#f97316', // orange
  '3': '#eab308', // yellow
  '4': '#22c55e', // green
  '5': '#06b6d4', // cyan
  '6': '#a855f7' // purple
};

const PURE_URL_RE = /^https?:\/\/[^\s]+$/i;
const HEX6_RE = /^#[0-9a-fA-F]{6}$/;
const HEX3_RE = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/;

function normalizeHexColor(color: string | undefined): string | undefined {
  if (!color || typeof color !== 'string') return undefined;
  const trimmed = color.trim();
  if (HEX6_RE.test(trimmed)) return trimmed.toLowerCase();
  const short = trimmed.match(HEX3_RE);
  if (short) {
    return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toLowerCase();
  }
  return undefined;
}

function resolveCanvasColorToHex(color: unknown): string | undefined {
  if (typeof color !== 'string') return undefined;
  const trimmed = color.trim();
  if (trimmed in CANVAS_PRESET_COLORS) {
    return CANVAS_PRESET_COLORS[trimmed];
  }
  return normalizeHexColor(trimmed);
}

function isPureUrlTopic(topic: Topic): string | null {
  const hasNotes = Boolean(topic.notes?.plain?.trim());
  const hasLabels = Boolean(topic.labels && topic.labels.length > 0);
  if (hasNotes || hasLabels) return null;

  const trimmedTitle = (topic.title || '').trim();
  const trimmedHref = (topic.href || '').trim();

  if (trimmedHref && PURE_URL_RE.test(trimmedHref)) {
    if (!trimmedTitle || trimmedTitle === trimmedHref) {
      return trimmedHref;
    }
  }
  if (!trimmedHref && PURE_URL_RE.test(trimmedTitle)) {
    return trimmedTitle;
  }
  return null;
}

function formatTopicTextForCanvas(topic: Topic): string {
  const parts: string[] = [];
  const title = (topic.title || '').trim();
  const href = (topic.href || '').trim();

  if (title && href) {
    parts.push(`[${title}](${href})`);
  } else if (title) {
    parts.push(title);
  } else if (href) {
    parts.push(href);
  }

  const note = topic.notes?.plain?.trim();
  if (note) {
    parts.push(note);
  }

  if (topic.labels && topic.labels.length > 0) {
    const cleanLabels = topic.labels.map((l) => l.trim()).filter(Boolean);
    if (cleanLabels.length > 0) {
      parts.push(cleanLabels.map((l) => `#${l.replace(/\s+/g, '-')}`).join(' '));
    }
  }

  return parts.join('\n\n');
}

function computeEdgeSides(
  from: { x: number; y: number },
  to: { x: number; y: number }
): { fromSide: JsonCanvasSide; toSide: JsonCanvasSide } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { fromSide: 'right', toSide: 'left' }
      : { fromSide: 'left', toSide: 'right' };
  }
  return dy >= 0
    ? { fromSide: 'bottom', toSide: 'top' }
    : { fromSide: 'top', toSide: 'bottom' };
}

function resolveNodeExportColor(node: LayoutNode): string | undefined {
  return (
    normalizeHexColor(node.topic.style?.fill) ||
    normalizeHexColor(node.topic.style?.stroke) ||
    normalizeHexColor(node.style.branchColor) ||
    normalizeHexColor(node.style.fill)
  );
}

/**
 * Exports a MindFlowy Sheet to an Obsidian JSON Canvas Spec 1.0 (`.canvas`) JSON string.
 */
export function exportToJsonCanvas(
  workbook: Workbook,
  sheet?: Sheet,
  options: JsonCanvasExportOptions = {}
): string {
  const targetSheet =
    sheet || workbook.sheets.find((s) => s.id === workbook.activeSheetId) || workbook.sheets[0];
  const layout = computeSheetLayout(targetSheet, {
    customMarkers: options.customMarkers,
    adaptDarkCanvas: options.adaptDarkCanvas
  });

  const nodes: JsonCanvasNode[] = [];
  const edges: JsonCanvasEdge[] = [];
  const exportedNodeIds = new Set<string>(layout.nodes.map((n) => n.id));
  const usedEdgeIds = new Set<string>();

  // 1. Export Boundaries first as `group` nodes (Spec 1.0 z-order: groups sit behind cards)
  for (const b of layout.boundaries) {
    let groupId = b.id || makeId('grp');
    while (exportedNodeIds.has(groupId)) {
      groupId = `${groupId}-g`;
    }
    exportedNodeIds.add(groupId);
    const groupNode: JsonCanvasGroupNode = {
      id: groupId,
      type: 'group',
      x: Math.round(b.x),
      y: Math.round(b.y),
      width: Math.max(1, Math.round(b.width)),
      height: Math.max(1, Math.round(b.height))
    };
    if (b.title && b.title.trim()) {
      groupNode.label = b.title.trim();
    }
    const color = normalizeHexColor(b.stroke) || normalizeHexColor(b.fill);
    if (color) {
      groupNode.color = color;
    }
    nodes.push(groupNode);
  }

  // 2. Export Topics as `text` or `link` nodes
  for (const node of layout.nodes) {
    const x = Math.round(node.x - node.width / 2);
    const y = Math.round(node.y - node.height / 2);
    const width = Math.max(1, Math.round(node.width));
    const height = Math.max(1, Math.round(node.height));
    const color = resolveNodeExportColor(node);
    const pureUrl = isPureUrlTopic(node.topic);

    exportedNodeIds.add(node.id);

    if (pureUrl) {
      const linkNode: JsonCanvasLinkNode = {
        id: node.id,
        type: 'link',
        x,
        y,
        width,
        height,
        url: pureUrl
      };
      if (color) linkNode.color = color;
      nodes.push(linkNode);
    } else {
      const textNode: JsonCanvasTextNode = {
        id: node.id,
        type: 'text',
        x,
        y,
        width,
        height,
        text: formatTopicTextForCanvas(node.topic)
      };
      if (color) textNode.color = color;
      nodes.push(textNode);
    }
  }

  const reserveEdgeId = (preferred: string): string => {
    let id = preferred || makeId('edge');
    let suffix = 2;
    while (usedEdgeIds.has(id)) {
      id = `${preferred || 'edge'}-${suffix++}`;
    }
    usedEdgeIds.add(id);
    return id;
  };

  // 3. Export parent-child edges
  for (const e of layout.edges) {
    const fromNode = layout.nodeMap[e.fromId];
    const toNode = layout.nodeMap[e.toId];
    if (!fromNode || !toNode || !exportedNodeIds.has(e.fromId) || !exportedNodeIds.has(e.toId)) {
      continue;
    }
    const { fromSide, toSide } = computeEdgeSides(fromNode, toNode);
    const edge: JsonCanvasEdge = {
      id: reserveEdgeId(e.id || `edge-${e.fromId}-${e.toId}`),
      fromNode: e.fromId,
      fromSide,
      fromEnd: 'none',
      toNode: e.toId,
      toSide,
      toEnd: 'arrow'
    };
    const color = normalizeHexColor(e.color);
    if (color) edge.color = color;
    edges.push(edge);
  }

  // 4. Export freeform Relationships
  for (const rel of targetSheet.relationships || []) {
    const fromNode = layout.nodeMap[rel.end1Id];
    const toNode = layout.nodeMap[rel.end2Id];
    if (
      !fromNode ||
      !toNode ||
      !exportedNodeIds.has(rel.end1Id) ||
      !exportedNodeIds.has(rel.end2Id)
    ) {
      continue;
    }
    const { fromSide, toSide } = computeEdgeSides(fromNode, toNode);
    const edge: JsonCanvasEdge = {
      id: reserveEdgeId(rel.id || makeId('rel')),
      fromNode: rel.end1Id,
      fromSide,
      fromEnd: rel.end1Arrow && rel.end1Arrow !== 'none' ? 'arrow' : 'none',
      toNode: rel.end2Id,
      toSide,
      toEnd: rel.end2Arrow === 'none' ? 'none' : 'arrow'
    };
    if (rel.title && rel.title.trim()) {
      edge.label = rel.title.trim();
    }
    const color = normalizeHexColor(rel.stroke);
    if (color) edge.color = color;
    edges.push(edge);
  }

  const doc: JsonCanvasDocument = { nodes, edges };
  return options.pretty === false ? JSON.stringify(doc) : JSON.stringify(doc, null, 2);
}

interface ParsedCanvasNode {
  id: string;
  type: 'text' | 'file' | 'link' | 'group';
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  url?: string;
  file?: string;
  subpath?: string;
  label?: string;
  colorHex?: string;
}

interface ParsedCanvasEdge {
  id: string;
  rawFromNode: string;
  rawToNode: string;
  fromNode: string;
  toNode: string;
  fromEnd: JsonCanvasEnd;
  toEnd: JsonCanvasEnd;
  label?: string;
  colorHex?: string;
}

function parseCanvasTextContent(rawText: string): {
  title: string;
  note?: string;
  href?: string;
  labels?: string[];
} {
  const normalized = String(rawText ?? '').replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return { title: 'Untitled' };
  }

  const blocks = normalized.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  let labels: string[] | undefined;

  // Check if trailing block is purely #tag tokens
  if (blocks.length > 1) {
    const lastBlock = blocks[blocks.length - 1];
    const tokens = lastBlock.split(/\s+/);
    if (tokens.length > 0 && tokens.every((tok) => /^#[^\s#]+$/.test(tok))) {
      labels = tokens.map((tok) => tok.slice(1));
      blocks.pop();
    }
  }

  const firstBlockLines = (blocks[0] || '').split('\n');
  let rawFirstLine = (firstBlockLines[0] || '').trim().replace(/^#{1,6}\s+/, '').trim();
  let href: string | undefined;

  const mdLinkMatch = rawFirstLine.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/i);
  if (mdLinkMatch) {
    rawFirstLine = mdLinkMatch[1].trim();
    href = mdLinkMatch[2].trim();
  } else if (PURE_URL_RE.test(rawFirstLine)) {
    href = rawFirstLine;
  }

  const remainingFirstBlock = firstBlockLines.slice(1).join('\n').trim();
  const restBlocks = [
    ...(remainingFirstBlock ? [remainingFirstBlock] : []),
    ...blocks.slice(1)
  ];
  const note = restBlocks.join('\n\n').trim() || undefined;

  return {
    title: rawFirstLine || 'Untitled',
    note,
    href,
    labels: labels && labels.length > 0 ? labels : undefined
  };
}

function buildTopicFromCanvasNode(node: ParsedCanvasNode): Topic {
  let title = 'Untitled';
  let note: string | undefined;
  let href: string | undefined;
  let labels: string[] | undefined;

  if (node.type === 'text') {
    const parsed = parseCanvasTextContent(node.text || '');
    title = parsed.title;
    note = parsed.note;
    href = parsed.href;
    labels = parsed.labels;
  } else if (node.type === 'link') {
    const url = (node.url || '').trim();
    title = url || 'Link';
    href = url || undefined;
  } else if (node.type === 'file') {
    const file = (node.file || '').trim();
    const subpath = (node.subpath || '').trim();
    const baseName = file.split(/[/\\]/).pop() || file || 'File';
    const cleanName = baseName.replace(/\.[^.]+$/, '') || baseName;
    title = subpath ? `${cleanName}${subpath}` : cleanName;
    if (file) {
      note = subpath ? `${file}${subpath}` : file;
    }
    labels = ['file'];
  } else {
    title = (node.label || '').trim() || 'Group';
  }

  const topic: Topic = {
    id: node.id,
    title,
    href,
    labels,
    notes: note ? { plain: note } : undefined,
    children: { attached: [] }
  };

  if (node.colorHex) {
    topic.style = {
      fill: node.colorHex,
      stroke: node.colorHex,
      textColor: isColorDark(node.colorHex) ? '#ffffff' : '#0f172a'
    };
  }

  return topic;
}

function deriveTitleFromFileName(fileName?: string): string {
  if (!fileName) return 'JSON Canvas';
  const base = fileName.split(/[/\\]/).pop() || '';
  const stripped = base.replace(/\.canvas$/i, '').trim();
  return stripped || 'JSON Canvas';
}

function isNodeCenterInsideGroup(node: ParsedCanvasNode, group: ParsedCanvasNode): boolean {
  const cx = node.x + node.width / 2;
  const cy = node.y + node.height / 2;
  return (
    cx >= group.x &&
    cx <= group.x + group.width &&
    cy >= group.y &&
    cy <= group.y + group.height
  );
}

/**
 * Lightweight sniffing check to detect JSON Canvas 1.0 text payloads.
 */
export function isJsonCanvasText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return false;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    if (parsed.nodes !== undefined && !Array.isArray(parsed.nodes)) return false;
    if (parsed.edges !== undefined && !Array.isArray(parsed.edges)) return false;

    const hasNodes = Array.isArray(parsed.nodes);
    const hasEdges = Array.isArray(parsed.edges);
    if (!hasNodes && !hasEdges) return false;

    if (hasNodes) {
      const nodes = parsed.nodes as unknown[];
      if (nodes.length > 0) {
        const first = nodes[0] as Record<string, unknown> | null;
        if (
          !first ||
          typeof first !== 'object' ||
          Array.isArray(first) ||
          typeof first.id !== 'string' ||
          !['text', 'file', 'link', 'group'].includes(String(first.type)) ||
          typeof first.x !== 'number' ||
          !Number.isFinite(first.x) ||
          typeof first.y !== 'number' ||
          !Number.isFinite(first.y) ||
          typeof first.width !== 'number' ||
          !Number.isFinite(first.width) ||
          typeof first.height !== 'number' ||
          !Number.isFinite(first.height)
        ) {
          return false;
        }
      }
    }

    if (hasEdges) {
      const edges = parsed.edges as unknown[];
      if (edges.length > 0) {
        const firstEdge = edges[0] as Record<string, unknown> | null;
        if (
          !firstEdge ||
          typeof firstEdge !== 'object' ||
          Array.isArray(firstEdge) ||
          typeof firstEdge.fromNode !== 'string' ||
          typeof firstEdge.toNode !== 'string'
        ) {
          return false;
        }
      }
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Imports an Obsidian JSON Canvas Spec 1.0 (`.canvas`) file into a MindFlowy Workbook.
 *
 * - Converts directed edges into a clean MindFlowy tree.
 * - Detects a single in-degree 0 root, or synthesizes a clean root for multi-root,
 *   empty, or disconnected canvases.
 * - Safely breaks cycles via BFS spanning traversal and preserves all non-tree edges
 *   (cycle edges, cross edges, multi-edges) as `sheet.relationships`.
 * - Maps `text`, `link`, `file`, and `group` nodes plus JSON Canvas preset/hex colors.
 * - Reconstructs edge-less `group` nodes enclosing contiguous sibling topics as MindFlowy
 *   `Boundary` elements, or retains them as topics when acting as standalone containers.
 */
export function importFromJsonCanvas(jsonText: string, fileName?: string): Workbook {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(
      `Invalid JSON Canvas file: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid JSON Canvas file: root must be a JSON object');
  }

  const doc = raw as Record<string, unknown>;
  if (doc.nodes !== undefined && !Array.isArray(doc.nodes)) {
    throw new Error('Invalid JSON Canvas file: "nodes" must be an array');
  }
  if (doc.edges !== undefined && !Array.isArray(doc.edges)) {
    throw new Error('Invalid JSON Canvas file: "edges" must be an array');
  }

  const rawNodes = (doc.nodes as unknown[]) || [];
  const rawEdges = (doc.edges as unknown[]) || [];
  const docTitle = deriveTitleFromFileName(fileName);

  const parsedNodes: ParsedCanvasNode[] = [];
  const seenNodeIds = new Set<string>();

  for (const item of rawNodes) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const rawType = String(obj.type || 'text');
    const type: ParsedCanvasNode['type'] =
      rawType === 'file' || rawType === 'link' || rawType === 'group' ? rawType : 'text';

    let id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : makeId('t');
    while (seenNodeIds.has(id)) {
      id = makeId('t');
    }
    seenNodeIds.add(id);

    parsedNodes.push({
      id,
      type,
      x: typeof obj.x === 'number' && Number.isFinite(obj.x) ? obj.x : 0,
      y: typeof obj.y === 'number' && Number.isFinite(obj.y) ? obj.y : 0,
      width: typeof obj.width === 'number' && Number.isFinite(obj.width) ? Math.max(1, obj.width) : 200,
      height: typeof obj.height === 'number' && Number.isFinite(obj.height) ? Math.max(1, obj.height) : 60,
      text: typeof obj.text === 'string' ? obj.text : undefined,
      url: typeof obj.url === 'string' ? obj.url : undefined,
      file: typeof obj.file === 'string' ? obj.file : undefined,
      subpath: typeof obj.subpath === 'string' ? obj.subpath : undefined,
      label: typeof obj.label === 'string' ? obj.label : undefined,
      colorHex: resolveCanvasColorToHex(obj.color)
    });
  }

  const allNodeMap = new Map<string, ParsedCanvasNode>();
  for (const n of parsedNodes) allNodeMap.set(n.id, n);

  // Parse valid edges (ignore dangling references or self-loops; deduplicate IDs)
  const parsedEdges: ParsedCanvasEdge[] = [];
  const incidentEdgeNodeIds = new Set<string>();
  const seenEdgeIds = new Set<string>();
  for (const item of rawEdges) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const rawFrom = typeof obj.fromNode === 'string' ? obj.fromNode.trim() : '';
    const rawTo = typeof obj.toNode === 'string' ? obj.toNode.trim() : '';
    if (!rawFrom || !rawTo || rawFrom === rawTo) continue;
    if (!allNodeMap.has(rawFrom) || !allNodeMap.has(rawTo)) continue;

    const fromEnd: JsonCanvasEnd = obj.fromEnd === 'arrow' ? 'arrow' : 'none';
    const toEnd: JsonCanvasEnd = obj.toEnd === 'none' ? 'none' : 'arrow';
    // If arrow only points to fromNode, reverse directed orientation for tree building
    const reverseForTree = fromEnd === 'arrow' && toEnd === 'none';

    incidentEdgeNodeIds.add(rawFrom);
    incidentEdgeNodeIds.add(rawTo);

    let edgeId = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : makeId('rel');
    while (seenEdgeIds.has(edgeId)) {
      edgeId = makeId('rel');
    }
    seenEdgeIds.add(edgeId);

    parsedEdges.push({
      id: edgeId,
      rawFromNode: rawFrom,
      rawToNode: rawTo,
      fromNode: reverseForTree ? rawTo : rawFrom,
      toNode: reverseForTree ? rawFrom : rawTo,
      fromEnd,
      toEnd,
      label: typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim() : undefined,
      colorHex: resolveCanvasColorToHex(obj.color)
    });
  }

  // Partition edge-less groups (potential MindFlowy Boundaries or container groups)
  const edgelessGroups: ParsedCanvasNode[] = [];
  const graphNodes: ParsedCanvasNode[] = [];
  for (const n of parsedNodes) {
    if (n.type === 'group' && !incidentEdgeNodeIds.has(n.id)) {
      edgelessGroups.push(n);
    } else {
      graphNodes.push(n);
    }
  }

  const nonGroupNodes = graphNodes.filter((n) => n.type !== 'group');

  // Empty canvas fallback
  if (graphNodes.length === 0 && edgelessGroups.length === 0) {
    const emptyRoot: Topic = {
      id: makeId('t'),
      title: docTitle,
      structure: 'mind-map',
      children: { attached: [] }
    };
    const sheet: Sheet = {
      id: makeId('sheet'),
      title: docTitle,
      rootTopic: emptyRoot,
      relationships: [],
      themeId: 'sky-minimal',
      rainbowBranches: true,
      taperedLines: true
    };
    return {
      id: makeId('wb'),
      filePath: fileName,
      sourceFormat: 'canvas',
      activeSheetId: sheet.id,
      sheets: [sheet],
      resources: {},
      embeddedCustomMarkers: []
    };
  }

  // Build adjacency and in-degree tables for graphNodes
  const graphNodeIds = new Set(graphNodes.map((n) => n.id));
  const orderIndex = new Map<string, number>();
  graphNodes.forEach((n, idx) => orderIndex.set(n.id, idx));

  const inDegree = new Map<string, number>();
  const outEdges = new Map<string, ParsedCanvasEdge[]>();
  for (const n of graphNodes) {
    inDegree.set(n.id, 0);
    outEdges.set(n.id, []);
  }

  const activeEdges: ParsedCanvasEdge[] = [];
  for (const e of parsedEdges) {
    if (!graphNodeIds.has(e.fromNode) || !graphNodeIds.has(e.toNode)) continue;
    activeEdges.push(e);
    outEdges.get(e.fromNode)!.push(e);
    inDegree.set(e.toNode, (inDegree.get(e.toNode) || 0) + 1);
  }

  const topicMap = new Map<string, Topic>();
  for (const n of graphNodes) {
    topicMap.set(n.id, buildTopicFromCanvasNode(n));
  }

  const parentOf = new Map<string, string>();
  const visited = new Set<string>();
  const usedTreeEdges = new Set<ParsedCanvasEdge>();

  const bfsFrom = (startId: string) => {
    if (visited.has(startId)) return;
    visited.add(startId);
    const queue: string[] = [startId];
    while (queue.length > 0) {
      const u = queue.shift()!;
      const uTopic = topicMap.get(u)!;
      const edgesFromU = outEdges.get(u) || [];
      for (const edge of edgesFromU) {
        const v = edge.toNode;
        if (!visited.has(v)) {
          visited.add(v);
          parentOf.set(v, u);
          usedTreeEdges.add(edge);
          uTopic.children.attached.push(topicMap.get(v)!);
          queue.push(v);
        }
      }
    }
  };

  // 1. Collect natural roots (in-degree 0), preserving document order
  const zeroInDegreeRoots = graphNodes
    .filter((n) => (inDegree.get(n.id) || 0) === 0)
    .map((n) => n.id);

  const componentRootIds: string[] = [];

  for (const rootId of zeroInDegreeRoots) {
    if (!visited.has(rootId)) {
      componentRootIds.push(rootId);
      bfsFrom(rootId);
    }
  }

  // 2. Any remaining unvisited nodes belong to pure cycles with no in-degree 0 entry point.
  //    Deterministically pick the best entry node per cycle (highest out-degree, then top-left).
  while (visited.size < graphNodes.length) {
    const remaining = graphNodes.filter((n) => !visited.has(n.id));
    remaining.sort((a, b) => {
      const outDiff = (outEdges.get(b.id)?.length || 0) - (outEdges.get(a.id)?.length || 0);
      if (outDiff !== 0) return outDiff;
      if (a.y !== b.y) return a.y - b.y;
      if (a.x !== b.x) return a.x - b.x;
      return (orderIndex.get(a.id) || 0) - (orderIndex.get(b.id) || 0);
    });
    const cycleRoot = remaining[0];
    componentRootIds.push(cycleRoot.id);
    bfsFrom(cycleRoot.id);
  }

  // 3. Reconstruct edge-less groups either as Boundaries (if enclosing contiguous siblings of one parent)
  //    or as container topics (for unlinked Obsidian group frames).
  const standaloneGroupTopics: Topic[] = [];
  const claimedComponentRoots = new Set<string>();
  const componentRootSet = new Set(componentRootIds);

  // Process smallest-area groups first so nested groups attach cleanly
  const sortedGroups = [...edgelessGroups].sort(
    (a, b) => a.width * a.height - b.width * b.height
  );

  for (const group of sortedGroups) {
    const enclosed = nonGroupNodes.filter((n) => isNodeCenterInsideGroup(n, group));
    const enclosedIdSet = new Set(enclosed.map((n) => n.id));
    // Exclude descendants whose parent is already enclosed in the same group
    const topEnclosed = enclosed.filter((n) => {
      const pid = parentOf.get(n.id);
      return !pid || !enclosedIdSet.has(pid);
    });
    const topWithParents = topEnclosed.filter((n) => parentOf.has(n.id));

    // Check if top-level enclosed nodes belong to a single parent topic in the reconstructed tree
    let matchedBoundary = false;
    if (topEnclosed.length > 0 && topWithParents.length === topEnclosed.length) {
      const parentIds = new Set(topEnclosed.map((n) => parentOf.get(n.id)!));
      if (parentIds.size === 1) {
        const onlyParentId = Array.from(parentIds)[0];
        const parentTopic = topicMap.get(onlyParentId);
        if (parentTopic) {
          const indices = topEnclosed
            .map((n) => parentTopic.children.attached.findIndex((c) => c.id === n.id))
            .filter((idx) => idx >= 0)
            .sort((a, b) => a - b);

          if (indices.length > 0) {
            const minIdx = indices[0];
            const maxIdx = indices[indices.length - 1];
            const isContiguous = maxIdx - minIdx + 1 === indices.length;
            if (isContiguous) {
              const boundary: Boundary = {
                id: group.id,
                range: [minIdx, maxIdx],
                title: group.label?.trim() || undefined,
                stroke: group.colorHex,
                fill: group.colorHex ? `${group.colorHex}1a` : undefined
              };
              parentTopic.boundaries = [...(parentTopic.boundaries || []), boundary];
              matchedBoundary = true;
            }
          }
        }
      }
    }

    if (!matchedBoundary) {
      const groupTopic = buildTopicFromCanvasNode(group);
      // Attach any enclosed component roots that haven't been claimed yet
      for (const node of enclosed) {
        if (componentRootSet.has(node.id) && !claimedComponentRoots.has(node.id)) {
          claimedComponentRoots.add(node.id);
          groupTopic.children.attached.push(topicMap.get(node.id)!);
        }
      }
      standaloneGroupTopics.push(groupTopic);
    }
  }

  const remainingComponentTopics = componentRootIds
    .filter((id) => !claimedComponentRoots.has(id))
    .map((id) => topicMap.get(id)!);
  const topLevelTopics = [...remainingComponentTopics, ...standaloneGroupTopics];

  let rootTopic: Topic;
  if (topLevelTopics.length === 1) {
    rootTopic = { ...topLevelTopics[0], structure: 'mind-map' };
  } else {
    let synthId = makeId('t');
    while (seenNodeIds.has(synthId)) {
      synthId = makeId('t');
    }
    rootTopic = {
      id: synthId,
      title: docTitle,
      structure: 'mind-map',
      children: { attached: topLevelTopics }
    };
  }

  // 4. Preserve all non-tree edges (cycles, cross-links, multi-edges) as Relationships
  const relationships: Relationship[] = [];
  const usedRelIds = new Set<string>();
  for (const edge of activeEdges) {
    if (usedTreeEdges.has(edge)) continue;
    let relId = edge.id;
    while (usedRelIds.has(relId)) {
      relId = makeId('rel');
    }
    usedRelIds.add(relId);

    relationships.push({
      id: relId,
      end1Id: edge.rawFromNode,
      end2Id: edge.rawToNode,
      title: edge.label,
      stroke: edge.colorHex,
      end1Arrow: edge.fromEnd === 'arrow' ? 'arrow' : 'none',
      end2Arrow: edge.toEnd === 'none' ? 'none' : 'arrow'
    });
  }

  const sheet: Sheet = {
    id: makeId('sheet'),
    title: docTitle,
    rootTopic,
    relationships,
    themeId: 'sky-minimal',
    rainbowBranches: true,
    taperedLines: true
  };

  return {
    id: makeId('wb'),
    filePath: fileName,
    sourceFormat: 'canvas',
    activeSheetId: sheet.id,
    sheets: [sheet],
    resources: {},
    embeddedCustomMarkers: []
  };
}
