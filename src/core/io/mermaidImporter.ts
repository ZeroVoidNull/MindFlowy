import { createDefaultSheet, createTopic, makeId } from '../model/factory';
import type { NodeShape, Topic, Workbook } from '../model/types';

function parseMermaidNodeLabel(raw: string): { title: string; shape?: NodeShape } {
  const s = raw.trim();
  // Strip optional leading node id before delimiter: e.g., root((Center)), id[Rect], id(Round)
  const patterns: Array<{ regex: RegExp; shape?: NodeShape }> = [
    { regex: /^[a-zA-Z0-9_-]*\(\((.+)\)\)$/, shape: 'ellipse' },
    { regex: /^[a-zA-Z0-9_-]*\(\((.+)\)\)/, shape: 'ellipse' },
    { regex: /^[a-zA-Z0-9_-]*\[\[(.+)\]\]$/, shape: 'rect' },
    { regex: /^[a-zA-Z0-9_-]*\[(.+)\]$/, shape: 'rect' },
    { regex: /^[a-zA-Z0-9_-]*\{\{(.+)\}\}$/, shape: 'diamond' },
    { regex: /^[a-zA-Z0-9_-]*\{(.+)\}$/, shape: 'diamond' },
    { regex: /^[a-zA-Z0-9_-]*\((.+)\)$/, shape: 'capsule' }
  ];

  for (const p of patterns) {
    const m = s.match(p.regex);
    if (m && m[1]) {
      return {
        title: m[1].replace(/^["']|["']$/g, '').trim(),
        shape: p.shape
      };
    }
  }
  return { title: s.replace(/^["']|["']$/g, '').trim() };
}

export function isMermaidMindmapText(text: string): boolean {
  const cleaned = text.replace(/^```(?:mermaid)?\s*/i, '').trimStart();
  return /^mindmap\b/i.test(cleaned);
}

/**
 * Imports Mermaid `mindmap` syntax into a MindFlowy Workbook, supporting indentation hierarchy
 * and standard Mermaid node shapes (`((circle))`, `[rect]`, `(round)`, `{diamond}`).
 */
export function importFromMermaidMindmap(text: string, fileName = 'mermaid.mmd'): Workbook {
  const cleaned = text
    .replace(/\r\n/g, '\n')
    .replace(/^```(?:mermaid)?\s*\n?/i, '')
    .replace(/\n?```\s*$/i, '');

  const lines = cleaned.split('\n');
  const entries: Array<{ indent: number; title: string; shape?: NodeShape }> = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('%%') || /^mindmap$/i.test(trimmed)) continue;
    if (trimmed.startsWith('::icon(') || trimmed.startsWith(':::')) continue;

    const expanded = rawLine.replace(/\t/g, '  ');
    const indent = expanded.length - expanded.trimStart().length;
    const parsed = parseMermaidNodeLabel(trimmed);
    if (parsed.title) {
      entries.push({ indent, title: parsed.title, shape: parsed.shape });
    }
  }

  const sheet = createDefaultSheet(fileName.replace(/\.[^.]+$/, '') || 'Mermaid');
  if (entries.length === 0) {
    return {
      id: makeId('wb'),
      sourceFormat: 'md',
      activeSheetId: sheet.id,
      sheets: [sheet],
      resources: {},
      embeddedCustomMarkers: []
    };
  }

  const rootEntry = entries[0];
  const rootTopic = createTopic(rootEntry.title, {
    structure: 'mind-map',
    ...(rootEntry.shape ? { style: { shape: rootEntry.shape } } : {})
  });

  const stack: Array<{ indent: number; topic: Topic }> = [{ indent: rootEntry.indent, topic: rootTopic }];

  for (let i = 1; i < entries.length; i++) {
    const ent = entries[i];
    const node = createTopic(ent.title, {
      ...(ent.shape ? { style: { shape: ent.shape } } : {})
    });

    while (stack.length > 1 && stack[stack.length - 1].indent >= ent.indent) {
      stack.pop();
    }
    stack[stack.length - 1].topic.children.attached.push(node);
    stack.push({ indent: ent.indent, topic: node });
  }

  sheet.rootTopic = rootTopic;
  return {
    id: makeId('wb'),
    filePath: fileName,
    sourceFormat: 'md',
    activeSheetId: sheet.id,
    sheets: [sheet],
    resources: {},
    embeddedCustomMarkers: []
  };
}
