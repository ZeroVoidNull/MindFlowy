import type { CustomMarkerDef, LayoutResult, ResourceEntry, Sheet, WatermarkConfig } from '../model/types';
import {
  sketchDiamondStrokePath,
  sketchEllipseStrokePath,
  sketchRectStrokePath,
  sketchUnderlinePath
} from '../layout/sketchPath';
import { getMarkerRenderInfo } from '../markers/markerSvg';
import { renderLatexToUnicode } from '../math/latexRenderer';
import { resolveSheetTheme } from '../themes/styleResolver';

function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface SVGExportOptions {
  transparent?: boolean;
  padding?: number;
  resources?: Record<string, ResourceEntry>;
  customMarkers?: CustomMarkerDef[];
  adaptDarkCanvas?: boolean;
  watermark?: WatermarkConfig;
}

export function exportLayoutToSVG(
  sheet: Sheet,
  layout: LayoutResult,
  options: SVGExportOptions = {}
): string {
  const padding = options.padding ?? 28;
  const theme = resolveSheetTheme(sheet, { adaptDark: options.adaptDarkCanvas });
  const bgColor = sheet.backgroundColor || theme.backgroundColor;
  const minX = layout.bounds.minX - padding;
  const minY = layout.bounds.minY - padding;
  const width = Math.ceil(layout.bounds.maxX - layout.bounds.minX + padding * 2);
  const height = Math.ceil(layout.bounds.maxY - layout.bounds.minY + padding * 2);

  const customMap = new Map<string, CustomMarkerDef>();
  for (const m of options.customMarkers || []) customMap.set(m.id, m);
  const resources = options.resources || {};

  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="${minX} ${minY} ${width} ${height}">`,
    `  <defs>`,
    `    <marker id="mf-rel-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">`,
    `      <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="${escapeXml(theme.relationshipStroke)}" />`,
    `    </marker>`,
    `    <marker id="mf-rel-dot" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto">`,
    `      <circle cx="5" cy="5" r="3.6" fill="${escapeXml(theme.relationshipStroke)}" />`,
    `    </marker>`,
    `    <marker id="mf-rel-diamond" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto">`,
    `      <polygon points="5,1 9,5 5,9 1,5" fill="${escapeXml(theme.relationshipStroke)}" />`,
    `    </marker>`,
    `    <marker id="mf-spine-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">`,
    `      <path d="M 0 1 L 10 5 L 0 9 z" fill="${escapeXml(theme.root.fill)}" />`,
    `    </marker>`,
    `    <filter id="mf-node-shadow" x="-20%" y="-25%" width="140%" height="160%">`,
    `      <feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#0f172a" flood-opacity="0.08" />`,
    `    </filter>`,
    `  </defs>`
  ];

  if (!options.transparent) {
    parts.push(
      `  <rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="${escapeXml(bgColor)}" />`
    );
  }

  // Boundaries
  for (const b of layout.boundaries) {
    parts.push(
      `  <path d="${b.path}" fill="${escapeXml(b.fill)}" stroke="${escapeXml(b.stroke)}" stroke-width="1.5" stroke-dasharray="${escapeXml(b.strokeDasharray || '6 4')}" />`
    );
    if (b.title) {
      const tw = Math.max(46, b.title.length * 11 + 16);
      parts.push(
        `  <rect x="${b.x + 12}" y="${b.y - 10}" width="${tw}" height="20" rx="10" fill="${escapeXml(b.stroke)}" />`,
        `  <text x="${b.x + 12 + tw / 2}" y="${b.y + 3.5}" text-anchor="middle" fill="#ffffff" font-size="10.5" font-weight="600" font-family="-apple-system, sans-serif">${escapeXml(b.title)}</text>`
      );
    }
  }

  // Edges
  for (const e of layout.edges) {
    if (e.isFilledTapered) {
      parts.push(`  <path d="${e.path}" fill="${escapeXml(e.color)}" fill-opacity="0.92" />`);
    } else {
      const markerAttr = e.markerEndArrow ? ' marker-end="url(#mf-spine-arrow)"' : '';
      const dashAttr = e.strokeDasharray ? ` stroke-dasharray="${escapeXml(e.strokeDasharray)}"` : '';
      parts.push(
        `  <path d="${e.path}" fill="none" stroke="${escapeXml(e.color)}" stroke-width="${e.width}" stroke-linecap="round"${dashAttr}${markerAttr} />`
      );
    }
    if (e.markerDot) {
      parts.push(
        `  <circle cx="${e.markerDot.x}" cy="${e.markerDot.y}" r="${e.markerDot.r}" fill="${escapeXml(e.markerDot.color)}" stroke="#ffffff" stroke-width="2" />`
      );
    }
  }

  // Summaries
  for (const s of layout.summaries) {
    parts.push(
      `  <path d="${s.bracePath}" fill="none" stroke="${escapeXml(s.stroke)}" stroke-width="2.2" stroke-linecap="round" />`
    );
  }

  // Relationships
  const relMarkerRef = (kind: 'none' | 'arrow' | 'dot' | 'diamond' | undefined, fallback: 'none' | 'arrow') => {
    const eff = kind ?? fallback;
    if (eff === 'none') return '';
    if (eff === 'dot') return 'url(#mf-rel-dot)';
    if (eff === 'diamond') return 'url(#mf-rel-diamond)';
    return 'url(#mf-rel-arrow)';
  };
  for (const r of layout.relationships) {
    const startRef = relMarkerRef(r.relationship.end1Arrow, 'none');
    const endRef = relMarkerRef(r.relationship.end2Arrow, 'arrow');
    const dashAttr =
      r.strokeDasharray === 'none'
        ? ''
        : ` stroke-dasharray="${escapeXml(r.strokeDasharray || '6 4')}"`;
    const startAttr = startRef ? ` marker-start="${startRef}"` : '';
    const endAttr = endRef ? ` marker-end="${endRef}"` : '';
    parts.push(
      `  <path d="${r.path}" fill="none" stroke="${escapeXml(r.stroke)}" stroke-width="${r.strokeWidth}" stroke-linecap="round"${dashAttr}${startAttr}${endAttr} />`
    );
    if (r.relationship.title) {
      const lw = Math.max(46, r.relationship.title.length * 10 + 16);
      parts.push(
        `  <rect x="${r.labelPos.x - lw / 2}" y="${r.labelPos.y - 10}" width="${lw}" height="20" rx="10" fill="${escapeXml(r.stroke)}" />`,
        `  <text x="${r.labelPos.x}" y="${r.labelPos.y + 3.5}" text-anchor="middle" fill="#ffffff" font-size="10.5" font-weight="600" font-family="-apple-system, sans-serif">${escapeXml(r.relationship.title)}</text>`
      );
    }
  }

  // Nodes
  for (const n of layout.nodes) {
    const left = n.x - n.width / 2;
    const top = n.y - n.height / 2;
    const st = n.style;
    const shadowAttr = n.depth <= 1 ? ' filter="url(#mf-node-shadow)"' : '';

    const sketchMode = Boolean(sheet.sketchMode);
    if (st.shape === 'underline') {
      if (sketchMode) {
        parts.push(
          `  <path d="${sketchUnderlinePath(left + 4, top + n.height - 1, left + n.width - 4, top + n.height - 1, n.id)}" fill="none" stroke="${escapeXml(st.stroke)}" stroke-width="${Math.max(1.5, st.strokeWidth)}" stroke-linecap="round" />`
        );
      } else {
        parts.push(
          `  <line x1="${left + 4}" y1="${top + n.height - 1}" x2="${left + n.width - 4}" y2="${top + n.height - 1}" stroke="${escapeXml(st.stroke)}" stroke-width="${Math.max(1.5, st.strokeWidth)}" />`
        );
      }
    } else if (st.shape === 'ellipse') {
      parts.push(
        `  <ellipse cx="${n.x}" cy="${n.y}" rx="${n.width / 2}" ry="${n.height / 2}" fill="${escapeXml(st.fill)}" stroke="${sketchMode ? 'none' : escapeXml(st.stroke)}" stroke-width="${st.strokeWidth}"${shadowAttr} />`
      );
      if (sketchMode) {
        parts.push(
          `  <path d="${sketchEllipseStrokePath(n.x, n.y, n.width / 2, n.height / 2, n.id)}" fill="none" stroke="${escapeXml(st.stroke)}" stroke-width="${Math.max(1.3, st.strokeWidth)}" stroke-linecap="round" />`
        );
      }
    } else if (st.shape === 'diamond') {
      const pts = `${n.x},${top} ${left + n.width},${n.y} ${n.x},${top + n.height} ${left},${n.y}`;
      parts.push(
        `  <polygon points="${pts}" fill="${escapeXml(st.fill)}" stroke="${sketchMode ? 'none' : escapeXml(st.stroke)}" stroke-width="${st.strokeWidth}"${shadowAttr} />`
      );
      if (sketchMode) {
        parts.push(
          `  <path d="${sketchDiamondStrokePath(left, top, n.width, n.height, n.id)}" fill="none" stroke="${escapeXml(st.stroke)}" stroke-width="${Math.max(1.3, st.strokeWidth)}" stroke-linecap="round" />`
        );
      }
    } else if (st.shape !== 'none') {
      const rx = st.shape === 'capsule' ? n.height / 2 : st.shape === 'rect' ? 2 : 10;
      parts.push(
        `  <rect x="${left}" y="${top}" width="${n.width}" height="${n.height}" rx="${rx}" fill="${escapeXml(st.fill)}" stroke="${sketchMode ? 'none' : escapeXml(st.stroke)}" stroke-width="${st.strokeWidth}"${shadowAttr} />`
      );
      if (sketchMode) {
        parts.push(
          `  <path d="${sketchRectStrokePath(left, top, n.width, n.height, rx, n.id)}" fill="none" stroke="${escapeXml(st.stroke)}" stroke-width="${Math.max(1.3, st.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round" />`
        );
      }
    }

    if (n.imageRect && n.topic.image) {
      const res = resources[n.topic.image.resourceId];
      if (res?.dataUrl) {
        parts.push(
          `  <image href="${escapeXml(res.dataUrl)}" x="${left + n.imageRect.x}" y="${top + n.imageRect.y}" width="${n.imageRect.w}" height="${n.imageRect.h}" preserveAspectRatio="xMidYMid slice" />`
        );
      }
    }

    let curX = left + n.textOffsetX - n.markersWidth;
    const centerY = top + n.textOffsetY + n.textHeight / 2;
    for (const mId of n.topic.markers || []) {
      const info = getMarkerRenderInfo(mId, customMap, 18);
      if (info) {
        parts.push(`  <g transform="translate(${curX}, ${centerY - 9})">${info.svg}</g>`);
        curX += info.width + 4;
      }
    }

    const textBaseY = top + n.textOffsetY + st.fontSize * 0.98;
    const textX = left + n.textOffsetX;
    n.lines.forEach((line, i) => {
      parts.push(
        `  <text x="${textX}" y="${textBaseY + i * st.fontSize * 1.36}" fill="${escapeXml(st.textColor)}" font-size="${st.fontSize}" font-weight="${st.fontWeight === 'bold' ? '700' : '500'}" font-style="${escapeXml(st.fontStyle || 'normal')}" text-decoration="${escapeXml(st.textDecoration || 'none')}" font-family="-apple-system, BlinkMacSystemFont, PingFang SC, sans-serif">${escapeXml(line)}</text>`
      );
    });

    // Note & Href Icons
    const metaStartX = textX + n.textWidth + 6;
    if (n.hasNote) {
      parts.push(
        `  <g transform="translate(${metaStartX}, ${centerY - 7})">`,
        `    <rect width="14" height="14" rx="3.5" fill="rgba(99,102,241,0.16)" />`,
        `    <path d="M3.5 4.5h7M3.5 7h7M3.5 9.5h4.5" stroke="${n.depth === 0 ? '#ffffff' : '#6366f1'}" stroke-width="1.3" stroke-linecap="round" />`,
        `  </g>`
      );
    }
    if (n.hasHref) {
      parts.push(
        `  <g transform="translate(${metaStartX + (n.hasNote ? 18 : 0)}, ${centerY - 7})">`,
        `    <rect width="14" height="14" rx="3.5" fill="rgba(14,165,233,0.18)" />`,
        `    <path d="M5 9l4-4M6 4.5h3.5V8" fill="none" stroke="${n.depth === 0 ? '#ffffff' : '#0284c7'}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />`,
        `  </g>`
      );
    }

    // Equation fallback vector text for lossless PNG/SVG rasterization
    if (n.equationRect && n.topic.equation?.latex) {
      const eqText = renderLatexToUnicode(n.topic.equation.latex);
      parts.push(
        `  <text x="${left + n.equationRect.x}" y="${top + n.equationRect.y + n.equationRect.h * 0.65}" fill="${escapeXml(st.textColor)}" font-size="${Math.max(12, st.fontSize)}" font-style="italic" font-family="Georgia, 'Times New Roman', serif">${escapeXml(eqText)}</text>`
      );
    }

    // Labels & Plugin Badges
    const labels = n.topic.labels || [];
    const pluginBadges = n.pluginBadges || [];
    if (labels.length > 0 || pluginBadges.length > 0) {
      let lx = left + st.paddingX;
      const eqExtra = n.equationRect ? n.equationRect.h + 6 : 0;
      const ly = top + n.textOffsetY + n.textHeight + eqExtra + 4;
      for (const lb of labels) {
        const lw = lb.length * 9.5 + 12;
        const labelBg =
          n.depth === 0
            ? 'rgba(255,255,255,0.22)'
            : theme.isDarkCanvas
              ? 'rgba(129,140,248,0.22)'
              : 'rgba(99,102,241,0.12)';
        const labelFg =
          n.depth === 0 ? '#ffffff' : theme.isDarkCanvas ? '#c7d2fe' : '#4f46e5';
        parts.push(
          `  <rect x="${lx}" y="${ly}" width="${lw}" height="16" rx="5" fill="${labelBg}" />`,
          `  <text x="${lx + lw / 2}" y="${ly + 11.2}" text-anchor="middle" fill="${labelFg}" font-size="10" font-weight="600" font-family="-apple-system, sans-serif">${escapeXml(lb)}</text>`
        );
        lx += lw + 4;
      }
      for (const pb of pluginBadges) {
        const lw = pb.text.length * 9 + 12;
        parts.push(
          `  <rect x="${lx}" y="${ly}" width="${lw}" height="16" rx="5" fill="${escapeXml(pb.bgColor)}" />`,
          `  <text x="${lx + lw / 2}" y="${ly + 11.2}" text-anchor="middle" fill="${escapeXml(pb.textColor)}" font-size="10" font-weight="600" font-family="-apple-system, sans-serif">${escapeXml(pb.text)}</text>`
        );
        lx += lw + 4;
      }
    }

    // Folded Count Badge
    if (n.topic.folded && n.foldedCount > 0 && n.depth > 0) {
      const foldX =
        n.effectiveStructure === 'org-down' || n.effectiveStructure === 'org-up'
          ? n.x
          : n.x + (n.side >= 0 ? 1 : -1) * (n.width / 2 + 9);
      const foldY =
        n.effectiveStructure === 'org-down'
          ? n.y + n.height / 2 + 9
          : n.effectiveStructure === 'org-up'
            ? n.y - n.height / 2 - 9
            : n.y;
      parts.push(
        `  <circle cx="${foldX}" cy="${foldY}" r="8" fill="${escapeXml(st.branchColor)}" stroke="${escapeXml(st.branchColor)}" stroke-width="1.6" />`,
        `  <text x="${foldX}" y="${foldY + 3.2}" text-anchor="middle" fill="#ffffff" font-size="9.5" font-weight="700" font-family="-apple-system, sans-serif">${n.foldedCount}</text>`
      );
    }
  }

  // Callouts
  for (const c of layout.callouts || []) {
    parts.push(
      `  <path d="${c.path}" fill="${escapeXml(c.fill)}" stroke="${escapeXml(c.stroke)}" stroke-width="1.4" />`
    );
    const fontSize = 12;
    const lineHeight = fontSize * 1.32;
    const startY = c.y - (c.lines.length * lineHeight) / 2 + fontSize * 0.92;
    c.lines.forEach((ln, idx) => {
      parts.push(
        `  <text x="${c.x}" y="${startY + idx * lineHeight}" text-anchor="middle" fill="${escapeXml(c.textColor)}" font-size="${fontSize}" font-weight="600" font-family="-apple-system, BlinkMacSystemFont, PingFang SC, sans-serif">${escapeXml(ln)}</text>`
      );
    });
  }

  // Optional tiled diagonal watermark
  if (options.watermark?.enabled && options.watermark.text.trim()) {
    const wmText = options.watermark.text.trim();
    const wmOpacity = Math.max(0.03, Math.min(0.45, options.watermark.opacity ?? 0.12));
    const wmAngle = options.watermark.angle ?? -28;
    const wmSize = Math.max(12, Math.min(40, options.watermark.fontSize ?? 18));
    const wmColor = options.watermark.color || (theme.isDarkCanvas ? '#ffffff' : '#0f172a');
    const tileW = Math.max(220, wmText.length * wmSize * 1.15 + 80);
    const tileH = Math.max(140, wmSize * 7);
    parts.push(
      `  <defs>`,
      `    <pattern id="mf-watermark-pattern" width="${tileW}" height="${tileH}" patternUnits="userSpaceOnUse" patternTransform="rotate(${wmAngle})">`,
      `      <text x="${tileW / 2}" y="${tileH / 2}" text-anchor="middle" fill="${escapeXml(wmColor)}" fill-opacity="${wmOpacity}" font-size="${wmSize}" font-weight="600" font-family="-apple-system, BlinkMacSystemFont, PingFang SC, sans-serif">${escapeXml(wmText)}</text>`,
      `    </pattern>`,
      `  </defs>`,
      `  <rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="url(#mf-watermark-pattern)" pointer-events="none" />`
    );
  }

  parts.push('</svg>');
  return parts.join('\n');
}

