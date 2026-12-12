import { XMLParser } from 'fast-xml-parser';
import JSZip from 'jszip';
import { createDefaultSheet, createTopic, makeId } from '../model/factory';
import type { Topic, Workbook } from '../model/types';

type XmlObj = Record<string, unknown>;

function asArr(val: unknown): XmlObj[] {
  if (!val) return [];
  return (Array.isArray(val) ? val : [val]).filter(
    (x): x is XmlObj => Boolean(x && typeof x === 'object')
  );
}

function stripTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function parseMmapTopic(raw: XmlObj): Topic {
  const textNode = raw.Text as XmlObj | undefined;
  const title =
    (typeof textNode?.['@_PlainText'] === 'string' && textNode['@_PlainText'].trim()) ||
    (typeof raw['@_Text'] === 'string' && raw['@_Text'].trim()) ||
    '未命名主题';

  let noteText = '';
  const notesGroup = raw.NotesGroup as XmlObj | undefined;
  const notesData = notesGroup?.NotesXhtmlData as XmlObj | undefined;
  if (typeof notesData?.['@_PreviewPlainText'] === 'string') {
    noteText = notesData['@_PreviewPlainText'].trim();
  } else if (notesData) {
    noteText = stripTags(JSON.stringify(notesData));
  }

  const hyperlink = raw.Hyperlink as XmlObj | undefined;
  const href =
    typeof hyperlink?.['@_Url'] === 'string' && hyperlink['@_Url'].trim()
      ? hyperlink['@_Url'].trim()
      : undefined;

  const taskRaw = raw.Task as XmlObj | undefined;
  let task: Topic['task'];
  if (taskRaw) {
    const pct = Number(taskRaw['@_TaskPercentage']);
    const startRaw = typeof taskRaw['@_StartDate'] === 'string' ? taskRaw['@_StartDate'].slice(0, 10) : undefined;
    const dueRaw = typeof taskRaw['@_DueDate'] === 'string' ? taskRaw['@_DueDate'].slice(0, 10) : undefined;
    const priority = Number(taskRaw['@_TaskPriority']);
    task = {
      progress: Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0,
      status: pct >= 100 ? 'done' : pct > 0 ? 'in-progress' : 'todo',
      ...(startRaw && /^\d{4}-\d{2}-\d{2}$/.test(startRaw) ? { startDate: startRaw } : {}),
      ...(dueRaw && /^\d{4}-\d{2}-\d{2}$/.test(dueRaw) ? { dueDate: dueRaw } : {}),
      ...(priority >= 1 && priority <= 4 ? { priority: priority as 1 | 2 | 3 | 4 } : {})
    };
  }

  const subTopicsContainer = raw.SubTopics as XmlObj | undefined;
  const childObjs = asArr(subTopicsContainer?.Topic);
  const children = childObjs.map(parseMmapTopic);

  return createTopic(title, {
    ...(typeof raw['@_OId'] === 'string' ? { id: raw['@_OId'] } : {}),
    ...(noteText ? { notes: { plain: noteText } } : {}),
    ...(href ? { href } : {}),
    ...(task ? { task } : {}),
    children: { attached: children }
  });
}

/**
 * Imports a MindManager (.mmap) ZIP archive by parsing its embedded `Document.xml`.
 */
export async function importFromMindManager(
  data: Uint8Array,
  fileName = 'document.mmap'
): Promise<Workbook> {
  const zip = await JSZip.loadAsync(data);
  const docFile = zip.file('Document.xml') || zip.file(/Document\.xml$/i)[0];
  if (!docFile) {
    throw new Error('无效的 MindManager (.mmap) 文件：缺少 Document.xml');
  }

  const xmlText = await docFile.async('string');
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    removeNSPrefix: true
  });
  const parsed = parser.parse(xmlText) as XmlObj;
  const mapRoot = (parsed.Map || parsed) as XmlObj;
  const oneTopic = mapRoot.OneTopic as XmlObj | undefined;
  const rootRaw = (oneTopic?.Topic || mapRoot.Topic) as XmlObj | undefined;

  const sheet = createDefaultSheet(fileName.replace(/\.[^.]+$/, '') || 'MindManager');
  if (rootRaw) {
    sheet.rootTopic = parseMmapTopic(rootRaw);
    sheet.rootTopic.structure = 'mind-map';
  }

  return {
    id: makeId('wb'),
    filePath: fileName,
    sourceFormat: 'mm',
    activeSheetId: sheet.id,
    sheets: [sheet],
    resources: {},
    embeddedCustomMarkers: []
  };
}
