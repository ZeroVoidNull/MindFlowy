import { XMLParser } from 'fast-xml-parser';
import { makeId } from '../model/factory';
import type {
  CustomMarkerDef,
  CustomMarkerGroup,
  Sheet,
  Topic,
  Workbook
} from '../model/types';
import { walkTopics } from '../model/treeUtils';
import { BUILTIN_MARKER_MAP, FREEMIND_TO_XMIND_ICON } from '../markers/builtins';

function escapeXmlAttr(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeCdata(str: string): string {
  return str.replace(/\]\]>/g, ']]]]><![CDATA[>');
}

function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .trim();
}

export interface FreeMindExportOptions {
  includeHook?: boolean;
  availableCustomGroups?: CustomMarkerGroup[];
}

function collectUsedCustomGroups(
  workbook: Workbook,
  availableGroups: CustomMarkerGroup[]
): CustomMarkerGroup[] {
  const usedIds = new Set<string>();
  for (const sheet of workbook.sheets) {
    walkTopics(sheet.rootTopic, (topic) => {
      for (const mId of topic.markers || []) {
        if (!BUILTIN_MARKER_MAP.has(mId)) {
          usedIds.add(mId);
        }
      }
    });
  }

  const groupMap = new Map<string, CustomMarkerGroup>();
  const addFrom = (groups: CustomMarkerGroup[]) => {
    for (const grp of groups) {
      const matching = grp.markers.filter((m) => usedIds.has(m.id));
      if (matching.length === 0) continue;
      const existing = groupMap.get(grp.id);
      if (!existing) {
        groupMap.set(grp.id, { ...grp, markers: [...matching] });
      } else {
        const mMap = new Map<string, CustomMarkerDef>();
        for (const m of existing.markers) mMap.set(m.id, m);
        for (const m of matching) mMap.set(m.id, m);
        existing.markers = Array.from(mMap.values());
      }
    }
  };
  addFrom(workbook.embeddedCustomMarkers || []);
  addFrom(availableGroups);
  return Array.from(groupMap.values());
}

