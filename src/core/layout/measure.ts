import type {
  CustomMarkerDef,
  ResolvedNodeStyle,
  ResolvedTaskInfo,
  Sheet,
  StructureType,
  Topic
} from '../model/types';
import { getMarkerRenderInfo } from '../markers/markerSvg';
import { estimateLatexBox } from '../math/latexRenderer';
import { resolveTopicStyle } from '../themes/styleResolver';

export interface PluginBadgeProvider {
  (topic: Topic): { text: string; bgColor: string; textColor?: string } | null;
}

export interface MeasuredTopicBox {
  id: string;
  topic: Topic;
  depth: number;
  branchIndex: number;
  isSummary: boolean;
  isDetached: boolean;
  effectiveStructure: StructureType;
  style: ResolvedNodeStyle;
  lines: string[];
  textWidth: number;
  textHeight: number;
  markersWidth: number;
  imageRect: { x: number; y: number; w: number; h: number } | null;
  equationRect: { x: number; y: number; w: number; h: number } | null;
  numberPrefix?: string;
  textOffsetX: number;
  textOffsetY: number;
  labelsHeight: number;
  hasNote: boolean;
  hasHref: boolean;
  hasTopicLink: boolean;
  attachmentCount: number;
  commentCount: number;
  taskInfo?: ResolvedTaskInfo;
  taskBarHeight: number;
  foldedCount: number;
  pluginBadges: Array<{ text: string; bgColor: string; textColor: string }>;
  width: number;
  height: number;
}

let cachedCtx: CanvasRenderingContext2D | null = null;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (cachedCtx) return cachedCtx;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    cachedCtx = canvas.getContext('2d');
    return cachedCtx;
  }
  return null;
}

export function estimateTextWidth(text: string, fontSize: number, fontWeight: 'normal' | 'bold'): number {
  const ctx = getMeasureContext();
  if (ctx) {
    ctx.font = `${fontWeight === 'bold' ? '700' : '500'} ${fontSize}px -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Microsoft YaHei", sans-serif`;
    return ctx.measureText(text).width;
  }
  let width = 0;
  const boldFactor = fontWeight === 'bold' ? 1.06 : 1;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code > 0x2e80) {
      width += fontSize * 1.02 * boldFactor;
    } else if (ch === ' ') {
      width += fontSize * 0.3;
    } else if (/[A-ZWM@]/.test(ch)) {
      width += fontSize * 0.72 * boldFactor;
    } else if (/[ijlI1!.,|:]/.test(ch)) {
      width += fontSize * 0.34 * boldFactor;
    } else {
      width += fontSize * 0.56 * boldFactor;
    }
  }
  return width;
}

export const DEFAULT_NODE_MAX_WIDTH = 220;
export const MIN_NODE_MAX_WIDTH = 120;
export const MAX_NODE_MAX_WIDTH = 640;

export function clampNodeMaxWidth(raw?: number): number {
  if (raw === undefined || !Number.isFinite(raw)) return DEFAULT_NODE_MAX_WIDTH;
  return Math.round(Math.max(MIN_NODE_MAX_WIDTH, Math.min(MAX_NODE_MAX_WIDTH, raw)));
}

export function wrapTextLines(
  text: string,
  fontSize: number,
  fontWeight: 'normal' | 'bold',
  maxWidth = DEFAULT_NODE_MAX_WIDTH
): { lines: string[]; textWidth: number; textHeight: number } {
  const raw = text || '未命名主题';
  const paragraphs = raw.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const ch of para) {
      const candidate = current + ch;
      if (estimateTextWidth(candidate, fontSize, fontWeight) > maxWidth && current.length > 0) {
        // Prefer breaking at spaces for ASCII words
        const lastSpace = current.lastIndexOf(' ');
        if (lastSpace > current.length * 0.45 && /[a-zA-Z0-9]/.test(ch)) {
          lines.push(current.slice(0, lastSpace));
          current = current.slice(lastSpace + 1) + ch;
        } else {
          lines.push(current);
          current = ch;
        }
      } else {
        current = candidate;
      }
    }
    if (current || lines.length === 0) {
      lines.push(current);
    }
  }

  let maxLineW = 0;
  for (const line of lines) {
    maxLineW = Math.max(maxLineW, estimateTextWidth(line, fontSize, fontWeight));
  }
  const lineHeight = fontSize * 1.36;
  return {
    lines,
    textWidth: Math.max(24, Math.ceil(maxLineW)),
    textHeight: Math.ceil(lines.length * lineHeight)
  };
}

