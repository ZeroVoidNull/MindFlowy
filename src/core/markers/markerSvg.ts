import {
  getLocalizedMarkerBadgeLabel,
  getLocalizedMarkerName
} from '../i18n/markerLocale';
import type { LocaleId } from '../i18n/types';
import type { CustomMarkerDef } from '../model/types';
import { BUILTIN_MARKER_MAP, renderBuiltinMarkerSvg } from './builtins';

function escapeXml(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function estimateBadgeUnits(text: string): number {
  let units = 0;
  for (const ch of text) {
    units += /[\u0020-\u007E]/.test(ch) ? 0.62 : 1;
  }
  return units;
}

export function sanitizeSvgContent(rawSvg: string): string {
  return rawSvg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
    .trim();
}

export const BADGE_ICONS: Record<string, string> = {
  star: '<path d="M9 2.5l2 4.2 4.6.6-3.3 3.2.8 4.6L9 13l-4.1 2.1.8-4.6L2.4 7.3 7 6.7z" fill="currentColor"/>',
  check: '<path d="M4.5 9.2l3 3 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  bolt: '<path d="M10 2L4.5 10H9l-1 6 5.5-8H9z" fill="currentColor"/>',
  flame: '<path d="M9.5 2.5c.3 2.3-1.8 3.6-1.8 5.4 0 1 .7 1.6 1.5 1.6 1.1 0 1.8-1 1.6-2.4 1.8 1.2 2.7 3 2.7 4.7a4.5 4.5 0 1 1-9 0c0-2.8 2.2-5.7 5-9.3z" fill="currentColor"/>',
  shield: '<path d="M9 2.2l5.2 2v4.3c0 3.3-2.2 6.1-5.2 7.2-3-1.1-5.2-3.9-5.2-7.2V4.2z" fill="none" stroke="currentColor" stroke-width="1.7"/>',
  bug: '<circle cx="9" cy="10" r="3.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M9 4.5v2M5.5 6.5l1.5 1M12.5 6.5l-1.5 1M4.2 10h1.5M12.3 10h1.5M5 13.5l1.4-1M13 13.5l-1.4-1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  clock: '<circle cx="9" cy="9" r="6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M9 5.5V9l2.4 1.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  tag: '<path d="M3.5 9.2V4.5a1 1 0 0 1 1-1h4.7l5.3 5.3a1 1 0 0 1 0 1.4l-4.3 4.3a1 1 0 0 1-1.4 0z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="6.5" cy="6.5" r="1" fill="currentColor"/>'
};

export function renderCustomMarkerSvg(
  def: CustomMarkerDef,
  height = 18,
  locale?: LocaleId
): { svg: string; width: number } {
  if (def.kind === 'image' && def.dataUrl) {
    return {
      width: height,
      svg: `<svg width="${height}" height="${height}" viewBox="0 0 ${height} ${height}"><image href="${escapeXml(def.dataUrl)}" width="${height}" height="${height}" preserveAspectRatio="xMidYMid meet"/></svg>`
    };
  }

  if (def.kind === 'svg' && def.svgContent) {
    const safe = sanitizeSvgContent(def.svgContent);
    if (safe.startsWith('<svg')) {
      return { width: height, svg: safe };
    }
    return {
      width: height,
      svg: `<svg width="${height}" height="${height}" viewBox="0 0 24 24">${safe}</svg>`
    };
  }

  const b = def.badge || {
    shape: 'rounded',
    bgColor: '#4f46e5',
    textColor: '#ffffff',
    label: '★'
  };
  const label = b.iconName
    ? ''
    : getLocalizedMarkerBadgeLabel(def.id, b.label || '', locale);
  const labelChars = Array.from(label);
  const units = estimateBadgeUnits(label);
  const scale = height / 18;
  const width =
    (b.shape === 'pill' || b.shape === 'rounded') && labelChars.length > 1
      ? Math.max(
          b.shape === 'pill' ? Math.round(height + 8 * scale) : height,
          Math.ceil((units * 8.8 + (b.shape === 'pill' ? 11 : 8)) * scale)
        )
      : height;

  const bg = b.bgColor || '#4f46e5';
  const fg = b.textColor || '#ffffff';
  const strokeAttr = b.borderColor ? ` stroke="${escapeXml(b.borderColor)}" stroke-width="1.2"` : '';

  let shapeEl = '';
  if (b.shape === 'circle') {
    shapeEl = `<circle cx="${width / 2}" cy="${height / 2}" r="${height / 2 - 0.8}" fill="${escapeXml(bg)}"${strokeAttr}/>`;
  } else if (b.shape === 'diamond') {
    shapeEl = `<polygon points="${width / 2},0.8 ${width - 0.8},${height / 2} ${width / 2},${height - 0.8} 0.8,${height / 2}" fill="${escapeXml(bg)}"${strokeAttr}/>`;
  } else if (b.shape === 'hexagon') {
    const cx = width / 2;
    const cy = height / 2;
    const r = height / 2 - 0.8;
    const pts = Array.from({ length: 6 }, (_, i) => {
      const a = (Math.PI / 3) * i - Math.PI / 6;
      return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
    }).join(' ');
    shapeEl = `<polygon points="${pts}" fill="${escapeXml(bg)}"${strokeAttr}/>`;
  } else if (b.shape === 'flag') {
    shapeEl = `<path d="M2.2 1.5h13.3l-2.4 4.8 2.4 4.8H2.2V16.8" fill="${escapeXml(bg)}" stroke="${escapeXml(b.borderColor || bg)}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  } else if (b.shape === 'pill') {
    shapeEl = `<rect x="0.6" y="0.6" width="${width - 1.2}" height="${height - 1.2}" rx="${(height - 1.2) / 2}" fill="${escapeXml(bg)}"${strokeAttr}/>`;
  } else {
    shapeEl = `<rect x="0.6" y="0.6" width="${width - 1.2}" height="${height - 1.2}" rx="4.5" fill="${escapeXml(bg)}"${strokeAttr}/>`;
  }

  let contentEl = '';
  if (b.iconName && BADGE_ICONS[b.iconName]) {
    contentEl = `<g style="color:${escapeXml(fg)}">${BADGE_ICONS[b.iconName]}</g>`;
  } else {
    const baseFs =
      b.shape === 'pill' || b.shape === 'rounded'
        ? labelChars.length > 2
          ? 8.5
          : labelChars.length === 2
            ? 9.2
            : 10.5
        : units > 1.5
          ? 7.5
          : labelChars.length >= 2
            ? 8.4
            : 10.5;
    const fs = Number((baseFs * scale).toFixed(2));
    const tx = b.shape === 'flag' ? 7.6 * scale : width / 2;
    const ty = b.shape === 'flag' ? 9.4 * scale : height / 2 + fs * 0.36;
    contentEl = `<text x="${tx}" y="${ty}" text-anchor="middle" fill="${escapeXml(fg)}" font-size="${fs}" font-weight="700" font-family="-apple-system, BlinkMacSystemFont, PingFang SC, sans-serif">${escapeXml(label || '?')}</text>`;
  }

  return {
    width,
    svg: `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${shapeEl}${contentEl}</svg>`
  };
}

export function getMarkerRenderInfo(
  markerId: string,
  customMap: Map<string, CustomMarkerDef>,
  height = 18,
  locale?: LocaleId
): { svg: string; width: number; name: string } | null {
  const builtin = BUILTIN_MARKER_MAP.get(markerId);
  if (builtin) {
    const rendered = renderBuiltinMarkerSvg(builtin, locale, height);
    return {
      svg: rendered.svg,
      width: rendered.width,
      name: getLocalizedMarkerName(markerId, builtin.name, locale)
    };
  }
  const custom = customMap.get(markerId);
  if (custom) {
    const rendered = renderCustomMarkerSvg(custom, height, locale);
    return {
      svg: rendered.svg,
      width: rendered.width,
      name: getLocalizedMarkerName(markerId, custom.name, locale)
    };
  }
  return null;
}
