import { XMLParser } from 'fast-xml-parser';
import { makeId } from '../model/factory';
import type { Sheet, Topic, Workbook } from '../model/types';

function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function exportToOPML(workbook: Workbook, sheet?: Sheet): string {
  const targetSheet =
    sheet || workbook.sheets.find((s) => s.id === workbook.activeSheetId) || workbook.sheets[0];

  function walk(topic: Topic, indent: number): string {
    const pad = ' '.repeat(indent);
    const attrs = [`text="${escapeXml(topic.title)}"`];
    if (topic.notes?.plain) attrs.push(`_note="${escapeXml(topic.notes.plain)}"`);
    if (topic.href) attrs.push(`url="${escapeXml(topic.href)}"`);

    const children = topic.children?.attached || [];
    if (children.length === 0) {
      return `${pad}<outline ${attrs.join(' ')} />`;
    }
    return `${pad}<outline ${attrs.join(' ')}>\n${children.map((c) => walk(c, indent + 2)).join('\n')}\n${pad}</outline>`;
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    `    <title>${escapeXml(targetSheet.title || targetSheet.rootTopic.title)}</title>`,
    '  </head>',
    '  <body>',
    walk(targetSheet.rootTopic, 4),
    '  </body>',
    '</opml>'
  ].join('\n');
}

type XmlNode = Record<string, unknown>;

function asXmlArray(v: unknown): XmlNode[] {
  if (!v) return [];
  return (Array.isArray(v) ? v : [v]).filter(
    (x): x is XmlNode => Boolean(x && typeof x === 'object')
  );
}

export function importFromOPML(xmlText: string, filePath?: string): Workbook {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    trimValues: false
  });
  const doc = parser.parse(xmlText) as Record<string, unknown>;
  const opml = doc?.opml as Record<string, unknown> | undefined;
  const body = opml?.body as Record<string, unknown> | undefined;
  if (!opml || !body) {
    throw new Error('无效的 OPML 文件：缺少 <opml> 或 <body>');
  }

  const head = opml.head as Record<string, unknown> | undefined;
  const docTitle = typeof head?.title === 'string' && head.title.trim() ? head.title.trim() : '导入大纲';

  function parseOutline(el: Record<string, unknown>): Topic {
    const title = String(el['@_text'] || el['@_title'] || '未命名主题');
    const note = typeof el['@_note'] === 'string' ? el['@_note'] : typeof el['@__note'] === 'string' ? el['@__note'] : '';
    const href = typeof el['@_url'] === 'string' ? el['@_url'] : undefined;
    const children = asXmlArray(el.outline).map(parseOutline);

    return {
      id: makeId('t'),
      title,
      href,
      notes: note ? { plain: note } : undefined,
      children: { attached: children }
    };
  }

  const topOutlines = asXmlArray(body.outline).map(parseOutline);
  let rootTopic: Topic;
  if (topOutlines.length === 1) {
    rootTopic = { ...topOutlines[0], structure: 'mind-map' };
  } else {
    rootTopic = {
      id: makeId('t'),
      title: docTitle,
      structure: 'mind-map',
      children: { attached: topOutlines }
    };
  }

  const sheet: Sheet = {
    id: makeId('sheet'),
    title: docTitle,
    rootTopic,
    relationships: [],
    themeId: 'sky-minimal',
    rainbowBranches: true,
    taperedLines: true
  };

  return {
    id: makeId('wb'),
    filePath,
    sourceFormat: 'opml',
    activeSheetId: sheet.id,
    sheets: [sheet],
    resources: {},
    embeddedCustomMarkers: []
  };
}
