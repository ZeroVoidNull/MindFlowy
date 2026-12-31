import type JSZip from 'jszip';
import { makeId } from '../model/factory';
import type {
  Boundary,
  CustomMarkerGroup,
  LayoutDensity,
  LineStyle,
  NodeShape,
  Relationship,
  ResourceEntry,
  Sheet,
  StructureType,
  Summary,
  Topic,
  TopicComment,
  TopicStyle,
  Workbook
} from '../model/types';

export const XMIND_TO_STRUCTURE: Record<string, StructureType> = {
  'org.xmind.ui.map': 'mind-map',
  'org.xmind.ui.map.unbalanced': 'mind-map',
  'org.xmind.ui.map.clockwise': 'mind-map',
  'org.xmind.ui.map.anticlockwise': 'mind-map',
  'org.xmind.ui.logic.right': 'logic-right',
  'org.xmind.ui.logic.left': 'logic-left',
  'org.xmind.ui.org-chart.down': 'org-down',
  'org.xmind.ui.org-chart.up': 'org-up',
  'org.xmind.ui.tree.right': 'tree-right',
  'org.xmind.ui.tree.left': 'tree-right',
  'org.xmind.ui.fishbone.leftHeaded': 'fishbone-left',
  'org.xmind.ui.fishbone.rightHeaded': 'fishbone-right',
  'org.xmind.ui.timeline.horizontal': 'timeline-horizontal',
  'org.xmind.ui.timeline.vertical': 'timeline-vertical',
  'org.xmind.ui.brace.right': 'brace-right',
  'org.xmind.ui.treetable.toptitle': 'tree-table',
  'org.xmind.ui.matrix.row': 'matrix',
  'org.xmind.ui.matrix.column': 'matrix',
  'org.xmind.ui.quadrant': 'quadrant',
  'mindflowy.ui.quadrant': 'quadrant'
};

export const STRUCTURE_TO_XMIND: Record<StructureType, string> = {
  'mind-map': 'org.xmind.ui.map.unbalanced',
  'logic-right': 'org.xmind.ui.logic.right',
  'logic-left': 'org.xmind.ui.logic.left',
  'org-down': 'org.xmind.ui.org-chart.down',
  'org-up': 'org.xmind.ui.org-chart.up',
  'tree-right': 'org.xmind.ui.tree.right',
  'fishbone-left': 'org.xmind.ui.fishbone.leftHeaded',
  'fishbone-right': 'org.xmind.ui.fishbone.rightHeaded',
  'timeline-horizontal': 'org.xmind.ui.timeline.horizontal',
  'timeline-vertical': 'org.xmind.ui.timeline.vertical',
  'brace-right': 'org.xmind.ui.brace.right',
  'tree-table': 'org.xmind.ui.treetable.toptitle',
  'quadrant': 'org.xmind.ui.quadrant',
  'matrix': 'org.xmind.ui.matrix.row'
};

export function parseXMindRange(rangeStr: string | undefined): [number, number] | null {
  if (!rangeStr) return null;
  const m = String(rangeStr).match(/\(?\s*(\d+)\s*,\s*(\d+)\s*\)?/);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return Number.isFinite(a) && Number.isFinite(b) ? [Math.min(a, b), Math.max(a, b)] : null;
}

export function guessMimeType(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/png';
}

function mapShapeClass(shapeClass?: string): NodeShape | undefined {
  if (!shapeClass) return undefined;
  if (shapeClass.includes('ellipse')) return 'ellipse';
  if (shapeClass.includes('capsule') || shapeClass.includes('roundedRect')) return 'rounded-rect';
  if (shapeClass.includes('diamond')) return 'diamond';
  if (shapeClass.includes('underline')) return 'underline';
  if (shapeClass.includes('rect')) return 'rect';
  if (shapeClass.includes('none')) return 'none';
  return undefined;
}

