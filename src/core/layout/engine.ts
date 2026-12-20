import type {
  CustomMarkerDef,
  LayoutBoundary,
  LayoutEdge,
  LayoutNode,
  LayoutRelationship,
  LayoutResult,
  LayoutSummary,
  Sheet,
  StructureType,
  Topic
} from '../model/types';
import { buildTopicNumberingMap } from '../model/numbering';
import { computeTaskRollupMap } from '../model/taskRollup';
import { resolveSheetTheme } from '../themes/styleResolver';
import { buildCalloutLayouts } from './calloutLayout';
import { measureTopicBox, type PluginBadgeProvider } from './measure';
import { buildRelationshipLayout } from './relationshipRouter';
import { layoutBraceMapSubtree } from './structures/braceMap';
import { layoutFishboneSubtree } from './structures/fishbone';
import { layoutHorizontalSubtree } from './structures/logicChart';
import { layoutMatrixSubtree } from './structures/matrix';
import { layoutMindMapRoot } from './structures/mindMap';
import { layoutOrgChartSubtree } from './structures/orgChart';
import { layoutQuadrantSubtree } from './structures/quadrant';
import { layoutTimelineSubtree } from './structures/timeline';
import { layoutTreeChartSubtree } from './structures/treeChart';
import { layoutTreeTableSubtree } from './structures/treeTable';
import { layoutVerticalTimelineSubtree } from './structures/verticalTimeline';
import type { LayoutBuildContext, LayoutCommitContext, SubtreeLayout } from './structures/types';

export interface ComputeLayoutOptions {
  customMarkers?: CustomMarkerDef[];
  badgeProviders?: PluginBadgeProvider[];
  adaptDarkCanvas?: boolean;
}

