import JSZip from 'jszip';
import type { CustomMarkerGroup, Topic, Workbook } from '../model/types';
import { walkTopics } from '../model/treeUtils';
import { BUILTIN_MARKER_MAP } from '../markers/builtins';
import { STRUCTURE_TO_XMIND } from './xmindZenParser';

function dataUrlToBase64(dataUrl: string): string {
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

export async function exportToXMind(
  workbook: Workbook,
  availableCustomGroups: CustomMarkerGroup[] = []
): Promise<Uint8Array> {
  const zip = new JSZip();
  const manifestEntries: Record<string, Record<string, unknown>> = {};

  // Package image resources
  for (const [resKey, resVal] of Object.entries(workbook.resources || {})) {
    const cleanPath = resKey.startsWith('resources/') ? resKey : `resources/${resKey}`;
    zip.file(cleanPath, dataUrlToBase64(resVal.dataUrl), { base64: true });
    manifestEntries[cleanPath] = {};
  }

  // Collect custom markers referenced by topics
  const usedIds = new Set<string>();
  for (const s of workbook.sheets) {
    walkTopics(s.rootTopic, (t) => {
      for (const m of t.markers || []) {
        if (!BUILTIN_MARKER_MAP.has(m)) usedIds.add(m);
      }
    });
  }

  const embeddedGroupMap = new Map<string, CustomMarkerGroup>();
  const absorbGroups = (groups: CustomMarkerGroup[]) => {
    for (const g of groups) {
      const matched = g.markers.filter((m) => usedIds.has(m.id));
      if (matched.length === 0) continue;
      const existing = embeddedGroupMap.get(g.id);
      if (!existing) {
        embeddedGroupMap.set(g.id, { ...g, markers: [...matched] });
      } else {
        const mIds = new Set(existing.markers.map((x) => x.id));
        for (const m of matched) {
          if (!mIds.has(m.id)) existing.markers.push(m);
        }
      }
    }
  };
  absorbGroups(workbook.embeddedCustomMarkers || []);
  absorbGroups(availableCustomGroups);

  const customMarkers = Array.from(embeddedGroupMap.values());
  for (const grp of customMarkers) {
    for (const m of grp.markers) {
      if (m.kind === 'svg' && m.svgContent) {
        const p = `resources/markers/${m.id.replace(/[^a-zA-Z0-9_-]/g, '_')}.svg`;
        zip.file(p, m.svgContent);
        manifestEntries[p] = {};
      } else if (m.kind === 'image' && m.dataUrl) {
        const p = `resources/markers/${m.id.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;
        zip.file(p, dataUrlToBase64(m.dataUrl), { base64: true });
        manifestEntries[p] = {};
      }
    }
  }

  function serializeTopic(topic: Topic): Record<string, unknown> {
    const out: Record<string, unknown> = {
      id: topic.id,
      title: topic.title
    };
    if (topic.structure) {
      out.structureClass = STRUCTURE_TO_XMIND[topic.structure] || 'org.xmind.ui.map.unbalanced';
    }
    if (topic.folded) out.branch = 'folded';
    if (topic.href) out.href = topic.href;
    else if (topic.topicLinkId) out.href = `xmind:#${topic.topicLinkId}`;
    if (topic.position) out.position = topic.position;
    if (topic.labels && topic.labels.length > 0) out.labels = topic.labels;
    if (topic.markers && topic.markers.length > 0) {
      out.markers = topic.markers.map((markerId) => ({ markerId }));
    }
    if (topic.notes?.plain || topic.notes?.html) {
      out.notes = {
        plain: { content: topic.notes.plain },
        ...(topic.notes.html ? { realHTML: { content: topic.notes.html } } : {})
      };
    }
    if (topic.image) {
      const cleanPath = topic.image.resourceId.startsWith('resources/')
        ? topic.image.resourceId
        : `resources/${topic.image.resourceId}`;
      out.image = {
        src: `xap:${cleanPath}`,
        width: topic.image.width,
        height: topic.image.height,
        align: topic.image.align || 'top'
      };
    }
    if (topic.style) {
      const props: Record<string, string> = {};
      if (topic.style.fill) props['svg:fill'] = topic.style.fill;
      if (topic.style.stroke) props['border-line-color'] = topic.style.stroke;
      if (topic.style.strokeWidth !== undefined) props['border-line-width'] = `${topic.style.strokeWidth}pt`;
      if (topic.style.textColor) props['fo:color'] = topic.style.textColor;
      if (topic.style.fontSize !== undefined) props['fo:font-size'] = `${topic.style.fontSize}pt`;
      if (topic.style.fontWeight) props['fo:font-weight'] = topic.style.fontWeight;
      if (topic.style.fontStyle) props['fo:font-style'] = topic.style.fontStyle;
      if (topic.style.lineColor) props['line-color'] = topic.style.lineColor;
      if (topic.style.maxWidth !== undefined && Number.isFinite(topic.style.maxWidth)) {
        props['mindflowy:max-width'] = `${Math.round(topic.style.maxWidth)}px`;
      }
      if (topic.style.shape) {
        const sMap: Record<string, string> = {
          'rounded-rect': 'org.xmind.topicShape.roundedRect',
          rect: 'org.xmind.topicShape.rect',
          capsule: 'org.xmind.topicShape.capsule',
          ellipse: 'org.xmind.topicShape.ellipse',
          diamond: 'org.xmind.topicShape.diamond',
          underline: 'org.xmind.topicShape.underline',
          none: 'org.xmind.topicShape.none'
        };
        props['shape-class'] = sMap[topic.style.shape] || 'org.xmind.topicShape.roundedRect';
      }
      if (Object.keys(props).length > 0) {
        out.style = { properties: props };
      }
    }
    if (topic.boundaries && topic.boundaries.length > 0) {
      out.boundaries = topic.boundaries.map((b) => ({
        id: b.id,
        range: `(${b.range[0]},${b.range[1]})`,
        ...(b.title ? { title: b.title } : {})
      }));
    }
    if (topic.summaries && topic.summaries.length > 0) {
      out.summaries = topic.summaries.map((s) => ({
        id: s.id,
        range: `(${s.range[0]},${s.range[1]})`,
        topicId: s.topicId
      }));
    }

    const extensions: Array<Record<string, unknown>> = [];
    if (topic.equation?.latex) {
      extensions.push({
        provider: 'org.xmind.ui.mathjax',
        content: { content: topic.equation.latex }
      });
    }
    if (topic.task) {
      extensions.push({
        provider: 'mindflowy.task',
        content: topic.task
      });
    }
    if (topic.comments && topic.comments.length > 0) {
      extensions.push({
        provider: 'mindflowy.comments',
        content: topic.comments
      });
    }
    if (extensions.length > 0) {
      out.extensions = extensions;
    }

    const childrenObj: Record<string, unknown> = {};
    if (topic.children?.attached?.length) {
      childrenObj.attached = topic.children.attached.map(serializeTopic);
    }
    if (topic.children?.detached?.length) {
      childrenObj.detached = topic.children.detached.map(serializeTopic);
    }
    if (topic.children?.summary?.length) {
      childrenObj.summary = topic.children.summary.map(serializeTopic);
    }
    if (topic.callout?.title) {
      childrenObj.callout = [{ id: topic.callout.id, title: topic.callout.title }];
    }
    if (Object.keys(childrenObj).length > 0) {
      out.children = childrenObj;
    }
    return out;
  }

  const sheetOptions: Record<string, unknown> = {};
  const contentJson = workbook.sheets.map((sheet) => {
    sheetOptions[sheet.id] = {
      themeId: sheet.themeId,
      nodeShape: sheet.nodeShape,
      lineStyle: sheet.lineStyle,
      rainbowBranches: sheet.rainbowBranches,
      taperedLines: sheet.taperedLines,
      sketchMode: sheet.sketchMode,
      autoNumbering: sheet.autoNumbering,
      layoutDensity: sheet.layoutDensity
    };
    return {
      id: sheet.id,
      class: 'sheet',
      title: sheet.title,
      rootTopic: serializeTopic(sheet.rootTopic),
      relationships: (sheet.relationships || []).map((rel) => ({
        id: rel.id,
        class: 'relationship',
        end1Id: rel.end1Id,
        end2Id: rel.end2Id,
        ...(rel.title ? { title: rel.title } : {}),
        ...(rel.controlPoint1 || rel.controlPoint2
          ? {
              controlPoints: {
                ...(rel.controlPoint1 ? { 0: rel.controlPoint1 } : {}),
                ...(rel.controlPoint2 ? { 1: rel.controlPoint2 } : {})
              }
            }
          : {})
      }))
    };
  });

  const metadataJson = {
    creator: { name: 'MindFlowy', version: '1.0.0' },
    mindflowy: {
      version: 1,
      customMarkers,
      sheetOptions
    }
  };

  manifestEntries['content.json'] = {};
  manifestEntries['metadata.json'] = {};

  const manifestJson = {
    'file-entries': manifestEntries
  };

  zip.file('content.json', JSON.stringify(contentJson, null, 2));
  zip.file('metadata.json', JSON.stringify(metadataJson, null, 2));
  zip.file('manifest.json', JSON.stringify(manifestJson, null, 2));

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