function parseStyleProps(rawStyle: Record<string, unknown> | undefined): TopicStyle | undefined {
  const props = rawStyle?.properties as Record<string, string> | undefined;
  if (!props) return undefined;
  const style: TopicStyle = {};
  if (props['svg:fill'] && props['svg:fill'] !== 'none') style.fill = props['svg:fill'];
  if (props['border-line-color']) style.stroke = props['border-line-color'];
  if (props['border-line-width']) style.strokeWidth = parseFloat(props['border-line-width']) || undefined;
  if (props['fo:color']) style.textColor = props['fo:color'];
  if (props['fo:font-size']) style.fontSize = parseFloat(props['fo:font-size']) || undefined;
  if (props['fo:font-weight'] === 'bold') style.fontWeight = 'bold';
  if (props['fo:font-style'] === 'italic') style.fontStyle = 'italic';
  if (props['fo:text-decoration'] === 'line-through') style.textDecoration = 'line-through';
  if (props['line-color']) style.lineColor = props['line-color'];
  if (props['line-width']) style.lineWidth = parseFloat(props['line-width']) || undefined;
  if (props['mindflowy:max-width']) {
    const mw = parseFloat(props['mindflowy:max-width']);
    if (Number.isFinite(mw) && mw >= 80 && mw <= 1200) {
      style.maxWidth = Math.round(mw);
    }
  }
  const shape = mapShapeClass(props['shape-class']);
  if (shape) style.shape = shape;
  return Object.keys(style).length > 0 ? style : undefined;
}