export function exportToFreeMindMM(
  workbook: Workbook,
  options: FreeMindExportOptions = {}
): string {
  const includeHook = options.includeHook !== false;
  const activeSheet =
    workbook.sheets.find((s) => s.id === workbook.activeSheetId) || workbook.sheets[0];

  const relBySource = new Map<string, typeof activeSheet.relationships>();
  for (const rel of activeSheet.relationships || []) {
    const arr = relBySource.get(rel.end1Id) || [];
    arr.push(rel);
    relBySource.set(rel.end1Id, arr);
  }

  function renderNode(
    topic: Topic,
    indent: number,
    positionAttr?: 'left' | 'right',
    hasCloud = false
  ): string {
    const pad = ' '.repeat(indent);
    const attrs: string[] = [
      `TEXT="${escapeXmlAttr(topic.title)}"`,
      `ID="${escapeXmlAttr(topic.id)}"`
    ];
    if (positionAttr) attrs.push(`POSITION="${positionAttr}"`);
    if (topic.folded) attrs.push('FOLDED="true"');
    if (topic.href) attrs.push(`LINK="${escapeXmlAttr(topic.href)}"`);
    if (topic.style?.textColor) attrs.push(`COLOR="${escapeXmlAttr(topic.style.textColor)}"`);
    if (topic.style?.fill && topic.style.fill !== 'transparent') {
      attrs.push(`BACKGROUND_COLOR="${escapeXmlAttr(topic.style.fill)}"`);
    }

    const inner: string[] = [];

    if (topic.style?.fontSize || topic.style?.fontWeight === 'bold' || topic.style?.fontStyle === 'italic') {
      const fAttrs: string[] = [];
      if (topic.style.fontSize) fAttrs.push(`SIZE="${Math.round(topic.style.fontSize)}"`);
      if (topic.style.fontWeight === 'bold') fAttrs.push('BOLD="true"');
      if (topic.style.fontStyle === 'italic') fAttrs.push('ITALIC="true"');
      inner.push(`${pad}  <font ${fAttrs.join(' ')} />`);
    }

    if (topic.style?.lineColor || topic.style?.lineWidth) {
      const eAttrs: string[] = [];
      if (topic.style.lineColor) eAttrs.push(`COLOR="${escapeXmlAttr(topic.style.lineColor)}"`);
      if (topic.style.lineWidth) eAttrs.push(`WIDTH="${Math.round(topic.style.lineWidth)}"`);
      inner.push(`${pad}  <edge ${eAttrs.join(' ')} />`);
    }

    for (const markerId of topic.markers || []) {
      const builtin = BUILTIN_MARKER_MAP.get(markerId);
      const fmIcon = builtin?.freeMindIcon || markerId;
      inner.push(`${pad}  <icon BUILTIN="${escapeXmlAttr(fmIcon)}" />`);
    }

    if (hasCloud) {
      inner.push(`${pad}  <cloud COLOR="#cbd5e1" />`);
    }

    if (topic.notes?.plain) {
      const safeParagraphs = topic.notes.plain
        .split(/\r?\n/)
        .map((line) => `<p>${escapeXmlAttr(line)}</p>`)
        .join('');
      inner.push(
        `${pad}  <richcontent TYPE="NOTE"><html><head></head><body>${safeParagraphs}</body></html></richcontent>`
      );
    }

    for (const rel of relBySource.get(topic.id) || []) {
      const rAttrs = [
        `DESTINATION="${escapeXmlAttr(rel.end2Id)}"`,
        rel.title ? `MIDDLE_LABEL="${escapeXmlAttr(rel.title)}"` : '',
        rel.stroke ? `COLOR="${escapeXmlAttr(rel.stroke)}"` : ''
      ]
        .filter(Boolean)
        .join(' ');
      inner.push(`${pad}  <arrowlink ${rAttrs} />`);
    }

    const children = topic.children?.attached || [];
    const boundaryRanges = topic.boundaries || [];
    const half = Math.ceil(children.length / 2);

    children.forEach((child, idx) => {
      const pos: 'left' | 'right' | undefined =
        topic.id === activeSheet.rootTopic.id
          ? child.side || (idx < half ? 'right' : 'left')
          : undefined;
      const childInBoundary = boundaryRanges.some((b) => idx >= b.range[0] && idx <= b.range[1]);
      inner.push(renderNode(child, indent + 2, pos, childInBoundary));
    });

    if (inner.length === 0) {
      return `${pad}<node ${attrs.join(' ')} />`;
    }
    return `${pad}<node ${attrs.join(' ')}>\n${inner.join('\n')}\n${pad}</node>`;
  }

  let hookXml = '';
  if (includeHook) {
    const usedCustom = collectUsedCustomGroups(workbook, options.availableCustomGroups || []);
    const losslessWorkbook: Workbook = {
      ...workbook,
      embeddedCustomMarkers: usedCustom
    };
    const jsonPayload = escapeCdata(JSON.stringify(losslessWorkbook));
    hookXml = `\n  <hook NAME="mindflowy/workbook"><![CDATA[${jsonPayload}]]></hook>`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>\n<map version="1.0.1">\n${renderNode(activeSheet.rootTopic, 2)}${hookXml}\n</map>\n`;
}

type XmlNode = Record<string, unknown>;

function asXmlArray(val: unknown): XmlNode[] {
  if (!val) return [];
  return (Array.isArray(val) ? val : [val]).filter(
    (x): x is XmlNode => Boolean(x && typeof x === 'object')
  );
}

function extractTextFromRichContent(rc: unknown): string {
  if (!rc) return '';
  if (typeof rc === 'string') return stripHtml(rc);
  if (typeof rc === 'object') {
    const raw = JSON.stringify(rc);
    // Extract leaf string values cleanly
    const texts: string[] = [];
    const walk = (node: unknown) => {
      if (typeof node === 'string') {
        if (node.trim()) texts.push(node.trim());
      } else if (Array.isArray(node)) {
        node.forEach(walk);
      } else if (node && typeof node === 'object') {
        for (const [k, v] of Object.entries(node)) {
          if (!k.startsWith('@_')) walk(v);
        }
      }
    };
    walk(rc);
    if (texts.length > 0) return texts.join('\n');
    return stripHtml(raw);
  }
  return '';
}

export function importFromFreeMindMM(xmlText: string, filePath?: string): Workbook {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    trimValues: false,
    cdataPropName: '__cdata',
    textNodeName: '#text'
  });

  const doc = parser.parse(xmlText) as Record<string, unknown>;
  const mapEl = doc?.map as Record<string, unknown> | undefined;
  if (!mapEl) {
    throw new Error('无效的 FreeMind (.mm) 文件：缺少 <map> 根节点');
  }

  // Check for lossless MindFlowy <hook NAME="mindflowy/workbook">
  const hooks = [...asXmlArray(mapEl.hook)];
  const rootXml = mapEl.node as XmlNode | undefined;
  if (rootXml?.hook) {
    hooks.push(...asXmlArray(rootXml.hook));
  }

  for (const hk of hooks) {
    if (hk && hk['@_NAME'] === 'mindflowy/workbook') {
      const rawJson =
        (typeof hk.__cdata === 'string' ? hk.__cdata : '') ||
        (typeof hk['#text'] === 'string' ? hk['#text'] : '');
      if (rawJson.trim()) {
        try {
          const restored = JSON.parse(rawJson) as Workbook;
          if (restored && Array.isArray(restored.sheets) && restored.sheets.length > 0) {
            return {
              ...restored,
              filePath: filePath ?? restored.filePath,
              sourceFormat: 'mm',
              resources: restored.resources || {},
              embeddedCustomMarkers: restored.embeddedCustomMarkers || []
            };
          }
        } catch {
          // Fall back to standard FreeMind XML parsing below
        }
      }
    }
  }

  if (!rootXml) {
    throw new Error('无效的 FreeMind (.mm) 文件：缺少根 <node>');
  }

  const relationships: Sheet['relationships'] = [];

  function parseNode(nx: Record<string, unknown>, isRoot = false): Topic {
    const id = String(nx['@_ID'] || makeId('t'));
    const title = String(nx['@_TEXT'] ?? '未命名主题');
    const folded = nx['@_FOLDED'] === 'true';
    const href = typeof nx['@_LINK'] === 'string' ? nx['@_LINK'] : undefined;
    const pos = nx['@_POSITION'] === 'left' || nx['@_POSITION'] === 'right' ? nx['@_POSITION'] : undefined;

    const style: Topic['style'] = {};
    if (typeof nx['@_COLOR'] === 'string') style.textColor = nx['@_COLOR'];
    if (typeof nx['@_BACKGROUND_COLOR'] === 'string') style.fill = nx['@_BACKGROUND_COLOR'];

    const fontObj = nx.font as Record<string, unknown> | undefined;
    if (fontObj) {
      if (fontObj['@_SIZE']) style.fontSize = Number(fontObj['@_SIZE']);
      if (fontObj['@_BOLD'] === 'true') style.fontWeight = 'bold';
      if (fontObj['@_ITALIC'] === 'true') style.fontStyle = 'italic';
    }

    const edgeObj = nx.edge as Record<string, unknown> | undefined;
    if (edgeObj) {
      if (typeof edgeObj['@_COLOR'] === 'string') style.lineColor = edgeObj['@_COLOR'];
      if (edgeObj['@_WIDTH']) style.lineWidth = Number(edgeObj['@_WIDTH']);
    }

    const markers: string[] = [];
    for (const ic of asXmlArray(nx.icon)) {
      const b = String(ic['@_BUILTIN'] || '');
      if (!b) continue;
      const mapped = FREEMIND_TO_XMIND_ICON[b] || (BUILTIN_MARKER_MAP.has(b) ? b : undefined);
      if (mapped) markers.push(mapped);
    }

    let noteText = '';
    for (const rc of asXmlArray(nx.richcontent)) {
      if (rc['@_TYPE'] === 'NOTE') {
        noteText = extractTextFromRichContent(rc);
      }
    }

    for (const al of asXmlArray(nx.arrowlink)) {
      if (al['@_DESTINATION']) {
        relationships.push({
          id: makeId('rel'),
          end1Id: id,
          end2Id: String(al['@_DESTINATION']),
          title: typeof al['@_MIDDLE_LABEL'] === 'string' ? al['@_MIDDLE_LABEL'] : undefined,
          stroke: typeof al['@_COLOR'] === 'string' ? al['@_COLOR'] : undefined
        });
      }
    }

    const childNodes = asXmlArray(nx.node);
    const attached = childNodes.map((cn) => parseNode(cn, false));

    // Group contiguous children with <cloud> into Boundary ranges
    const boundaries: NonNullable<Topic['boundaries']> = [];
    let bStart: number | null = null;
    childNodes.forEach((cn, idx) => {
      const hasCloud = Boolean(cn.cloud);
      if (hasCloud && bStart === null) {
        bStart = idx;
      } else if (!hasCloud && bStart !== null) {
        boundaries.push({ id: makeId('bnd'), range: [bStart, idx - 1] });
        bStart = null;
      }
    });
    if (bStart !== null) {
      boundaries.push({ id: makeId('bnd'), range: [bStart, childNodes.length - 1] });
    }

    return {
      id,
      title,
      structure: isRoot ? 'mind-map' : undefined,
      folded: folded || undefined,
      href,
      side: pos,
      style: Object.keys(style).length > 0 ? style : undefined,
      markers: markers.length > 0 ? markers : undefined,
      notes: noteText ? { plain: noteText } : undefined,
      boundaries: boundaries.length > 0 ? boundaries : undefined,
      children: { attached }
    };
  }

  const rootTopic = parseNode(rootXml, true);
  const sheet: Sheet = {
    id: makeId('sheet'),
    title: rootTopic.title || '导图',
    rootTopic,
    relationships,
    themeId: 'sky-minimal',
    rainbowBranches: true,
    taperedLines: true
  };

  return {
    id: makeId('wb'),
    filePath,
    sourceFormat: 'mm',
    activeSheetId: sheet.id,
    sheets: [sheet],
    resources: {},
    embeddedCustomMarkers: []
  };
}