export function computeSheetLayout(sheet: Sheet, options: ComputeLayoutOptions = {}): LayoutResult {
  const customMarkerMap = new Map<string, CustomMarkerDef>();
  for (const m of options.customMarkers || []) {
    customMarkerMap.set(m.id, m);
  }
  const badgeProviders = options.badgeProviders || [];
  const adaptDarkCanvas = Boolean(options.adaptDarkCanvas);
  const numberingMap = buildTopicNumberingMap(sheet.rootTopic, sheet.autoNumbering);
  const taskRollupMap = computeTaskRollupMap(sheet.rootTopic);

  const buildCtx: LayoutBuildContext = {
    sheet,
    customMarkerMap,
    badgeProviders,
    measureBox(
      topic: Topic,
      depth: number,
      branchIndex: number,
      effectiveStructure: StructureType,
      opts = {}
    ) {
      return measureTopicBox(topic, depth, branchIndex, sheet, effectiveStructure, {
        isDetached: opts.isDetached,
        isSummary: opts.isSummary,
        adaptDarkCanvas,
        customMarkerMap,
        badgeProviders,
        numberPrefix: opts.isDetached || opts.isSummary ? undefined : numberingMap.get(topic.id),
        taskInfo: taskRollupMap.get(topic.id)
      });
    },
    measureSubtree(
      topic: Topic,
      depth: number,
      branchIndex: number,
      inheritedStructure: StructureType,
      preferredHorizDir: -1 | 1,
      opts = {}
    ): SubtreeLayout {
      const effectiveStructure = topic.structure ?? inheritedStructure ?? 'mind-map';
      const box = buildCtx.measureBox(topic, depth, branchIndex, effectiveStructure, opts);

      if (effectiveStructure === 'mind-map') {
        if (depth === 0 || (topic.structure === 'mind-map' && depth > 0 && opts.isDetached)) {
          return layoutMindMapRoot(topic, box, depth, branchIndex, buildCtx);
        }
        return layoutHorizontalSubtree(
          topic,
          box,
          depth,
          branchIndex,
          preferredHorizDir,
          effectiveStructure,
          buildCtx
        );
      }

      if (effectiveStructure === 'logic-right') {
        return layoutHorizontalSubtree(topic, box, depth, branchIndex, 1, effectiveStructure, buildCtx);
      }
      if (effectiveStructure === 'logic-left') {
        return layoutHorizontalSubtree(topic, box, depth, branchIndex, -1, effectiveStructure, buildCtx);
      }
      if (effectiveStructure === 'org-down') {
        return layoutOrgChartSubtree(topic, box, depth, branchIndex, 1, effectiveStructure, buildCtx);
      }
      if (effectiveStructure === 'org-up') {
        return layoutOrgChartSubtree(topic, box, depth, branchIndex, -1, effectiveStructure, buildCtx);
      }
      if (effectiveStructure === 'tree-right') {
        return layoutTreeChartSubtree(topic, box, depth, branchIndex, effectiveStructure, buildCtx);
      }
      if (effectiveStructure === 'fishbone-left' || effectiveStructure === 'fishbone-right') {
        return layoutFishboneSubtree(topic, box, depth, branchIndex, effectiveStructure, buildCtx);
      }
      if (effectiveStructure === 'timeline-horizontal') {
        return layoutTimelineSubtree(topic, box, depth, branchIndex, buildCtx);
      }
      if (effectiveStructure === 'timeline-vertical') {
        return layoutVerticalTimelineSubtree(topic, box, depth, branchIndex, buildCtx);
      }
      if (effectiveStructure === 'brace-right') {
        return layoutBraceMapSubtree(topic, box, depth, branchIndex, buildCtx);
      }
      if (effectiveStructure === 'tree-table') {
        return layoutTreeTableSubtree(topic, box, depth, branchIndex, buildCtx);
      }
      if (effectiveStructure === 'quadrant') {
        return layoutQuadrantSubtree(topic, box, depth, branchIndex, buildCtx);
      }
      if (effectiveStructure === 'matrix') {
        return layoutMatrixSubtree(topic, box, depth, branchIndex, buildCtx);
      }

      return layoutHorizontalSubtree(topic, box, depth, branchIndex, preferredHorizDir, effectiveStructure, buildCtx);
    }
  };

  const nodes: LayoutNode[] = [];
  const edges: LayoutEdge[] = [];
  const boundaries: LayoutBoundary[] = [];
  const summaries: LayoutSummary[] = [];
  const nodeMap: Record<string, LayoutNode> = {};

  const commitCtx: LayoutCommitContext = {
    sheet,
    adaptDarkCanvas,
    nodes,
    edges,
    boundaries,
    summaries,
    nodeMap
  };

  const rootStructure = sheet.rootTopic.structure || 'mind-map';
  const rootTree = buildCtx.measureSubtree(sheet.rootTopic, 0, 0, rootStructure, 1);
  rootTree.commit(0, 0, null, 0, commitCtx);

  // Floating detached topics
  const detachedList = sheet.rootTopic.children?.detached || [];
  detachedList.forEach((dt, idx) => {
    const dtPos = dt.position || { x: -260, y: 200 + idx * 80 };
    const dtStruct = dt.structure || 'logic-right';
    const dtTree = buildCtx.measureSubtree(dt, 1, idx, dtStruct, 1, { isDetached: true });
    dtTree.commit(dtPos.x, dtPos.y, null, 1, commitCtx);
  });

  // Relationships
  const theme = resolveSheetTheme(sheet, { adaptDark: adaptDarkCanvas });
  const relationships: LayoutRelationship[] = [];
  for (const rel of sheet.relationships || []) {
    const n1 = nodeMap[rel.end1Id];
    const n2 = nodeMap[rel.end2Id];
    if (n1 && n2) {
      relationships.push(buildRelationshipLayout(rel, n1, n2, theme.relationshipStroke, nodes));
    }
  }

  // Callouts
  const callouts = buildCalloutLayouts(nodes);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.x - n.width / 2);
    maxX = Math.max(maxX, n.x + n.width / 2);
    minY = Math.min(minY, n.y - n.height / 2);
    maxY = Math.max(maxY, n.y + n.height / 2);
  }
  for (const b of boundaries) {
    minX = Math.min(minX, b.x);
    maxX = Math.max(maxX, b.x + b.width);
    minY = Math.min(minY, b.y);
    maxY = Math.max(maxY, b.y + b.height);
  }
  for (const c of callouts) {
    minX = Math.min(minX, c.x - c.width / 2);
    maxX = Math.max(maxX, c.x + c.width / 2);
    minY = Math.min(minY, c.y - c.height / 2);
    maxY = Math.max(maxY, c.y + c.height / 2);
  }
  if (!Number.isFinite(minX)) {
    minX = -100;
    maxX = 100;
    minY = -60;
    maxY = 60;
  }

  return {
    nodes,
    edges,
    boundaries,
    summaries,
    relationships,
    callouts,
    nodeMap,
    bounds: {
      minX: minX - 48,
      minY: minY - 48,
      maxX: maxX + 48,
      maxY: maxY + 48
    }
  };
}
