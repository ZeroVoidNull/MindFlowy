import type { Workbook } from './types';

export interface DocumentTabOrigin {
  scope: 'local' | 'remote';
  serverId?: string;
  serverName?: string;
  spaceId?: string | null;
  spaceName?: string;
  readOnly?: boolean;
  etag?: string;
}

export interface DocumentTabViewport {
  panX: number;
  panY: number;
  scale: number;
}

export interface DocumentTabMeta {
  tabId: string;
  docTitle: string;
  filePath?: string;
  dirty: boolean;
  docOrigin: DocumentTabOrigin;
  lastSavedAt: string | null;
}

export interface DocumentTabSnapshot {
  tabId: string;
  workbook: Workbook;
  docTitle: string;
  dirty: boolean;
  lastSavedAt: string | null;
  docOrigin: DocumentTabOrigin;
  selectedTopicIds: string[];
  viewport: DocumentTabViewport;
  drillRootTopicId: string | null;
  viewportPreserved?: boolean;
}

export interface TabMatchCandidate {
  tabId: string;
  filePath?: string;
  workbook?: Pick<Workbook, 'filePath'>;
  docOrigin: Pick<DocumentTabOrigin, 'scope' | 'spaceId' | 'serverId'>;
}

export interface TabMatchTarget {
  filePath?: string;
  scope?: 'local' | 'remote';
  spaceId?: string | null;
  serverId?: string;
}

export const DEFAULT_TAB_VIEWPORT: Readonly<DocumentTabViewport> = Object.freeze({
  panX: 0,
  panY: 0,
  scale: 1
});

export function normalizeTabFilePath(filePath?: string): string {
  if (!filePath) return '';
  return filePath.trim().replace(/\\/g, '/');
}

/**
 * Finds an already-open tab matching the same filePath + scope + spaceId
 * (and serverId when both are specified on remote tabs).
 * Untitled tabs (empty filePath) never match.
 */
export function findMatchingTabId(
  tabs: readonly TabMatchCandidate[],
  target: TabMatchTarget
): string | null {
  const normTargetPath = normalizeTabFilePath(target.filePath);
  if (!normTargetPath) return null;

  const targetScope = target.scope ?? 'local';
  const targetSpaceId = target.spaceId ?? null;

  for (const tab of tabs) {
    const candidatePath = normalizeTabFilePath(tab.filePath ?? tab.workbook?.filePath);
    if (!candidatePath || candidatePath !== normTargetPath) continue;

    const candidateScope = tab.docOrigin?.scope ?? 'local';
    if (candidateScope !== targetScope) continue;

    const candidateSpaceId = tab.docOrigin?.spaceId ?? null;
    if (candidateSpaceId !== targetSpaceId) continue;

    if (
      targetScope === 'remote' &&
      target.serverId &&
      tab.docOrigin?.serverId &&
      tab.docOrigin.serverId !== target.serverId
    ) {
      continue;
    }

    return tab.tabId;
  }

  return null;
}

/**
 * Purely moves a tab from `fromIndex` to `toIndex`, returning a new array.
 * Returns a shallow copy unchanged if indices are out of bounds or equal.
 */
export function reorderDocumentTabs<T>(
  tabs: readonly T[],
  fromIndex: number,
  toIndex: number
): T[] {
  const next = [...tabs];
  if (
    tabs.length < 2 ||
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= tabs.length ||
    toIndex >= tabs.length ||
    fromIndex === toIndex
  ) {
    return next;
  }
  const [moved] = next.splice(fromIndex, 1);
  if (moved !== undefined) {
    next.splice(toIndex, 0, moved);
  }
  return next;
}

/**
 * Resolves which tab should become active after closing `closingId`.
 * - Closing an inactive tab keeps `activeId`.
 * - Closing the active tab selects the tab sliding into its index (right neighbor,
 *   or left neighbor when closing the rightmost tab), or `null` when closing the final tab.
 */
export function resolveNextActiveTabIdAfterClose(
  tabs: readonly Pick<DocumentTabMeta, 'tabId'>[],
  closingId: string,
  activeId: string | null
): string | null {
  const closingIndex = tabs.findIndex((t) => t.tabId === closingId);
  if (closingIndex === -1) {
    if (activeId && tabs.some((t) => t.tabId === activeId)) return activeId;
    return tabs[0]?.tabId ?? null;
  }

  const remaining = tabs.filter((t) => t.tabId !== closingId);
  if (remaining.length === 0) return null;

  if (activeId && activeId !== closingId && remaining.some((t) => t.tabId === activeId)) {
    return activeId;
  }

  const nextIndex = Math.min(closingIndex, remaining.length - 1);
  return remaining[nextIndex]?.tabId ?? null;
}

/**
 * Resolves the previous (-1) or next (+1) tab id wrapping around the tab bar.
 */
export function getAdjacentDocumentTabId(
  tabs: readonly Pick<DocumentTabMeta, 'tabId'>[],
  activeId: string | null,
  delta: -1 | 1
): string | null {
  if (tabs.length < 2) return null;
  const curIdx = activeId ? tabs.findIndex((t) => t.tabId === activeId) : -1;
  if (curIdx === -1) return tabs[0].tabId;
  const nextIdx = (curIdx + delta + tabs.length) % tabs.length;
  return tabs[nextIdx].tabId;
}

/**
 * Projects a full tab snapshot into lightweight UI tab bar metadata.
 */
export function toDocumentTabMeta(snapshot: DocumentTabSnapshot): DocumentTabMeta {
  return {
    tabId: snapshot.tabId,
    docTitle: snapshot.docTitle,
    filePath: snapshot.workbook.filePath,
    dirty: snapshot.dirty,
    docOrigin: snapshot.docOrigin,
    lastSavedAt: snapshot.lastSavedAt
  };
}

/**
 * Determines whether a tab is an unmodified blank untitled tab eligible for reuse
 * when opening a file as the only open tab.
 */
export function isReusableBlankTab(
  tab: Pick<DocumentTabMeta, 'dirty' | 'filePath'>,
  canUndo: boolean,
  canRedo: boolean
): boolean {
  return !tab.dirty && !normalizeTabFilePath(tab.filePath) && !canUndo && !canRedo;
}
