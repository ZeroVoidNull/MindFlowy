import type { Sheet, Topic } from '../model/types';
import { resolveSheetTheme } from '../themes/styleResolver';

export type PitchSlideKind = 'cover' | 'overview' | 'branch';

export interface PitchSlideItem {
  id: string;
  title: string;
  note?: string;
  labels?: string[];
  markers?: string[];
  subItems: Array<{ id: string; title: string; note?: string }>;
}

export interface PitchSlide {
  id: string;
  kind: PitchSlideKind;
  topicId: string;
  title: string;
  subtitle?: string;
  breadcrumb: string[];
  accentColor: string;
  items: PitchSlideItem[];
  note?: string;
  focusTopicIds: string[];
  imageResourceId?: string;
}

export interface BuildPitchOptions {
  includeFolded?: boolean;
  includeOverview?: boolean;
}

function collectSubtreeIds(topic: Topic, includeFolded: boolean): string[] {
  const ids: string[] = [topic.id];
  if (!includeFolded && topic.folded) return ids;
  for (const child of topic.children?.attached || []) {
    ids.push(...collectSubtreeIds(child, includeFolded));
  }
  for (const sum of topic.children?.summary || []) {
    ids.push(sum.id);
  }
  return ids;
}

function getVisibleChildren(topic: Topic, includeFolded: boolean): Topic[] {
  if (!includeFolded && topic.folded) return [];
  return topic.children?.attached || [];
}

/**
 * Compiles a MindFlowy Sheet into an ordered Pitch Mode slide deck:
 * 1. Cover slide (root topic)
 * 2. Overview / Agenda slide (if >= 2 primary branches)
 * 3. Branch slides in depth-first presentation order
 */
export function buildPitchSlides(sheet: Sheet, options: BuildPitchOptions = {}): PitchSlide[] {
  const includeFolded = options.includeFolded ?? false;
  const includeOverview = options.includeOverview ?? true;
  const theme = resolveSheetTheme(sheet);
  const palette = theme.palette.length > 0 ? theme.palette : ['#2563eb'];
  const root = sheet.rootTopic;
  const rootChildren = getVisibleChildren(root, includeFolded);
  const slides: PitchSlide[] = [];

  // 1. Cover slide
  slides.push({
    id: `slide-cover-${root.id}`,
    kind: 'cover',
    topicId: root.id,
    title: root.title,
    subtitle: sheet.title !== root.title ? sheet.title : undefined,
    breadcrumb: [],
    accentColor: theme.root.fill || palette[0],
    items: [],
    note: root.notes?.plain,
    focusTopicIds: [root.id],
    imageResourceId: root.image?.resourceId
  });

  // 2. Overview / Agenda slide
  if (includeOverview && rootChildren.length >= 2) {
    slides.push({
      id: `slide-overview-${root.id}`,
      kind: 'overview',
      topicId: root.id,
      title: root.title,
      breadcrumb: [root.title],
      accentColor: theme.root.fill || palette[0],
      items: rootChildren.map((branch) => ({
        id: branch.id,
        title: branch.title,
        note: branch.notes?.plain,
        labels: branch.labels,
        markers: branch.markers,
        subItems: getVisibleChildren(branch, includeFolded)
          .slice(0, 4)
          .map((c) => ({ id: c.id, title: c.title, note: c.notes?.plain }))
      })),
      note: root.notes?.plain,
      focusTopicIds: [root.id, ...rootChildren.map((c) => c.id)]
    });
  }

  // 3. Branch slides (DFS)
  const visitBranch = (
    topic: Topic,
    ancestors: string[],
    accentColor: string,
    depth: number
  ) => {
    const children = getVisibleChildren(topic, includeFolded);
    const shouldCreateSlide = depth === 1 || children.length > 0;
    if (!shouldCreateSlide) return;

    slides.push({
      id: `slide-branch-${topic.id}`,
      kind: 'branch',
      topicId: topic.id,
      title: topic.title,
      breadcrumb: ancestors,
      accentColor,
      items: children.map((child) => ({
        id: child.id,
        title: child.title,
        note: child.notes?.plain,
        labels: child.labels,
        markers: child.markers,
        subItems: getVisibleChildren(child, includeFolded).map((grand) => ({
          id: grand.id,
          title: grand.title,
          note: grand.notes?.plain
        }))
      })),
      note: topic.notes?.plain,
      focusTopicIds: collectSubtreeIds(topic, includeFolded),
      imageResourceId: topic.image?.resourceId
    });

    // Recurse into children that themselves have children (deep breakdown slides)
    for (const child of children) {
      const grandChildren = getVisibleChildren(child, includeFolded);
      if (grandChildren.length > 0) {
        visitBranch(child, [...ancestors, topic.title], accentColor, depth + 1);
      }
    }
  };

  rootChildren.forEach((branch, idx) => {
    const branchColor =
      sheet.rainbowBranches !== false
        ? palette[idx % palette.length]
        : theme.mainBranch.fill || palette[0];
    visitBranch(branch, [root.title], branchColor, 1);
  });

  // Include detached floating topics with children or standalone notes as closing slides
  const detached = root.children?.detached || [];
  detached.forEach((dt, idx) => {
    const color = palette[(rootChildren.length + idx) % palette.length];
    visitBranch(dt, [root.title], color, 1);
  });

  return slides;
}
