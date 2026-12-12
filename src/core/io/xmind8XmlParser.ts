import { XMLParser } from 'fast-xml-parser';
import type JSZip from 'jszip';
import { makeId } from '../model/factory';
import type {
  Boundary,
  CustomMarkerDef,
  CustomMarkerGroup,
  Relationship,
  ResourceEntry,
  Sheet,
  Summary,
  Topic,
  TopicStyle,
  Workbook
} from '../model/types';
import { guessMimeType, parseXMindRange, XMIND_TO_STRUCTURE } from './xmindZenParser';

type XmlNode = Record<string, unknown>;

function asXmlArray(val: unknown): XmlNode[] {
  if (!val) return [];
  return (Array.isArray(val) ? val : [val]).filter(
    (x): x is XmlNode => Boolean(x && typeof x === 'object')
  );
}

function asRawArray(val: unknown): unknown[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function stripTags(raw: unknown): string {
  if (typeof raw === 'string') return raw.replace(/<[^>]+>/g, '').trim();
  if (!raw || typeof raw !== 'object') return '';
  const parts: string[] = [];
  const walk = (n: unknown) => {
    if (typeof n === 'string') {
      if (n.trim()) parts.push(n.trim());
    } else if (Array.isArray(n)) {
      n.forEach(walk);
    } else if (n && typeof n === 'object') {
      for (const [k, v] of Object.entries(n)) {
        if (!k.startsWith('@_')) walk(v);
      }
    }
  };
  walk(raw);
  return parts.join('\n');
}

export async function parseXMind8Zip(zip: JSZip, filePath?: string): Promise<Workbook> {
  const contentFile = zip.file('content.xml');
  if (!contentFile) {
    throw new Error('无效的 XMind 8 文件：缺少 content.xml');
  }

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    trimValues: false,
    textNodeName: '#text'
  });

  // 1. Extract styles.xml
  const styleMap = new Map<string, TopicStyle>();
  const stylesFile = zip.file('styles.xml');
  if (stylesFile) {
    try {
      const stylesDoc = parser.parse(await stylesFile.async('string')) as Record<string, unknown>;
      const rootStyles = (stylesDoc['xmap-styles'] as Record<string, unknown>)?.styles as Record<string, unknown> | undefined;
      for (const st of asXmlArray(rootStyles?.style)) {
        const sid = String(st['@_id'] || '');
        const props = st['topic-properties'] as Record<string, string> | undefined;
        if (!sid || !props) continue;
        const ts: TopicStyle = {};
        if (props['@_svg:fill']) ts.fill = props['@_svg:fill'];
        if (props['@_border-line-color']) ts.stroke = props['@_border-line-color'];
        if (props['@_fo:color']) ts.textColor = props['@_fo:color'];
        if (props['@_fo:font-size']) ts.fontSize = parseFloat(props['@_fo:font-size']) || undefined;
        if (props['@_fo:font-weight'] === 'bold') ts.fontWeight = 'bold';
        if (props['@_line-color']) ts.lineColor = props['@_line-color'];
        if (Object.keys(ts).length > 0) styleMap.set(sid, ts);
      }
    } catch {
      // Ignore malformed styles.xml
    }
  }

  // 2. Extract embedded binary attachments
  const resources: Record<string, ResourceEntry> = {};
  for (const fileName of Object.keys(zip.files)) {
    if (fileName.startsWith('attachments/') && !zip.files[fileName].dir) {
      const f = zip.file(fileName);
      if (f) {
        const b64 = await f.async('base64');
        const mimeType = guessMimeType(fileName);
        resources[fileName] = { mimeType, dataUrl: `data:${mimeType};base64,${b64}` };
      }
    }
  }

  // 3. Extract XMind 8 custom markers from markers/markerSheet.xml
  const embeddedCustomMarkers: CustomMarkerGroup[] = [];
  const markerSheetFile = zip.file('markers/markerSheet.xml');
  if (markerSheetFile) {
    try {
      const mDoc = parser.parse(await markerSheetFile.async('string')) as Record<string, unknown>;
      const mSheet = mDoc['marker-sheet'] as Record<string, unknown> | undefined;
      for (const grp of asXmlArray(mSheet?.['marker-group'])) {
        const grpId = String(grp['@_id'] || makeId('grp'));
        const grpName = String(grp['@_name'] || '导入的自定义标记');
        const selectionMode: 'single' | 'multiple' = grp['@_singleton'] === 'true' ? 'single' : 'multiple';
        const defs: CustomMarkerDef[] = [];

        for (const mk of asXmlArray(grp.marker)) {
          const mId = String(mk['@_id'] || '');
          const mName = String(mk['@_name'] || mId || '自定义图标');
          const resRel = String(mk['@_resource'] || '');
          if (!mId || !resRel) continue;
          const fullZipPath = resRel.startsWith('markers/') ? resRel : `markers/${resRel}`;
          const imgFile = zip.file(fullZipPath);
          if (!imgFile) continue;

          const mime = guessMimeType(fullZipPath);
          if (mime === 'image/svg+xml') {
            const svgContent = await imgFile.async('string');
            defs.push({ id: mId, groupId: grpId, name: mName, kind: 'svg', svgContent });
          } else {
            const b64 = await imgFile.async('base64');
            defs.push({
              id: mId,
              groupId: grpId,
              name: mName,
              kind: 'image',
              dataUrl: `data:${mime};base64,${b64}`
            });
          }
        }

        if (defs.length > 0) {
          embeddedCustomMarkers.push({ id: grpId, name: grpName, selectionMode, markers: defs });
        }
      }
    } catch {
      // Ignore malformed markerSheet.xml
    }
  }

  // 4. Parse content.xml sheets
  const contentDoc = parser.parse(await contentFile.async('string')) as Record<string, unknown>;
  const xmapContent = contentDoc['xmap-content'] as Record<string, unknown> | undefined;
  const rawSheets = asXmlArray(xmapContent?.sheet);
  if (rawSheets.length === 0) {
    throw new Error('无效的 XMind 8 文件：缺少 <sheet>');
  }

  function parseTopicXml(el: Record<string, unknown>, isRoot = false): Topic {
    const id = String(el['@_id'] || makeId('t'));
    const rawTitle = el.title;
    const title = typeof rawTitle === 'string'
      ? rawTitle
      : typeof (rawTitle as Record<string, unknown>)?.['#text'] === 'string'
        ? String((rawTitle as Record<string, unknown>)['#text'])
        : '未命名主题';

    const structureClass = typeof el['@_structure-class'] === 'string' ? el['@_structure-class'] : undefined;
    const structure = structureClass ? XMIND_TO_STRUCTURE[structureClass] : undefined;
    const folded = el['@_branch'] === 'folded' ? true : undefined;
    const styleId = typeof el['@_style-id'] === 'string' ? el['@_style-id'] : undefined;
    const style = styleId ? styleMap.get(styleId) : undefined;
    const href = typeof el['@_xlink:href'] === 'string' ? el['@_xlink:href'] : undefined;

    const posEl = el.position as Record<string, string> | undefined;
    const position =
      posEl && posEl['@_svg:x'] && posEl['@_svg:y']
        ? { x: Number(posEl['@_svg:x']), y: Number(posEl['@_svg:y']) }
        : undefined;

    const markerRefsEl = el['marker-refs'] as Record<string, unknown> | undefined;
    const markers = asXmlArray(markerRefsEl?.['marker-ref'])
      .map((mr) => String(mr['@_marker-id'] || ''))
      .filter(Boolean);

    const labelsEl = el.labels as Record<string, unknown> | undefined;
    const labels = asRawArray(labelsEl?.label)
      .map((lb) =>
        typeof lb === 'string'
          ? lb
          : lb && typeof lb === 'object'
            ? String((lb as XmlNode)['#text'] || '')
            : ''
      )
      .filter(Boolean);

    const notesEl = el.notes as Record<string, unknown> | undefined;
    const noteText = notesEl ? stripTags(notesEl.plain || notesEl.html || notesEl) : '';

    let image: Topic['image'];
    const imgEl = el['xhtml:img'] as Record<string, string> | undefined;
    if (imgEl?.['@_xhtml:src']) {
      const resKey = imgEl['@_xhtml:src'].replace(/^xap:/, '');
      if (resources[resKey]) {
        image = {
          resourceId: resKey,
          width: Number(imgEl['@_svg:width']) || 160,
          height: Number(imgEl['@_svg:height']) || 100
        };
      }
    }

    const boundariesEl = el.boundaries as Record<string, unknown> | undefined;
    const boundaries: Boundary[] = [];
    for (const b of asXmlArray(boundariesEl?.boundary)) {
      const range = parseXMindRange(String(b['@_range'] || ''));
      if (range) {
        boundaries.push({
          id: String(b['@_id'] || makeId('bnd')),
          range,
          title: typeof b.title === 'string' ? b.title : undefined
        });
      }
    }

    const summariesEl = el.summaries as Record<string, unknown> | undefined;
    const summaries: Summary[] = [];
    for (const s of asXmlArray(summariesEl?.summary)) {
      const range = parseXMindRange(String(s['@_range'] || ''));
      if (range && s['@_topic-id']) {
        summaries.push({
          id: String(s['@_id'] || makeId('sum')),
          range,
          topicId: String(s['@_topic-id'])
        });
      }
    }

    const childrenEl = el.children as Record<string, unknown> | undefined;
    const attached: Topic[] = [];
    const detached: Topic[] = [];
    const summaryTopics: Topic[] = [];

    for (const topicsGroup of asXmlArray(childrenEl?.topics)) {
      const type = String(topicsGroup['@_type'] || 'attached');
      const items = asXmlArray(topicsGroup.topic).map((t) => parseTopicXml(t, false));
      if (type === 'detached') detached.push(...items);
      else if (type === 'summary') summaryTopics.push(...items);
      else attached.push(...items);
    }

    return {
      id,
      title,
      structure: structure ?? (isRoot ? 'mind-map' : undefined),
      folded,
      style,
      href,
      position,
      markers: markers.length > 0 ? markers : undefined,
      labels: labels.length > 0 ? labels : undefined,
      notes: noteText ? { plain: noteText } : undefined,
      image,
      boundaries: boundaries.length > 0 ? boundaries : undefined,
      summaries: summaries.length > 0 ? summaries : undefined,
      children: {
        attached,
        detached: detached.length > 0 ? detached : undefined,
        summary: summaryTopics.length > 0 ? summaryTopics : undefined
      }
    };
  }

  const sheets: Sheet[] = rawSheets.map((rs, idx) => {
    const id = String(rs['@_id'] || makeId('sheet'));
    const rawTitle = rs.title;
    const title = typeof rawTitle === 'string' ? rawTitle : `画布 ${idx + 1}`;
    const rootTopic = parseTopicXml((rs.topic || {}) as Record<string, unknown>, true);

    const relsEl = rs.relationships as Record<string, unknown> | undefined;
    const relationships: Relationship[] = asXmlArray(relsEl?.relationship)
      .filter((r) => r['@_end1'] && r['@_end2'])
      .map((r) => ({
        id: String(r['@_id'] || makeId('rel')),
        end1Id: String(r['@_end1']),
        end2Id: String(r['@_end2']),
        title: typeof r.title === 'string' ? r.title : undefined
      }));

    return {
      id,
      title,
      rootTopic,
      relationships,
      themeId: 'sky-minimal',
      rainbowBranches: true,
      taperedLines: true
    };
  });

  return {
    id: makeId('wb'),
    filePath,
    sourceFormat: 'xmind',
    activeSheetId: sheets[0].id,
    sheets,
    resources,
    embeddedCustomMarkers
  };
}
