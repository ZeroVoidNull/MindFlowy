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
  includeHidden?: boolean;
}

export interface PitchPresentationState {
  slideIndex: number;
  progressiveReveal: boolean;
  revealedItemCount: number;
}

export type PitchStepDirection = 'next' | 'prev';

export function isTopicPitchHidden(topic: Topic): boolean {
  return topic.extensions?.pitchHidden === true;
}

/**
 * Pure state transition helper for Pitch Mode navigation with optional
 * progressive item reveal.
 *
 * When `progressiveReveal` is enabled on a slide with items:
 * - `'next'` reveals items 1..N before advancing to the next slide (at 0 revealed).
 * - `'prev'` steps backward from N..0 before stepping back to the previous slide
 *   (with all of the previous slide's items revealed).
 */
export function stepPitchPresentation(
  state: PitchPresentationState,
  slides: readonly PitchSlide[],
  direction: PitchStepDirection
): PitchPresentationState {
  if (slides.length === 0) {
    return {
      slideIndex: 0,
      progressiveReveal: state.progressiveReveal,
      revealedItemCount: 0
    };
  }

  const maxSlideIdx = slides.length - 1;
  const safeIndex = Math.max(0, Math.min(maxSlideIdx, state.slideIndex));
  const currentSlide = slides[safeIndex];
  const currentItemCount = currentSlide.items.length;

  if (!state.progressiveReveal) {
    const nextIndex =
      direction === 'next'
        ? Math.min(maxSlideIdx, safeIndex + 1)
        : Math.max(0, safeIndex - 1);
    return {
      slideIndex: nextIndex,
      progressiveReveal: false,
      revealedItemCount: slides[nextIndex].items.length
    };
  }

  const clampedRevealed = Math.max(0, Math.min(currentItemCount, state.revealedItemCount));

  if (direction === 'next') {
    if (clampedRevealed < currentItemCount) {
      return {
        slideIndex: safeIndex,
        progressiveReveal: true,
        revealedItemCount: clampedRevealed + 1
      };
    }
    if (safeIndex < maxSlideIdx) {
      return {
        slideIndex: safeIndex + 1,
        progressiveReveal: true,
        revealedItemCount: 0
      };
    }
    return {
      slideIndex: safeIndex,
      progressiveReveal: true,
      revealedItemCount: currentItemCount
    };
  }

  // direction === 'prev'
  if (clampedRevealed > 0) {
    return {
      slideIndex: safeIndex,
      progressiveReveal: true,
      revealedItemCount: clampedRevealed - 1
    };
  }
  if (safeIndex > 0) {
    const prevIndex = safeIndex - 1;
    return {
      slideIndex: prevIndex,
      progressiveReveal: true,
      revealedItemCount: slides[prevIndex].items.length
    };
  }
  return {
    slideIndex: 0,
    progressiveReveal: true,
    revealedItemCount: 0
  };
}

export function formatPitchTimer(totalSeconds: number): string {
  const safeSec = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safeSec / 60);
  const secs = safeSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function collectSubtreeIds(
  topic: Topic,
  includeFolded: boolean,
  includeHidden: boolean
): string[] {
  if (!includeHidden && isTopicPitchHidden(topic)) return [];
  const ids: string[] = [topic.id];
  if (!includeFolded && topic.folded) return ids;
  for (const child of topic.children?.attached || []) {
    if (!includeHidden && isTopicPitchHidden(child)) continue;
    ids.push(...collectSubtreeIds(child, includeFolded, includeHidden));
  }
  for (const sum of topic.children?.summary || []) {
    if (!includeHidden && isTopicPitchHidden(sum)) continue;
    ids.push(sum.id);
  }
  return ids;
}

function getVisibleChildren(
  topic: Topic,
  includeFolded: boolean,
  includeHidden: boolean
): Topic[] {
  if (!includeFolded && topic.folded) return [];
  const attached = topic.children?.attached || [];
  if (includeHidden) return attached;
  return attached.filter((child) => !isTopicPitchHidden(child));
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
  const includeHidden = options.includeHidden ?? false;
  const theme = resolveSheetTheme(sheet);
  const palette = theme.palette.length > 0 ? theme.palette : ['#2563eb'];
  const root = sheet.rootTopic;
  const rootChildren = getVisibleChildren(root, includeFolded, includeHidden);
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
        subItems: getVisibleChildren(branch, includeFolded, includeHidden)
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
    if (!includeHidden && isTopicPitchHidden(topic)) return;
    const children = getVisibleChildren(topic, includeFolded, includeHidden);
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
        subItems: getVisibleChildren(child, includeFolded, includeHidden).map((grand) => ({
          id: grand.id,
          title: grand.title,
          note: grand.notes?.plain
        }))
      })),
      note: topic.notes?.plain,
      focusTopicIds: collectSubtreeIds(topic, includeFolded, includeHidden),
      imageResourceId: topic.image?.resourceId
    });

    // Recurse into children that themselves have children (deep breakdown slides)
    for (const child of children) {
      const grandChildren = getVisibleChildren(child, includeFolded, includeHidden);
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
  const detached = (root.children?.detached || []).filter(
    (dt) => includeHidden || !isTopicPitchHidden(dt)
  );
  detached.forEach((dt, idx) => {
    const color = palette[(rootChildren.length + idx) % palette.length];
    visitBranch(dt, [root.title], color, 1);
  });

  return slides;
}
