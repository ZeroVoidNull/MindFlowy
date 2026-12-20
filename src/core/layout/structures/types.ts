import type {
  CustomMarkerDef,
  LayoutBoundary,
  LayoutDensity,
  LayoutEdge,
  LayoutNode,
  LayoutSummary,
  Sheet,
  StructureType,
  Topic
} from '../../model/types';
import type { MeasuredTopicBox, PluginBadgeProvider } from '../measure';

export interface LayoutBuildContext {
  sheet: Sheet;
  customMarkerMap: Map<string, CustomMarkerDef>;
  badgeProviders: PluginBadgeProvider[];
  measureBox: (
    topic: Topic,
    depth: number,
    branchIndex: number,
    effectiveStructure: StructureType,
    opts?: { isDetached?: boolean; isSummary?: boolean }
  ) => MeasuredTopicBox;
  measureSubtree: (
    topic: Topic,
    depth: number,
    branchIndex: number,
    inheritedStructure: StructureType,
    preferredHorizDir: -1 | 1,
    opts?: { isDetached?: boolean; isSummary?: boolean }
  ) => SubtreeLayout;
}

export interface LayoutCommitContext {
  sheet: Sheet;
  adaptDarkCanvas?: boolean;
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  boundaries: LayoutBoundary[];
  summaries: LayoutSummary[];
  nodeMap: Record<string, LayoutNode>;
}

export interface DensityFactors {
  hScale: number;
  vScale: number;
}

export const LAYOUT_DENSITY_FACTORS: Record<LayoutDensity, DensityFactors> = {
  compact: { hScale: 0.72, vScale: 0.68 },
  normal: { hScale: 1, vScale: 1 },
  relaxed: { hScale: 1.32, vScale: 1.36 }
};

export function resolveDensityFactors(density?: LayoutDensity): DensityFactors {
  if (density === 'compact') return LAYOUT_DENSITY_FACTORS.compact;
  if (density === 'relaxed') return LAYOUT_DENSITY_FACTORS.relaxed;
  return LAYOUT_DENSITY_FACTORS.normal;
}

export function scaleGap(basePx: number, factor: number, minPx = 4): number {
  return Math.max(minPx, Math.round(basePx * factor));
}

export interface AbsBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface SubtreeLayout {
  box: MeasuredTopicBox;
  minRelX: number;
  maxRelX: number;
  minRelY: number;
  maxRelY: number;
  commit: (
    absX: number,
    absY: number,
    parentNode: LayoutNode | null,
    side: -1 | 0 | 1,
    ctx: LayoutCommitContext,
    overrideEdge?: (from: LayoutNode, to: LayoutNode) => void
  ) => AbsBounds;
}

export function createLayoutNode(
  box: MeasuredTopicBox,
  absX: number,
  absY: number,
  parentId: string | null,
  side: -1 | 0 | 1
): LayoutNode {
  return {
    id: box.id,
    topic: box.topic,
    parentId,
    depth: box.depth,
    branchIndex: box.branchIndex,
    isSummary: box.isSummary,
    isDetached: box.isDetached,
    side,
    effectiveStructure: box.effectiveStructure,
    x: absX,
    y: absY,
    width: box.width,
    height: box.height,
    lines: box.lines,
    textWidth: box.textWidth,
    textHeight: box.textHeight,
    markersWidth: box.markersWidth,
    imageRect: box.imageRect,
    equationRect: box.equationRect,
    numberPrefix: box.numberPrefix,
    textOffsetX: box.textOffsetX,
    textOffsetY: box.textOffsetY,
    labelsHeight: box.labelsHeight,
    hasNote: box.hasNote,
    hasHref: box.hasHref,
    hasTopicLink: box.hasTopicLink,
    attachmentCount: box.attachmentCount,
    commentCount: box.commentCount,
    taskInfo: box.taskInfo,
    taskBarHeight: box.taskBarHeight,
    foldedCount: box.foldedCount,
    pluginBadges: box.pluginBadges,
    style: box.style
  };
}
