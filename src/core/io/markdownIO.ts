import { makeId } from '../model/factory';
import type { Sheet, Topic, Workbook } from '../model/types';

export interface MarkdownExportOptions {
  mode?: 'heading' | 'list';
}

export function exportToMarkdown(
  workbook: Workbook,
  options: MarkdownExportOptions = {},
  sheet?: Sheet
): string {
  const mode = options.mode ?? 'heading';
  const targetSheet =
    sheet || workbook.sheets.find((s) => s.id === workbook.activeSheetId) || workbook.sheets[0];
  const lines: string[] = [];

  function walk(topic: Topic, depth: number): void {
    const markers = topic.markers || [];
    let taskPrefix = '';
    if (markers.includes('task-done')) {
      taskPrefix = '[x] ';
    } else if (markers.some((m) => m.startsWith('task-'))) {
      taskPrefix = '[ ] ';
    }

    const labelStr = (topic.labels || []).map((l) => `\`#${l}\``).join(' ');
    const titlePart = topic.href ? `[${topic.title}](${topic.href})` : topic.title;
    const suffix = labelStr ? ` ${labelStr}` : '';

    if (mode === 'heading' && depth < 4) {
      lines.push(`${'#'.repeat(depth + 1)} ${taskPrefix}${titlePart}${suffix}`);
    } else {
      const listDepth = mode === 'heading' ? Math.max(0, depth - 4) : depth;
      lines.push(`${'  '.repeat(listDepth)}- ${taskPrefix}${titlePart}${suffix}`);
    }

    if (topic.notes?.plain) {
      const quoteIndent = mode === 'heading' && depth < 4 ? '' : '  '.repeat((mode === 'heading' ? Math.max(0, depth - 4) : depth) + 1);
      for (const noteLine of topic.notes.plain.split(/\r?\n/)) {
        lines.push(`${quoteIndent}> ${noteLine}`);
      }
    }

    for (const child of topic.children?.attached || []) {
      walk(child, depth + 1);
    }
  }

  walk(targetSheet.rootTopic, 0);
  return lines.join('\n');
}

export function importFromMarkdown(mdText: string, filePath?: string): Workbook {
  const lines = mdText.split(/\r?\n/);
  const headingStack: Array<{ level: number; topic: Topic }> = [];
  const listStack: Array<{ indent: number; topic: Topic }> = [];
  let lastTopic: Topic | null = null;
  let rootTopic: Topic | null = null;

  const parseTitleDecorations = (rawText: string) => {
    let text = rawText.trim();
    const markers: string[] = [];
    if (text.startsWith('[x] ') || text.startsWith('[X] ')) {
      markers.push('task-done');
      text = text.slice(4).trim();
    } else if (text.startsWith('[ ] ')) {
      markers.push('task-start');
      text = text.slice(4).trim();
    }

    const labels: string[] = [];
    text = text.replace(/`#([^`]+)`/g, (_, lb) => {
      labels.push(lb.trim());
      return '';
    }).trim();

    let href: string | undefined;
    const linkMatch = text.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      text = linkMatch[1];
      href = linkMatch[2];
    }

    return {
      title: text || '未命名主题',
      markers: markers.length > 0 ? markers : undefined,
      labels: labels.length > 0 ? labels : undefined,
      href
    };
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Quote line -> attach to lastTopic's notes
    if (trimmed.startsWith('>')) {
      const notePart = trimmed.replace(/^>\s?/, '');
      if (lastTopic) {
        lastTopic.notes = {
          plain: lastTopic.notes?.plain ? `${lastTopic.notes.plain}\n${notePart}` : notePart
        };
      }
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const deco = parseTitleDecorations(headingMatch[2]);
      const node: Topic = {
        id: makeId('t'),
        ...deco,
        children: { attached: [] }
      };

      while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= level) {
        headingStack.pop();
      }
      if (headingStack.length === 0) {
        if (!rootTopic) {
          rootTopic = { ...node, structure: 'mind-map' };
          headingStack.push({ level, topic: rootTopic });
        } else {
          rootTopic.children.attached.push(node);
          headingStack.push({ level, topic: node });
        }
      } else {
        headingStack[headingStack.length - 1].topic.children.attached.push(node);
        headingStack.push({ level, topic: node });
      }
      listStack.length = 0;
      lastTopic = node;
      continue;
    }

    const listMatch = rawLine.replace(/\t/g, '  ').match(/^(\s*)[-*+]\s+(.+)$/);
    if (listMatch) {
      const indent = listMatch[1].length;
      const deco = parseTitleDecorations(listMatch[2]);
      const node: Topic = {
        id: makeId('t'),
        ...deco,
        children: { attached: [] }
      };

      while (listStack.length > 0 && listStack[listStack.length - 1].indent >= indent) {
        listStack.pop();
      }

      if (listStack.length > 0) {
        listStack[listStack.length - 1].topic.children.attached.push(node);
      } else if (headingStack.length > 0) {
        headingStack[headingStack.length - 1].topic.children.attached.push(node);
      } else if (!rootTopic) {
        rootTopic = { ...node, structure: 'mind-map' };
      } else {
        rootTopic.children.attached.push(node);
      }

      listStack.push({ indent, topic: node });
      lastTopic = node;
    }
  }

  if (!rootTopic) {
    rootTopic = {
      id: makeId('t'),
      title: 'Markdown 导入',
      structure: 'mind-map',
      children: { attached: [] }
    };
  }

  const sheet: Sheet = {
    id: makeId('sheet'),
    title: rootTopic.title,
    rootTopic,
    relationships: [],
    themeId: 'sky-minimal',
    rainbowBranches: true,
    taperedLines: true
  };

  return {
    id: makeId('wb'),
    filePath,
    sourceFormat: 'md',
    activeSheetId: sheet.id,
    sheets: [sheet],
    resources: {},
    embeddedCustomMarkers: []
  };
}