export function countHiddenDescendants(topic: Topic): number {
  let count = 0;
  for (const c of topic.children?.attached || []) {
    count += 1 + countHiddenDescendants(c);
  }
  for (const s of topic.children?.summary || []) {
    count += 1 + countHiddenDescendants(s);
  }
  return count;
}

export function measureTopicBox(
  topic: Topic,
  depth: number,
  branchIndex: number,
  sheet: Sheet,
  effectiveStructure: StructureType,
  opts: {
    isDetached?: boolean;
    isSummary?: boolean;
    adaptDarkCanvas?: boolean;
    customMarkerMap: Map<string, CustomMarkerDef>;
    badgeProviders?: PluginBadgeProvider[];
    numberPrefix?: string;
    taskInfo?: ResolvedTaskInfo;
  }
): MeasuredTopicBox {
  const style = resolveTopicStyle(topic, depth, branchIndex, sheet, {
    isDetached: opts.isDetached,
    isSummary: opts.isSummary,
    adaptDark: opts.adaptDarkCanvas
  });

  const numberPrefix = opts.numberPrefix;
  const displayTitle = numberPrefix ? `${numberPrefix} ${topic.title}` : topic.title;
  const effectiveMaxWidth = clampNodeMaxWidth(style.maxWidth);
  const { lines, textWidth, textHeight } = wrapTextLines(
    displayTitle,
    style.fontSize,
    style.fontWeight,
    effectiveMaxWidth
  );

  const markerIds = topic.markers || [];
  let markersWidth = 0;
  if (markerIds.length > 0) {
    for (let i = 0; i < markerIds.length; i++) {
      const info = getMarkerRenderInfo(markerIds[i], opts.customMarkerMap, 18);
      markersWidth += info ? info.width : 18;
      if (i > 0) markersWidth += 4;
    }
    markersWidth += 7;
  }

  const hasNote = Boolean(
    (topic.notes?.plain && topic.notes.plain.trim().length > 0) ||
      (topic.notes?.markdown && topic.notes.markdown.trim().length > 0)
  );
  const hasHref = Boolean(topic.href && topic.href.trim().length > 0);
  const hasTopicLink = Boolean(topic.topicLinkId && topic.topicLinkId.trim().length > 0);
  const attachmentCount = topic.attachments?.length || 0;
  const commentIds = new Set((topic.comments || []).map((c) => c.id));
  const commentCount = (topic.comments || []).filter(
    (c) => (!c.parentId || !commentIds.has(c.parentId)) && !c.resolved
  ).length;
  const metaIconsWidth =
    (hasNote ? 18 : 0) +
    (hasHref ? 18 : 0) +
    (hasTopicLink ? 18 : 0) +
    (attachmentCount > 0 ? 22 : 0) +
    (commentCount > 0 ? 22 : 0);

  const pluginBadges: Array<{ text: string; bgColor: string; textColor: string }> = [];
  for (const prov of opts.badgeProviders || []) {
    try {
      const res = prov(topic);
      if (res) {
        pluginBadges.push({
          text: res.text,
          bgColor: res.bgColor,
          textColor: res.textColor || '#ffffff'
        });
      }
    } catch {
      // Ignore failing plugin decorator
    }
  }

  const labels = topic.labels || [];
  let labelsWidth = 0;
  if (labels.length > 0 || pluginBadges.length > 0) {
    for (const lb of labels) {
      labelsWidth += estimateTextWidth(lb, 10, 'bold') + 14;
    }
    for (const pb of pluginBadges) {
      labelsWidth += estimateTextWidth(pb.text, 10, 'bold') + 14;
    }
    labelsWidth += Math.max(0, labels.length + pluginBadges.length - 1) * 4;
  }
  const labelsHeight = labels.length > 0 || pluginBadges.length > 0 ? 21 : 0;

  const inlineRowWidth = markersWidth + textWidth + metaIconsWidth;
  const img = topic.image;
  const eqSize =
    topic.equation?.latex && topic.equation.latex.trim()
      ? estimateLatexBox(topic.equation.latex, style.fontSize)
      : null;
  const eqBlockH = eqSize ? eqSize.height + 6 : 0;
  const taskInfo = opts.taskInfo;
  const taskBarHeight = taskInfo ? 20 : 0;
  const taskMinW = taskInfo ? 116 : 0;

  let imageRect: { x: number; y: number; w: number; h: number } | null = null;
  let equationRect: { x: number; y: number; w: number; h: number } | null = null;
  let textOffsetX = style.paddingX + markersWidth;
  let textOffsetY = style.paddingY;

  let contentWidth = Math.max(inlineRowWidth, labelsWidth, eqSize ? eqSize.width : 0, taskMinW);
  let contentHeight = textHeight + eqBlockH + labelsHeight + taskBarHeight;

  if (img && img.width > 0 && img.height > 0) {
    const imgGap = 8;
    const align = img.align || 'top';
    if (align === 'top') {
      contentWidth = Math.max(contentWidth, img.width);
      contentHeight = img.height + imgGap + textHeight + eqBlockH + labelsHeight + taskBarHeight;
      imageRect = { x: style.paddingX, y: style.paddingY, w: img.width, h: img.height };
      textOffsetY = style.paddingY + img.height + imgGap;
    } else if (align === 'bottom') {
      contentWidth = Math.max(contentWidth, img.width);
      contentHeight = textHeight + eqBlockH + labelsHeight + taskBarHeight + imgGap + img.height;
      imageRect = {
        x: style.paddingX,
        y: style.paddingY + textHeight + eqBlockH + labelsHeight + taskBarHeight + imgGap,
        w: img.width,
        h: img.height
      };
    } else if (align === 'left') {
      contentWidth = Math.max(img.width + imgGap + Math.max(inlineRowWidth, eqSize ? eqSize.width : 0, taskMinW), labelsWidth);
      contentHeight = Math.max(img.height, textHeight + eqBlockH + labelsHeight + taskBarHeight);
      imageRect = { x: style.paddingX, y: style.paddingY, w: img.width, h: img.height };
      textOffsetX = style.paddingX + img.width + imgGap + markersWidth;
    } else {
      contentWidth = Math.max(Math.max(inlineRowWidth, eqSize ? eqSize.width : 0, taskMinW) + imgGap + img.width, labelsWidth);
      contentHeight = Math.max(img.height, textHeight + eqBlockH + labelsHeight + taskBarHeight);
      imageRect = {
        x: style.paddingX + Math.max(inlineRowWidth, eqSize ? eqSize.width : 0, taskMinW) + imgGap,
        y: style.paddingY,
        w: img.width,
        h: img.height
      };
    }
  }

  if (eqSize) {
    equationRect = {
      x: style.paddingX + (img && (img.align || 'top') === 'left' ? img.width + 8 : 0),
      y: textOffsetY + textHeight + 5,
      w: eqSize.width,
      h: eqSize.height
    };
  }

  let width = Math.ceil(contentWidth + style.paddingX * 2);
  let height = Math.ceil(contentHeight + style.paddingY * 2);

  if (style.shape === 'diamond') {
    width = Math.ceil(width * 1.28);
    height = Math.ceil(height * 1.32);
    textOffsetX += (width - (contentWidth + style.paddingX * 2)) / 2;
    textOffsetY += (height - (contentHeight + style.paddingY * 2)) / 2;
  }

  return {
    id: topic.id,
    topic,
    depth,
    branchIndex,
    isSummary: Boolean(opts.isSummary),
    isDetached: Boolean(opts.isDetached),
    effectiveStructure,
    style,
    lines,
    textWidth,
    textHeight,
    markersWidth,
    imageRect,
    equationRect,
    numberPrefix,
    textOffsetX,
    textOffsetY,
    labelsHeight,
    hasNote,
    hasHref,
    hasTopicLink,
    attachmentCount,
    commentCount,
    taskInfo,
    taskBarHeight,
    foldedCount: topic.folded ? countHiddenDescendants(topic) : 0,
    pluginBadges,
    width,
    height
  };
}
