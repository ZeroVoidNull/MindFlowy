import { t } from '../../i18n';
import type { Sheet, Topic } from '../../model/types';
import type { MindFlowyPlugin } from '../types';

function escapeMermaidText(text: string): string {
  return String(text || 'Topic')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[()[\]{}]/g, ' ')
    .trim();
}

export function serializeSheetToMermaid(sheet: Sheet): string {
  const lines: string[] = ['mindmap'];

  function walk(topic: Topic, depth: number): void {
    const indent = '  '.repeat(depth + 1);
    const clean = escapeMermaidText(topic.title);
    if (depth === 0) {
      lines.push(`${indent}root((${clean}))`);
    } else {
      lines.push(`${indent}${clean}`);
    }
    for (const child of topic.children?.attached || []) {
      walk(child, depth + 1);
    }
  }

  walk(sheet.rootTopic, 0);
  return lines.join('\n');
}

export const mermaidExporterPlugin: MindFlowyPlugin = {
  manifest: {
    id: 'mindflowy.mermaid-exporter',
    name: t('plugins.mermaid.name'),
    version: '1.0.0',
    description: t('plugins.mermaid.desc'),
    author: 'MindFlowy',
    permissions: ['workbook:read', 'codecs:register'],
    isBuiltin: true
  },
  activate(ctx) {
    ctx.codecs.registerExporter({
      id: 'mmd',
      name: t('plugins.mermaid.exporterName'),
      ext: '.mmd',
      badge: t('plugins.mermaid.exporterBadge'),
      description: t('plugins.mermaid.exporterDesc'),
      mimeType: 'text/plain;charset=utf-8',
      isBinary: false,
      export: (_workbook, sheet) => serializeSheetToMermaid(sheet)
    });
  }
};
