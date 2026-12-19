import { BUILTIN_MARKER_MAP } from '../markers/builtins';
import { createTopic } from '../model/factory';
import type { StructureType, Topic } from '../model/types';
import type { AIGeneratedMapResult, AIGeneratedTopicNode } from './types';

const VALID_STRUCTURES = new Set<StructureType>([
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
]);

export function stripReasoningBlocks(raw: string): string {
  return String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .trim();
}

function extractBalancedJson(text: string, openChar: '{' | '['): string | null {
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

function extractJsonCandidates(raw: string): unknown[] {
  const cleaned = stripReasoningBlocks(raw);
  const candidates: string[] = [];

  const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRe.exec(cleaned)) !== null) {
    if (match[1]?.trim()) candidates.push(match[1].trim());
  }

  candidates.push(cleaned);

  const objSlice = extractBalancedJson(cleaned, '{');
  if (objSlice) candidates.push(objSlice);
  const arrSlice = extractBalancedJson(cleaned, '[');
  if (arrSlice) candidates.push(arrSlice);

  const parsed: unknown[] = [];
  for (const cand of candidates) {
    try {
      parsed.push(JSON.parse(cand));
    } catch {
      // try next candidate
    }
  }
  return parsed;
}

function normalizeAINode(raw: unknown): AIGeneratedTopicNode | null {
  if (typeof raw === 'string') {
    const clean = raw.trim();
    return clean ? { title: clean } : null;
  }
  if (!raw || typeof raw !== 'object') return null;

  const obj = raw as Record<string, unknown>;
  const rawTitle = obj.title ?? obj.text ?? obj.name ?? obj.label ?? obj.topic;
  if (typeof rawTitle !== 'string' || !rawTitle.trim()) return null;

  const node: AIGeneratedTopicNode = {
    title: rawTitle.trim()
  };

  const rawNote = obj.note ?? obj.notes ?? obj.description ?? obj.summary;
  if (typeof rawNote === 'string' && rawNote.trim()) {
    node.note = rawNote.trim();
  } else if (rawNote && typeof rawNote === 'object' && 'plain' in rawNote) {
    const plain = (rawNote as { plain?: unknown }).plain;
    if (typeof plain === 'string' && plain.trim()) {
      node.note = plain.trim();
    }
  }

  if (Array.isArray(obj.labels)) {
    const labels = obj.labels
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      .map((x) => x.trim())
      .slice(0, 4);
    if (labels.length > 0) node.labels = labels;
  }

  if (Array.isArray(obj.markers)) {
    const markers = obj.markers
      .filter((x): x is string => typeof x === 'string' && BUILTIN_MARKER_MAP.has(x))
      .slice(0, 3);
    if (markers.length > 0) node.markers = markers;
  }

  const rawChildren = obj.children ?? obj.subtopics ?? obj.items ?? obj.nodes ?? obj.branches;
  if (Array.isArray(rawChildren)) {
    const children = rawChildren
      .map(normalizeAINode)
      .filter((n): n is AIGeneratedTopicNode => n !== null);
    if (children.length > 0) {
      node.children = children;
    }
  }

  return node;
}

export function parseMarkdownOutlineFallback(raw: string): AIGeneratedTopicNode[] {
  const cleaned = stripReasoningBlocks(raw)
    .replace(/```[\s\S]*?```/g, (block) => {
      // Keep non-json markdown code block content if nothing else exists
      return /^\s*```json/i.test(block) ? '' : block.replace(/```/g, '');
    });

  const lines = cleaned.split(/\r?\n/);
  const roots: AIGeneratedTopicNode[] = [];
  const stack: Array<{ indent: number; node: AIGeneratedTopicNode }> = [];

  for (const line of lines) {
    if (!line.trim()) continue;
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    const listMatch = line.match(/^(\s*)(?:[-*+]|\d+[.)])\s+(.+)$/);

    let indent = 0;
    let text = '';

    if (headingMatch) {
      indent = headingMatch[1].length - 1;
      text = headingMatch[2].trim();
    } else if (listMatch) {
      const rawIndent = listMatch[1].replace(/\t/g, '  ').length;
      indent = Math.floor(rawIndent / 2) + 10; // place bullets under headings if mixed
      text = listMatch[2].trim();
    } else {
      continue;
    }

    text = text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`(.+?)`/g, '$1').trim();
    if (!text) continue;

    const node: AIGeneratedTopicNode = { title: text };
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(node);
    } else {
      const parent = stack[stack.length - 1].node;
      if (!parent.children) parent.children = [];
      parent.children.push(node);
    }
    stack.push({ indent, node });
  }

  return roots;
}