export async function exportSVGToPNGBlob(
  svgString: string,
  scale = 2
): Promise<Blob> {
  if (typeof document === 'undefined') {
    throw new Error('PNG 光栅化需要在浏览器或桌面渲染环境下执行');
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgString, 'image/svg+xml');
  const svgEl = doc.documentElement;
  const width = Number(svgEl.getAttribute('width')) || 800;
  const height = Number(svgEl.getAttribute('height')) || 600;

  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('SVG 转 PNG 图像加载失败'));
      i.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D 上下文不可用');
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('生成 PNG Blob 失败'))), 'image/png');
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function exportSVGToPNGBytes(
  svgString: string,
  scale = 2
): Promise<Uint8Array> {
  const pngBlob = await exportSVGToPNGBlob(svgString, scale);
  return new Uint8Array(await pngBlob.arrayBuffer());
}

export async function copyLayoutAsPNGToClipboard(
  sheet: Sheet,
  layout: LayoutResult,
  options: SVGExportOptions = {}
): Promise<void> {
  const svg = exportLayoutToSVG(sheet, layout, options);
  const pngBlob = await exportSVGToPNGBlob(svg, 2);
  if (typeof navigator !== 'undefined' && navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
  } else {
    throw new Error('当前环境不支持直接写入图片剪贴板，请使用导出 PNG');
  }
}