export async function parseXMindZenZip(zip: JSZip, filePath?: string): Promise<Workbook> {
  const contentFile = zip.file('content.json');
  if (!contentFile) {
    throw new Error('缺少 content.json');
  }

  const contentRaw = JSON.parse(await contentFile.async('string')) as Array<Record<string, unknown>>;
  if (!Array.isArray(contentRaw) || contentRaw.length === 0) {
    throw new Error('无效的 XMind ZEN content.json');
  }

  const resources: Record<string, ResourceEntry> = {};
  const resourcePaths = Object.keys(zip.files).filter(
    (name) => name.startsWith('resources/') && !zip.files[name].dir
  );

  for (const resPath of resourcePaths) {
    const file = zip.file(resPath);
    if (!file) continue;
    const base64 = await file.async('base64');
    const mimeType = guessMimeType(resPath);
    resources[resPath] = {
      mimeType,
      dataUrl: `data:${mimeType};base64,${base64}`
    };
  }

  let embeddedCustomMarkers: CustomMarkerGroup[] = [];
  let sheetExtras: Record<
    string,
    {
      themeId?: string;
      nodeShape?: NodeShape;
      lineStyle?: LineStyle;
      rainbowBranches?: boolean;
      taperedLines?: boolean;
      layoutDensity?: LayoutDensity;
    }
  > = {};
  const metadataFile = zip.file('metadata.json');
  if (metadataFile) {
    try {
      const meta = JSON.parse(await metadataFile.async('string')) as {
        mindflowy?: {
          customMarkers?: CustomMarkerGroup[];
          sheetOptions?: Record<
            string,
            {
              themeId?: string;
              nodeShape?: NodeShape;
              lineStyle?: LineStyle;
              rainbowBranches?: boolean;
              taperedLines?: boolean;
              layoutDensity?: LayoutDensity;
            }
          >;
        };
      };
      if (meta.mindflowy?.customMarkers) {
        embeddedCustomMarkers = meta.mindflowy.customMarkers;
      }
      if (meta.mindflowy?.sheetOptions) {
        sheetExtras = meta.mindflowy.sheetOptions;
      }
    } catch {
      // Ignore malformed metadata
    }
  }

  function parseTopic(raw: Record<string, unknown>, isRoot = false): Topic {
    const id = String(raw.id || makeId('t'));
    const title = String(raw.title ?? '未命名主题');
    const structureClass = typeof raw.structureClass === 'string' ? raw.structureClass : undefined;
    const structure = structureClass ? XMIND_TO_STRUCTURE[structureClass] : undefined;
    const folded = raw.branch === 'folded' ? true : undefined;

    const markers = Array.isArray(raw.markers)
      ? raw.markers
          .map((m) => (typeof m === 'string' ? m : (m as { markerId?: string })?.markerId))
          .filter((x): x is string => Boolean(x))
      : undefined;

    const labels = Array.isArray(raw.labels)
      ? raw.labels.filter((l): l is string => typeof l === 'string')
      : undefined;

    let notes: Topic['notes'];
    const rawNotes = raw.notes as { plain?: { content?: string } | string; realHTML?: { content?: string } } | undefined;
    if (rawNotes) {
      const plain =
        typeof rawNotes.plain === 'string'
          ? rawNotes.plain
          : typeof rawNotes.plain?.content === 'string'
            ? rawNotes.plain.content
            : '';
      const html = rawNotes.realHTML?.content;
      if (plain || html) {
        notes = { plain: plain || html?.replace(/<[^>]+>/g, '') || '', html };
      }
    }

    let image: Topic['image'];
    const rawImg = raw.image as { src?: string; width?: number; height?: number; align?: Topic['image'] extends infer T ? T extends { align?: infer A } ? A : never : never } | undefined;
    if (rawImg?.src) {
      const normalized = rawImg.src.replace(/^xap:/, '');
      if (resources[normalized] || normalized.startsWith('data:')) {
        image = {
          resourceId: normalized,
          width: rawImg.width || 160,
          height: rawImg.height || 100,
          align: rawImg.align || 'top'
        };
      }
    }

    const posRaw = raw.position as { x?: number; y?: number } | undefined;
    const position =
      posRaw && typeof posRaw.x === 'number' && typeof posRaw.y === 'number'
        ? { x: posRaw.x, y: posRaw.y }
        : undefined;

    const rawChildren = (raw.children || {}) as {
      attached?: Array<Record<string, unknown>>;
      detached?: Array<Record<string, unknown>>;
      summary?: Array<Record<string, unknown>>;
      callout?: Array<Record<string, unknown>>;
    };

    let callout: Topic['callout'];
    if (Array.isArray(rawChildren.callout) && rawChildren.callout.length > 0) {
      const c0 = rawChildren.callout[0];
      const cTitle = typeof c0.title === 'string' ? c0.title : '';
      if (cTitle) {
        callout = {
          id: String(c0.id || makeId('cal')),
          title: cTitle
        };
      }
    }

    let equation: Topic['equation'];
    let task: Topic['task'];
    let comments: Topic['comments'];
    if (Array.isArray(raw.extensions)) {
      for (const ext of raw.extensions as Array<Record<string, unknown>>) {
        if (ext.provider === 'org.xmind.ui.mathjax' || ext.provider === 'mindflowy.equation') {
          const content = ext.content as { content?: string; latex?: string } | undefined;
          const latex = content?.latex || content?.content;
          if (typeof latex === 'string' && latex.trim()) {
            equation = { latex: latex.trim(), displayMode: true };
          }
        } else if (ext.provider === 'mindflowy.task' && ext.content && typeof ext.content === 'object') {
          const rawTask = ext.content as Record<string, unknown>;
          const normalizedTask: NonNullable<Topic['task']> = { ...(rawTask as NonNullable<Topic['task']>) };
          if (Array.isArray(rawTask.dependsOn)) {
            const cleanDeps = Array.from(
              new Set(
                rawTask.dependsOn.filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
              )
            );
            if (cleanDeps.length > 0) {
              normalizedTask.dependsOn = cleanDeps;
            } else {
              delete normalizedTask.dependsOn;
            }
          }
          if (typeof rawTask.isMilestone === 'boolean') {
            if (rawTask.isMilestone) {
              normalizedTask.isMilestone = true;
            } else {
              delete normalizedTask.isMilestone;
            }
          }
          task = normalizedTask;
        } else if (ext.provider === 'mindflowy.comments' && Array.isArray(ext.content)) {
          const parsedComments: TopicComment[] = [];
          for (const item of ext.content) {
            if (!item || typeof item !== 'object') continue;
            const rec = item as Record<string, unknown>;
            const content = typeof rec.content === 'string' ? rec.content : '';
            if (!content.trim()) continue;
            const cmt: TopicComment = {
              id: typeof rec.id === 'string' && rec.id ? rec.id : makeId('cmt'),
              author: typeof rec.author === 'string' && rec.author.trim() ? rec.author : 'Me',
              content,
              createdAt:
                typeof rec.createdAt === 'string' && rec.createdAt
                  ? rec.createdAt
                  : new Date().toISOString(),
              resolved: Boolean(rec.resolved)
            };
            if (typeof rec.updatedAt === 'string' && rec.updatedAt) {
              cmt.updatedAt = rec.updatedAt;
            }
            if (typeof rec.parentId === 'string' && rec.parentId) {
              cmt.parentId = rec.parentId;
            }
            if (Array.isArray(rec.mentions)) {
              const mentions = rec.mentions.filter(
                (m): m is string => typeof m === 'string' && m.trim().length > 0
              );
              if (mentions.length > 0) cmt.mentions = mentions;
            }
            parsedComments.push(cmt);
          }
          if (parsedComments.length > 0) {
            comments = parsedComments;
          }
        }
      }
    }

    const rawHref = typeof raw.href === 'string' ? raw.href : undefined;
    const isInternalTopicLink = Boolean(rawHref && rawHref.startsWith('xmind:#'));
    const topicLinkId = isInternalTopicLink ? rawHref!.slice('xmind:#'.length) : undefined;
    const href = isInternalTopicLink ? undefined : rawHref;

    const boundaries: Boundary[] = [];
    if (Array.isArray(raw.boundaries)) {
      for (const b of raw.boundaries as Array<Record<string, unknown>>) {
        const range = parseXMindRange(String(b.range || ''));
        if (range) {
          boundaries.push({
            id: String(b.id || makeId('bnd')),
            range,
            title: typeof b.title === 'string' ? b.title : undefined
          });
        }
      }
    }

    const summaries: Summary[] = [];
    if (Array.isArray(raw.summaries)) {
      for (const s of raw.summaries as Array<Record<string, unknown>>) {
        const range = parseXMindRange(String(s.range || ''));
        if (range && s.topicId) {
          summaries.push({
            id: String(s.id || makeId('sum')),
            range,
            topicId: String(s.topicId)
          });
        }
      }
    }

    return {
      id,
      title,
      structure: structure ?? (isRoot ? 'mind-map' : undefined),
      folded,
      style: parseStyleProps(raw.style as Record<string, unknown> | undefined),
      markers: markers && markers.length > 0 ? markers : undefined,
      labels: labels && labels.length > 0 ? labels : undefined,
      notes,
      href,
      topicLinkId,
      image,
      equation,
      callout,
      task,
      comments,
      position,
      boundaries: boundaries.length > 0 ? boundaries : undefined,
      summaries: summaries.length > 0 ? summaries : undefined,
      children: {
        attached: (rawChildren.attached || []).map((c) => parseTopic(c, false)),
        detached: (rawChildren.detached || []).map((d) => parseTopic(d, false)),
        summary: (rawChildren.summary || []).map((st) => parseTopic(st, false))
      }
    };
  }

  const sheets: Sheet[] = contentRaw.map((rawSheet, idx) => {
    const id = String(rawSheet.id || makeId('sheet'));
    const rootRaw = (rawSheet.rootTopic || { title: '中心主题' }) as Record<string, unknown>;
    const relsRaw = Array.isArray(rawSheet.relationships)
      ? (rawSheet.relationships as Array<Record<string, unknown>>)
      : [];

    const relationships: Relationship[] = relsRaw
      .filter((r) => r.end1Id && r.end2Id)
      .map((r) => {
        const titleObj = r.title as string | { content?: string } | undefined;
        const title = typeof titleObj === 'string' ? titleObj : titleObj?.content;
        const cps = r.controlPoints as { 0?: { x: number; y: number }; 1?: { x: number; y: number } } | undefined;
        return {
          id: String(r.id || makeId('rel')),
          end1Id: String(r.end1Id),
          end2Id: String(r.end2Id),
          title,
          controlPoint1: cps?.[0],
          controlPoint2: cps?.[1]
        };
      });

    const extra = sheetExtras[id] || {};
    const parsedDensity: LayoutDensity | undefined =
      extra.layoutDensity === 'compact' ||
      extra.layoutDensity === 'normal' ||
      extra.layoutDensity === 'relaxed'
        ? extra.layoutDensity
        : undefined;
    const validShapes: ReadonlySet<string> = new Set<NodeShape>([
      'rounded-rect',
      'capsule',
      'rect',
      'ellipse',
      'diamond',
      'underline',
      'none'
    ]);
    const parsedNodeShape: NodeShape | undefined =
      extra.nodeShape && validShapes.has(extra.nodeShape) ? extra.nodeShape : undefined;
    return {
      id,
      title: String(rawSheet.title || `画布 ${idx + 1}`),
      rootTopic: parseTopic(rootRaw, true),
      relationships,
      themeId: extra.themeId || 'sky-minimal',
      ...(parsedNodeShape ? { nodeShape: parsedNodeShape } : {}),
      ...(extra.lineStyle ? { lineStyle: extra.lineStyle } : {}),
      ...(parsedDensity ? { layoutDensity: parsedDensity } : {}),
      rainbowBranches: extra.rainbowBranches ?? true,
      taperedLines: extra.taperedLines ?? true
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