export function parseAIGeneratedMap(
  raw: string,
  fallbackTitle = 'Mind Map'
): AIGeneratedMapResult | null {
  const candidates = extractJsonCandidates(raw);

  for (const cand of candidates) {
    if (Array.isArray(cand)) {
      const nodes = cand.map(normalizeAINode).filter((n): n is AIGeneratedTopicNode => n !== null);
      if (nodes.length > 0) {
        return { rootTitle: fallbackTitle, nodes };
      }
    } else if (cand && typeof cand === 'object') {
      const obj = cand as Record<string, unknown>;
      const rawRootTitle = obj.rootTitle ?? obj.title ?? obj.topic ?? obj.name;
      const rootTitle =
        typeof rawRootTitle === 'string' && rawRootTitle.trim()
          ? rawRootTitle.trim()
          : fallbackTitle;
      const structure =
        typeof obj.structure === 'string' && VALID_STRUCTURES.has(obj.structure as StructureType)
          ? (obj.structure as StructureType)
          : undefined;

      const rawChildren = obj.nodes ?? obj.children ?? obj.branches ?? obj.subtopics ?? obj.items;
      if (Array.isArray(rawChildren)) {
        const nodes = rawChildren
          .map(normalizeAINode)
          .filter((n): n is AIGeneratedTopicNode => n !== null);
        if (nodes.length > 0) {
          return { rootTitle, structure, nodes };
        }
      }

      if (obj.root && typeof obj.root === 'object') {
        const rootNode = normalizeAINode(obj.root);
        if (rootNode && rootNode.children && rootNode.children.length > 0) {
          return { rootTitle: rootNode.title, structure, nodes: rootNode.children };
        }
      }
    }
  }

  const mdNodes = parseMarkdownOutlineFallback(raw);
  if (mdNodes.length === 1 && mdNodes[0].children && mdNodes[0].children.length > 0) {
    return {
      rootTitle: mdNodes[0].title,
      nodes: mdNodes[0].children
    };
  }
  if (mdNodes.length > 0) {
    return {
      rootTitle: fallbackTitle,
      nodes: mdNodes
    };
  }

  return null;
}

export function parseAIGeneratedSubtopics(raw: string): AIGeneratedTopicNode[] {
  const candidates = extractJsonCandidates(raw);

  for (const cand of candidates) {
    if (Array.isArray(cand)) {
      const nodes = cand.map(normalizeAINode).filter((n): n is AIGeneratedTopicNode => n !== null);
      if (nodes.length > 0) return nodes;
    } else if (cand && typeof cand === 'object') {
      const obj = cand as Record<string, unknown>;
      const arr = obj.nodes ?? obj.subtopics ?? obj.children ?? obj.items ?? obj.branches;
      if (Array.isArray(arr)) {
        const nodes = arr.map(normalizeAINode).filter((n): n is AIGeneratedTopicNode => n !== null);
        if (nodes.length > 0) return nodes;
      }
      const single = normalizeAINode(obj);
      if (single) {
        if (single.children && single.children.length > 0) {
          return single.children;
        }
        return [single];
      }
    }
  }

  return parseMarkdownOutlineFallback(raw);
}

export function parseAITranslationMap(
  raw: string
): Record<string, { title?: string; note?: string }> {
  const result: Record<string, { title?: string; note?: string }> = {};
  const candidates = extractJsonCandidates(raw);

  for (const cand of candidates) {
    if (Array.isArray(cand)) {
      for (const item of cand) {
        if (!item || typeof item !== 'object') continue;
        const obj = item as Record<string, unknown>;
        if (typeof obj.id !== 'string') continue;
        const entry: { title?: string; note?: string } = {};
        if (typeof obj.title === 'string' && obj.title.trim()) entry.title = obj.title.trim();
        if (typeof obj.note === 'string' && obj.note.trim()) entry.note = obj.note.trim();
        if (entry.title || entry.note) result[obj.id] = entry;
      }
      if (Object.keys(result).length > 0) return result;
    } else if (cand && typeof cand === 'object') {
      const obj = cand as Record<string, unknown>;
      if (Array.isArray(obj.items)) {
        for (const item of obj.items) {
          if (!item || typeof item !== 'object') continue;
          const it = item as Record<string, unknown>;
          if (typeof it.id !== 'string') continue;
          const entry: { title?: string; note?: string } = {};
          if (typeof it.title === 'string' && it.title.trim()) entry.title = it.title.trim();
          if (typeof it.note === 'string' && it.note.trim()) entry.note = it.note.trim();
          if (entry.title || entry.note) result[it.id] = entry;
        }
        if (Object.keys(result).length > 0) return result;
      }
      for (const [id, val] of Object.entries(obj)) {
        if (typeof val === 'string' && val.trim()) {
          result[id] = { title: val.trim() };
        } else if (val && typeof val === 'object') {
          const vObj = val as Record<string, unknown>;
          const entry: { title?: string; note?: string } = {};
          if (typeof vObj.title === 'string' && vObj.title.trim()) entry.title = vObj.title.trim();
          if (typeof vObj.note === 'string' && vObj.note.trim()) entry.note = vObj.note.trim();
          if (entry.title || entry.note) result[id] = entry;
        }
      }
      if (Object.keys(result).length > 0) return result;
    }
  }

  return result;
}

export function convertAINodesToTopics(nodes: AIGeneratedTopicNode[]): Topic[] {
  return nodes.map((n) => {
    const validMarkers = (n.markers || []).filter((m) => BUILTIN_MARKER_MAP.has(m));
    const childTopics = n.children ? convertAINodesToTopics(n.children) : [];
    return createTopic(n.title, {
      ...(n.note ? { notes: { plain: n.note } } : {}),
      ...(n.labels && n.labels.length > 0 ? { labels: n.labels } : {}),
      ...(validMarkers.length > 0 ? { markers: validMarkers } : {}),
      children: {
        attached: childTopics
      }
    });
  });
}

export function countAINodes(nodes: AIGeneratedTopicNode[]): number {
  let total = 0;
  for (const n of nodes) {
    total += 1 + (n.children ? countAINodes(n.children) : 0);
  }
  return total;
}
