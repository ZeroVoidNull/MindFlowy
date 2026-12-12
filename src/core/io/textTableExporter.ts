import type { Sheet, Topic, Workbook } from '../model/types';

function csvCell(val: string | number): string {
  return `"${String(val).replace(/"/g, '""')}"`;
}

export function exportToCSV(workbook: Workbook, sheet?: Sheet): string {
  const targetSheet =
    sheet || workbook.sheets.find((s) => s.id === workbook.activeSheetId) || workbook.sheets[0];
  const rows: string[][] = [['层级', '完整路径', '主题', '标记', '标签', '备注', '链接']];

  function walk(topic: Topic, depth: number, path: string): void {
    const fullPath = path ? `${path} / ${topic.title}` : topic.title;
    rows.push([
      String(depth),
      fullPath,
      topic.title,
      (topic.markers || []).join('; '),
      (topic.labels || []).join('; '),
      topic.notes?.plain || '',
      topic.href || ''
    ]);
    for (const c of topic.children?.attached || []) {
      walk(c, depth + 1, fullPath);
    }
  }

  walk(targetSheet.rootTopic, 0, '');
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\n');
}

export function exportToTXT(workbook: Workbook, sheet?: Sheet): string {
  const targetSheet =
    sheet || workbook.sheets.find((s) => s.id === workbook.activeSheetId) || workbook.sheets[0];
  const lines: string[] = [];

  function walk(topic: Topic, depth: number): void {
    const prefix = depth === 0 ? '' : `${'  '.repeat(depth)}• `;
    lines.push(`${prefix}${topic.title}`);
    if (topic.notes?.plain) {
      for (const n of topic.notes.plain.split(/\r?\n/)) {
        lines.push(`${'  '.repeat(depth + 1)}[备注] ${n}`);
      }
    }
    for (const c of topic.children?.attached || []) {
      walk(c, depth + 1);
    }
  }

  walk(targetSheet.rootTopic, 0);
  return lines.join('\n');
}
