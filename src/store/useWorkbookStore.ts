import { create } from 'zustand';
import { t } from '../core/i18n';
import { CommandManager } from '../core/history/commandManager';
import { codecRegistry } from '../core/io/codecRegistry';
import { isEncryptedMindFlowyEnvelope } from '../core/io/cryptoIO';
import { exportToFreeMindMM, importFromFreeMindMM } from '../core/io/freemindIO';
import { computeSheetLayout } from '../core/layout/engine';
import {
  computeFloatingAlignment,
  type FloatingAlignItem,
  type FloatingAlignMode
} from '../core/layout/floatingAlign';
import { diffWorkbooks, type WorkbookDiffSummary } from '../core/model/workbookDiff';
import { parseTopicLinkRef } from '../core/model/backlinks';
import { extractMentions } from '../core/model/comments';
import {
  DEFAULT_TAB_VIEWPORT,
  findMatchingTabId,
  isReusableBlankTab,
  normalizeTabFilePath,
  reorderDocumentTabs,
  resolveNextActiveTabIdAfterClose,
  toDocumentTabMeta,
  type DocumentTabMeta,
  type DocumentTabOrigin,
  type DocumentTabSnapshot
} from '../core/model/documentTabs';
import {
  cycleMarkerOnTopic,
  mergeMarkerGroups,
  toggleMarkerOnTopic
} from '../core/markers/customMarkerStore';
import {
  createDefaultSheet,
  createEmptyWorkbook,
  createTopic,
  makeId
} from '../core/model/factory';
import {
  canMoveTopic,
  cloneSubtreeWithNewIds,
  findTopicWithParent,
  moveTopic,
  parseIndentedTextToTopics,
  pruneDescendantTopicIds,
  reconcileRangesAfterRemove,
  walkTopics
} from '../core/model/treeUtils';
import type {
  Boundary,
  CustomMarkerGroup,
  LayoutResult,
  Relationship,
  ResourceEntry,
  Sheet,
  StructureType,
  Summary,
  TaskStatus,
  Topic,
  TopicAttachment,
  TopicCallout,
  TopicImage,
  TopicStyle,
  TopicTask,
  Workbook
} from '../core/model/types';
import { getPlatformAdapter } from '../platform';
import { RemoteConflictError } from '../platform/remoteServerClient';
import { useMarkerStore } from './useMarkerStore';
import { useRemoteServerStore } from './useRemoteServerStore';
import { useUIStore } from './useUIStore';
import { useWorkspaceStore } from './useWorkspaceStore';

const AUTOSAVE_DRAFT_KEY = 'mf_autosave_draft_v1';
const LAST_OPENED_FILE_KEY = 'mf_last_opened_file_v1';

export interface LastOpenedFileRecord {
  filePath: string;
  scope: 'local' | 'remote';
  serverId?: string;
  spaceId?: string | null;
  updatedAt: string;
}

function readLastOpenedFile(): LastOpenedFileRecord | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(LAST_OPENED_FILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastOpenedFileRecord>;
    if (parsed && typeof parsed.filePath === 'string' && parsed.filePath.trim()) {
      return {
        filePath: parsed.filePath,
        scope: parsed.scope === 'remote' ? 'remote' : 'local',
        serverId: typeof parsed.serverId === 'string' ? parsed.serverId : undefined,
        spaceId: parsed.spaceId ?? null,
        updatedAt:
          typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString()
      };
    }
  } catch {
    // ignore corrupted record
  }
  return null;
}

function writeLastOpenedFile(record: LastOpenedFileRecord | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!record) {
      localStorage.removeItem(LAST_OPENED_FILE_KEY);
    } else {
      localStorage.setItem(LAST_OPENED_FILE_KEY, JSON.stringify(record));
    }
  } catch {
    // ignore quota error
  }
}

function clearUnsavedDraft(): void {
  if (draftSaveTimer) {
    clearTimeout(draftSaveTimer);
    draftSaveTimer = null;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(AUTOSAVE_DRAFT_KEY);
    }
  } catch {
    // ignore
  }
}

const tabCommandManagers = new Map<string, CommandManager<Workbook>>();
const tabSnapshots = new Map<string, DocumentTabSnapshot>();
const workbookListeners = new Map<'change' | 'selectionChange' | 'sheetChange', Set<() => void>>();
const localWorkbookMutationListeners = new Set<(prev: Workbook, next: Workbook) => void>();

function emitLocalWorkbookMutation(prev: Workbook, next: Workbook): void {
  if (prev === next) return;
  for (const fn of localWorkbookMutationListeners) {
    try {
      fn(prev, next);
    } catch {
      // ignore
    }
  }
}

export function subscribeLocalWorkbookMutation(
  handler: (prev: Workbook, next: Workbook) => void
): () => void {
  localWorkbookMutationListeners.add(handler);
  return () => localWorkbookMutationListeners.delete(handler);
}

function getTabCommandManager(tabId: string | null): CommandManager<Workbook> {
  const key = tabId || '__default__';
  let cm = tabCommandManagers.get(key);
  if (!cm) {
    cm = new CommandManager<Workbook>(150);
    tabCommandManagers.set(key, cm);
  }
  return cm;
}

function deleteTabResources(tabId: string): void {
  tabCommandManagers.delete(tabId);
  tabSnapshots.delete(tabId);
}

function syncActiveTabMetaList(
  tabs: DocumentTabMeta[],
  activeTabId: string | null,
  patch: Partial<Omit<DocumentTabMeta, 'tabId'>>
): DocumentTabMeta[] {
  if (!activeTabId) return tabs;
  let changed = false;
  const next = tabs.map((tab) => {
    if (tab.tabId !== activeTabId) return tab;
    changed = true;
    return { ...tab, ...patch };
  });
  return changed ? next : tabs;
}

function captureActiveTabSnapshot(
  s: WorkbookState,
  opts?: { markViewportPreserved?: boolean }
): DocumentTabMeta[] {
  if (!s.hasOpenDocument || !s.activeTabId) return s.tabs;
  const ui = useUIStore.getState();
  const prev = tabSnapshots.get(s.activeTabId);
  const snap: DocumentTabSnapshot = {
    tabId: s.activeTabId,
    workbook: s.workbook,
    docTitle: s.docTitle,
    dirty: s.dirty,
    lastSavedAt: s.lastSavedAt,
    docOrigin: s.docOrigin,
    selectedTopicIds: [...s.selectedTopicIds],
    viewport: { ...ui.viewport },
    drillRootTopicId: ui.drillRootTopicId,
    viewportPreserved: opts?.markViewportPreserved ? true : (prev?.viewportPreserved ?? false)
  };
  tabSnapshots.set(s.activeTabId, snap);
  return syncActiveTabMetaList(s.tabs, s.activeTabId, {
    docTitle: snap.docTitle,
    filePath: snap.workbook.filePath,
    dirty: snap.dirty,
    docOrigin: snap.docOrigin,
    lastSavedAt: snap.lastSavedAt
  });
}

function resetTransientOverlaysForTabSwitch(): void {
  const ui = useUIStore.getState();
  ui.setNotePopoverTopicId(null);
  ui.setLinkPopoverTopicId(null);
  ui.setCommentPopoverTopicId(null);
  ui.setContextMenu(null);
  ui.setRelationDraftFromId(null);
  ui.setEditingBoundary(null);
  ui.setEditingRelationshipId(null);
}

let draftSaveTimer: ReturnType<typeof setTimeout> | null = null;
let autoFileSaveTimer: ReturnType<typeof setTimeout> | null = null;

function emitWorkbookEvent(event: 'change' | 'selectionChange' | 'sheetChange'): void {
  const set = workbookListeners.get(event);
  if (!set) return;
  for (const fn of set) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
}

export function subscribeWorkbookEvent(
  event: 'change' | 'selectionChange' | 'sheetChange',
  handler: () => void
): () => void {
  let set = workbookListeners.get(event);
  if (!set) {
    set = new Set();
    workbookListeners.set(event, set);
  }
  set.add(handler);
  return () => set!.delete(handler);
}

export function getActiveSheetFromWorkbook(wb: Workbook): Sheet {
  return wb.sheets.find((s) => s.id === wb.activeSheetId) || wb.sheets[0];
}

function getAllCustomGroups(wb: Workbook): CustomMarkerGroup[] {
  const mStore = useMarkerStore.getState();
  return mergeMarkerGroups(
    wb.embeddedCustomMarkers || [],
    mStore.userGroups,
    mStore.pluginGroups
  );
}

export function serializeTopicsToIndentedText(topics: Topic[], depth = 0): string {
  const lines: string[] = [];
  const pad = '  '.repeat(depth);
  for (const t of topics) {
    lines.push(`${pad}${t.title.replace(/\r?\n/g, ' ')}`);
    if (t.children?.attached?.length) {
      lines.push(serializeTopicsToIndentedText(t.children.attached, depth + 1));
    }
  }
  return lines.join('\n');
}

function findAncestorChain(root: Topic, targetId: string, chain: Topic[] = []): Topic[] | null {
  if (root.id === targetId) return chain;
  for (const c of root.children?.attached || []) {
    const res = findAncestorChain(c, targetId, [...chain, root]);
    if (res) return res;
  }
  for (const d of root.children?.detached || []) {
    const res = findAncestorChain(d, targetId, [...chain, root]);
    if (res) return res;
  }
  for (const s of root.children?.summary || []) {
    const res = findAncestorChain(s, targetId, [...chain, root]);
    if (res) return res;
  }
  return null;
}

function applyTaskPatchToTopic(topic: Topic, patch: Partial<TopicTask> | null): void {
  if (patch === null) {
    if (topic.task !== undefined) {
      delete topic.task;
    }
    return;
  }
  const prev = topic.task;
  const next: TopicTask = { ...(prev || {}), ...patch };
  for (const [key, val] of Object.entries(patch)) {
    if (val === undefined) {
      delete next[key as keyof TopicTask];
    }
  }
  // Normalize progress & status consistency
  if (patch.progress !== undefined) {
    const clamped = Math.max(0, Math.min(100, Math.round(patch.progress)));
    next.progress = clamped;
    if (patch.status === undefined) {
      if (clamped >= 100) next.status = 'done';
      else if (
        clamped > 0 &&
        (!next.status || next.status === 'todo' || next.status === 'done')
      ) {
        next.status = 'in-progress';
      } else if (clamped === 0 && next.status === 'done') {
        next.status = 'todo';
      }
    }
  } else if (patch.status !== undefined) {
    if (patch.status === 'done') next.progress = 100;
    else if (patch.status === 'todo' && (next.progress === undefined || next.progress === 100)) {
      next.progress = 0;
    } else if (patch.status === 'in-progress' && (!next.progress || next.progress === 100)) {
      next.progress = 50;
    }
  }
  if (!next.status) next.status = 'todo';

  if (Array.isArray(next.dependsOn)) {
    const cleanDeps = Array.from(
      new Set(next.dependsOn.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
    );
    if (cleanDeps.length > 0) {
      next.dependsOn = cleanDeps;
    } else {
      delete next.dependsOn;
    }
  }
  if (next.isMilestone === false) {
    delete next.isMilestone;
  }

  if (prev) {
    const prevKeys = Object.keys(prev) as Array<keyof TopicTask>;
    const nextKeys = Object.keys(next) as Array<keyof TopicTask>;
    const valuesEqual = (a: unknown, b: unknown): boolean => {
      if (a === b) return true;
      if (Array.isArray(a) && Array.isArray(b)) {
        return a.length === b.length && a.every((v, i) => v === b[i]);
      }
      return false;
    };
    if (
      prevKeys.length === nextKeys.length &&
      nextKeys.every((k) => valuesEqual(prev[k], next[k]))
    ) {
      return;
    }
  }
  topic.task = next;
}

export type DocOriginInfo = DocumentTabOrigin;

export interface SyncConflictInfo {
  filePath: string;
  docTitle: string;
  serverId?: string;
  spaceId?: string | null;
  spaceName?: string;
  localXml: string;
  localEtag?: string;
  remoteXml: string;
  remoteEtag: string;
  remoteUpdatedAt: string;
  diff: WorkbookDiffSummary;
}

interface WorkbookState {
  tabs: DocumentTabMeta[];
  activeTabId: string | null;
  activeTabViewportPreserved: boolean;
  workbook: Workbook;
  docTitle: string;
  hasOpenDocument: boolean;
  dirty: boolean;
  lastSavedAt: string | null;
  docOrigin: DocOriginInfo;
  pendingConflict: SyncConflictInfo | null;
  canUndo: boolean;
  canRedo: boolean;
  selectedTopicIds: string[];
  selectedBoundary: { parentId: string; id: string } | null;
  selectedSummary: { parentId: string; id: string } | null;
  selectedRelationshipId: string | null;
  editingTopicId: string | null;
  clipboardTopics: Topic[];
  clipboardTextSignature: string;
  copiedTopicStyle: TopicStyle | null;

  setDocTitle: (title: string) => void;
  mutate: (reason: string, updater: (draft: Workbook) => void) => void;
  applyRemoteCollabWorkbook: (nextWorkbook: Workbook) => void;
  undo: () => void;
  redo: () => void;

  selectTopic: (id: string, additive?: boolean) => void;
  revealAndSelectTopic: (id: string) => void;
  selectMultiple: (ids: string[]) => void;
  selectAllTopics: () => string[];
  selectBoundary: (parentId: string, id: string) => void;
  selectSummary: (parentId: string, id: string) => void;
  selectRelationship: (id: string) => void;
  clearSelection: () => void;
  setEditingTopic: (id: string | null) => void;

  addChildTopic: (parentId: string, startEdit?: boolean) => string | null;
  addSiblingTopic: (targetId: string, before?: boolean, startEdit?: boolean) => string | null;
  addParentTopic: (targetId: string) => string | null;
  addFloatingTopic: (position?: { x: number; y: number }, startEdit?: boolean) => string;
  updateTopicTitle: (id: string, title: string, opts?: { allowEmpty?: boolean }) => void;
  deleteSelected: () => void;
  toggleFold: (id: string) => void;
  toggleTopicPitchHidden: (topicId: string) => boolean;
  setFoldOnTopics: (ids: string[], folded: boolean) => void;
  foldAll: (folded: boolean) => void;
  foldToLevel: (maxExpandedDepth: number) => void;
  moveNode: (
    sourceId: string,
    targetId: string,
    position: 'inside' | 'before' | 'after',
    preferredSide?: 'left' | 'right'
  ) => boolean;
  moveNodes: (
    sourceIds: string[],
    targetId: string,
    position: 'inside' | 'before' | 'after',
    preferredSide?: 'left' | 'right'
  ) => boolean;
  reorderSibling: (id: string, delta: -1 | 1) => boolean;
  indentTopic: (id: string) => boolean;
  outdentTopic: (id: string) => boolean;
  detachToFloating: (id: string, position: { x: number; y: number }) => void;
  detachNodesToFloating: (items: Array<{ id: string; position: { x: number; y: number } }>) => void;
  updateFloatingPosition: (id: string, position: { x: number; y: number }) => void;
  alignFloatingTopics: (
    topicIds: string[],
    mode: FloatingAlignMode,
    layout?: LayoutResult
  ) => number;

  toggleBoundaryOnSelected: () => void;
  updateBoundary: (parentId: string, id: string, patch: Partial<Boundary>) => void;
  toggleSummaryOnSelected: () => void;
  updateSummary: (parentId: string, id: string, patch: Partial<Summary>) => void;
  addRelationship: (end1Id: string, end2Id: string) => string;
  updateRelationship: (id: string, patch: Partial<Relationship>) => void;
  deleteRelationship: (id: string) => void;

  setTopicStyle: (ids: string[], patch: Partial<TopicStyle>) => void;
  resetTopicStyle: (ids: string[]) => void;
  clearAllNodeShapes: () => number;
  clearAllNodeLineStyles: () => number;
  copyTopicStyle: (topicId?: string) => boolean;
  pasteTopicStyle: (ids?: string[]) => boolean;
  applyStyleToSiblings: (topicId: string) => number;
  applyStyleToSameDepth: (topicId: string) => number;
  setTopicStructure: (id: string, structure: StructureType | undefined) => void;
  toggleMarker: (topicId: string, markerId: string) => void;
  cycleMarker: (topicId: string, markerId: string) => string | null;
  addLabel: (topicId: string, label: string) => void;
  removeLabel: (topicId: string, index: number) => void;
  setTopicLabels: (topicId: string, labels: string[]) => void;
  setNotes: (topicId: string, plain: string, markdown?: string) => void;
  setHref: (topicId: string, href: string) => void;
  setTopicLink: (topicId: string, targetRef: string | null) => void;
  navigateToTopicLink: (targetRef: string) => boolean;
  setImage: (topicId: string, image: TopicImage | undefined, resource?: ResourceEntry) => void;
  setCallout: (topicId: string, patch: Partial<TopicCallout> | null) => void;
  setEquation: (topicId: string, latex: string | null) => void;
  addAttachment: (topicId: string, attachment: TopicAttachment, resource: ResourceEntry) => void;
  removeAttachment: (topicId: string, attachmentId: string) => void;
  setTopicTask: (topicId: string, patch: Partial<TopicTask> | null) => void;
  setTopicsTask: (topicIds: string[], patch: Partial<TopicTask> | null) => void;
  batchSetTaskStatus: (topicIds: string[], status: TaskStatus) => void;
  addTopicComment: (
    topicId: string,
    content: string,
    author?: string,
    options?: { parentId?: string; sheetId?: string }
  ) => void;
  toggleResolveComment: (topicId: string, commentId: string, sheetId?: string) => void;
  deleteTopicComment: (topicId: string, commentId: string, sheetId?: string) => void;
  insertChildrenFromList: (topicId: string, titles: string[]) => number;

  copySelected: () => void;
  cutSelected: () => void;
  pasteToSelected: (externalText?: string) => void;

  switchSheet: (sheetId: string) => void;
  addSheet: () => void;
  renameSheet: (sheetId: string, title: string) => void;
  duplicateSheet: (sheetId: string) => void;
  deleteSheet: (sheetId: string) => void;
  reorderSheet: (fromIndex: number, toIndex: number) => boolean;
  setSheetConfig: (
    patch: Partial<
      Pick<
        Sheet,
        | 'themeId'
        | 'nodeShape'
        | 'lineStyle'
        | 'rainbowBranches'
        | 'taperedLines'
        | 'sketchMode'
        | 'autoNumbering'
        | 'layoutDensity'
        | 'backgroundColor'
      >
    >
  ) => void;

  openTabFromWorkbook: (
    wb: Workbook,
    docTitle?: string,
    origin?: DocOriginInfo,
    opts?: { forceNew?: boolean; replaceActive?: boolean }
  ) => string;
  switchDocumentTab: (tabId: string) => boolean;
  closeDocumentTab: (tabId: string) => void;
  closeOtherDocumentTabs: (tabId: string) => void;
  closeRightDocumentTabs: (tabId: string) => void;
  reorderDocumentTab: (fromIndex: number, toIndex: number) => boolean;
  hasAnyDirtyTabs: () => boolean;
  getDirtyTabs: () => DocumentTabMeta[];
  saveDocumentTabs: (tabIds: string[]) => Promise<boolean>;
  syncRenamedDocumentPath: (oldPath: string, newPath: string, newTitle?: string) => void;
  loadWorkbook: (wb: Workbook, docTitle?: string, origin?: DocOriginInfo) => void;
  closeCurrentDocument: () => void;
  saveWorkbook: (
    saveAs?: boolean,
    opts?: {
      silent?: boolean;
      targetFolderRelPath?: string;
      forceOverwrite?: boolean;
      targetScope?: 'local' | 'remote';
    }
  ) => Promise<boolean>;
  resolveConflictOverwriteRemote: () => Promise<boolean>;
  resolveConflictLoadRemote: () => Promise<void>;
  resolveConflictSaveCopy: () => Promise<boolean>;
  dismissConflict: () => void;
  createManualSnapshot: () => void;
  restoreFromSnapshotXml: (xmlContent: string, docTitle: string, filePath?: string) => void;
  restoreDraftIfAvailable: () => boolean;
  restoreStartupSession: () => Promise<'draft' | 'last-file' | 'library'>;
  openWorkbookFromPicker: () => Promise<boolean>;
  openWorkspaceFile: (
    targetPath: string,
    spaceIdOverride?: string | null,
    opts?: { silent?: boolean; forceLocal?: boolean; reload?: boolean }
  ) => Promise<boolean>;
  openWorkbookFromBytes: (
    data: Uint8Array | string,
    fileName: string,
    filePath?: string,
    origin?: DocOriginInfo,
    opts?: { silent?: boolean; reload?: boolean }
  ) => Promise<void>;
}

const initialWorkbook = createEmptyWorkbook(t('defaults.centralTopic'));
const initialSheet = getActiveSheetFromWorkbook(initialWorkbook);
const initialTabId = makeId('tab');
const initialTabSnapshot: DocumentTabSnapshot = {
  tabId: initialTabId,
  workbook: initialWorkbook,
  docTitle: t('defaults.untitledMap'),
  dirty: false,
  lastSavedAt: null,
  docOrigin: { scope: 'local' },
  selectedTopicIds: [initialSheet.rootTopic.id],
  viewport: { ...DEFAULT_TAB_VIEWPORT },
  drillRootTopicId: null,
  viewportPreserved: false
};
tabSnapshots.set(initialTabId, initialTabSnapshot);
getTabCommandManager(initialTabId);

function scheduleDraftAndAutoSave(get: () => WorkbookState): void {
  if (draftSaveTimer) clearTimeout(draftSaveTimer);
  draftSaveTimer = setTimeout(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        const s = get();
        if (!s.dirty) {
          localStorage.removeItem(AUTOSAVE_DRAFT_KEY);
          return;
        }
        localStorage.setItem(
          AUTOSAVE_DRAFT_KEY,
          JSON.stringify({
            workbook: s.workbook,
            docTitle: s.docTitle,
            dirty: s.dirty,
            docOrigin: s.docOrigin,
            savedAt: new Date().toISOString()
          })
        );
      }
    } catch {
      // ignore quota error
    }
  }, 800);

  if (autoFileSaveTimer) clearTimeout(autoFileSaveTimer);
  autoFileSaveTimer = setTimeout(() => {
    const s = get();
    const ui = useUIStore.getState();
    const fp = s.workbook.filePath;
    if (
      ui.autoSaveEnabled &&
      s.hasOpenDocument &&
      s.dirty &&
      !s.docOrigin.readOnly &&
      fp &&
      fp.toLowerCase().endsWith('.mm')
    ) {
      void s.saveWorkbook(false, { silent: true });
    }
  }, 2200);
}

export const useWorkbookStore = create<WorkbookState>((set, get) => ({
  tabs: [toDocumentTabMeta(initialTabSnapshot)],
  activeTabId: initialTabId,
  activeTabViewportPreserved: false,
  workbook: initialWorkbook,
  docTitle: t('defaults.untitledMap'),
  hasOpenDocument: true,
  dirty: false,
  lastSavedAt: null,
  docOrigin: { scope: 'local' },
  pendingConflict: null,
  canUndo: false,
  canRedo: false,
  selectedTopicIds: [initialSheet.rootTopic.id],
  selectedBoundary: null,
  selectedSummary: null,
  selectedRelationshipId: null,
  editingTopicId: null,
  clipboardTopics: [],
  clipboardTextSignature: '',
  copiedTopicStyle: null,

  setDocTitle: (docTitle) => {
    set((s) => ({
      docTitle,
      dirty: true,
      tabs: syncActiveTabMetaList(s.tabs, s.activeTabId, { docTitle, dirty: true })
    }));
    scheduleDraftAndAutoSave(get);
  },

  mutate: (reason, updater) => {
    const s = get();
    const cm = getTabCommandManager(s.activeTabId);
    const cur = s.workbook;
    const next = cm.execute(cur, reason, updater);
    if (next === cur) return;
    set((prev) => ({
      workbook: next,
      dirty: true,
      canUndo: cm.canUndo(),
      canRedo: cm.canRedo(),
      tabs: syncActiveTabMetaList(prev.tabs, prev.activeTabId, { dirty: true })
    }));
    emitWorkbookEvent('change');
    emitLocalWorkbookMutation(cur, next);
    scheduleDraftAndAutoSave(get);
  },

  applyRemoteCollabWorkbook: (nextWorkbook) => {
    const curState = get();
    const sheet = getActiveSheetFromWorkbook(nextWorkbook);
    set((s) => {
      const validIds = s.selectedTopicIds.filter((id) =>
        Boolean(findTopicWithParent(sheet.rootTopic, id))
      );
      const keepEditing =
        s.editingTopicId && Boolean(findTopicWithParent(sheet.rootTopic, s.editingTopicId))
          ? s.editingTopicId
          : null;
      return {
        workbook: nextWorkbook,
        selectedTopicIds: validIds.length > 0 ? validIds : [sheet.rootTopic.id],
        editingTopicId: keepEditing
      };
    });
    if (curState.activeTabId) {
      captureActiveTabSnapshot(get());
    }
    emitWorkbookEvent('change');
  },

  undo: () => {
    const curState = get();
    const cm = getTabCommandManager(curState.activeTabId);
    const prevWb = curState.workbook;
    const res = cm.undo(prevWb);
    if (!res.reason) return;
    const sheet = getActiveSheetFromWorkbook(res.state);
    set((s) => {
      const validIds = s.selectedTopicIds.filter((id) =>
        Boolean(findTopicWithParent(sheet.rootTopic, id))
      );
      return {
        workbook: res.state,
        dirty: true,
        canUndo: cm.canUndo(),
        canRedo: cm.canRedo(),
        selectedTopicIds: validIds.length > 0 ? validIds : [sheet.rootTopic.id],
        editingTopicId: null,
        tabs: syncActiveTabMetaList(s.tabs, s.activeTabId, { dirty: true })
      };
    });
    emitWorkbookEvent('change');
    emitLocalWorkbookMutation(prevWb, res.state);
    scheduleDraftAndAutoSave(get);
  },

  redo: () => {
    const curState = get();
    const cm = getTabCommandManager(curState.activeTabId);
    const prevWb = curState.workbook;
    const res = cm.redo(prevWb);
    if (!res.reason) return;
    set((s) => ({
      workbook: res.state,
      dirty: true,
      canUndo: cm.canUndo(),
      canRedo: cm.canRedo(),
      editingTopicId: null,
      tabs: syncActiveTabMetaList(s.tabs, s.activeTabId, { dirty: true })
    }));
    emitWorkbookEvent('change');
    emitLocalWorkbookMutation(prevWb, res.state);
    scheduleDraftAndAutoSave(get);
  },

  selectTopic: (id, additive = false) => {
    set((s) => {
      let nextIds: string[];
      if (additive) {
        nextIds = s.selectedTopicIds.includes(id)
          ? s.selectedTopicIds.filter((x) => x !== id)
          : [...s.selectedTopicIds, id];
        if (nextIds.length === 0) nextIds = [id];
      } else {
        nextIds = [id];
      }
      return {
        selectedTopicIds: nextIds,
        selectedBoundary: null,
        selectedSummary: null,
        selectedRelationshipId: null
      };
    });
    emitWorkbookEvent('selectionChange');
  },

  revealAndSelectTopic: (id) => {
    const sheet = getActiveSheetFromWorkbook(get().workbook);
    const chain = findAncestorChain(sheet.rootTopic, id);
    if (chain && chain.some((anc) => anc.folded)) {
      get().mutate(t('mutations.expandBranch'), (draft) => {
        const ds = getActiveSheetFromWorkbook(draft);
        const draftChain = findAncestorChain(ds.rootTopic, id);
        if (draftChain) {
          for (const anc of draftChain) {
            anc.folded = false;
          }
        }
      });
    }
    get().selectTopic(id, false);
    useUIStore.getState().requestFocusNode(id);
  },

  selectMultiple: (ids) => {
    if (ids.length === 0) return;
    set({
      selectedTopicIds: ids,
      selectedBoundary: null,
      selectedSummary: null,
      selectedRelationshipId: null
    });
    emitWorkbookEvent('selectionChange');
  },

  selectAllTopics: () => {
    const sheet = getActiveSheetFromWorkbook(get().workbook);
    const ids: string[] = [];
    const collectVisible = (tp: Topic, isRoot = false) => {
      ids.push(tp.id);
      if (!isRoot && tp.folded) return;
      for (const c of tp.children?.attached || []) {
        collectVisible(c, false);
      }
      for (const s of tp.children?.summary || []) {
        collectVisible(s, false);
      }
      for (const d of tp.children?.detached || []) {
        collectVisible(d, false);
      }
    };
    collectVisible(sheet.rootTopic, true);
    get().selectMultiple(ids);
    return ids;
  },

  selectBoundary: (parentId, id) => {
    set({
      selectedTopicIds: [],
      selectedBoundary: { parentId, id },
      selectedSummary: null,
      selectedRelationshipId: null
    });
    emitWorkbookEvent('selectionChange');
  },

  selectSummary: (parentId, id) => {
    set({
      selectedTopicIds: [],
      selectedBoundary: null,
      selectedSummary: { parentId, id },
      selectedRelationshipId: null
    });
    emitWorkbookEvent('selectionChange');
  },

  selectRelationship: (id) => {
    set({
      selectedTopicIds: [],
      selectedBoundary: null,
      selectedSummary: null,
      selectedRelationshipId: id
    });
    emitWorkbookEvent('selectionChange');
  },

  clearSelection: () => {
    const rootId = getActiveSheetFromWorkbook(get().workbook).rootTopic.id;
    set({
      selectedTopicIds: [rootId],
      selectedBoundary: null,
      selectedSummary: null,
      selectedRelationshipId: null
    });
    emitWorkbookEvent('selectionChange');
  },

  setEditingTopic: (editingTopicId) => set({ editingTopicId }),

  addChildTopic: (parentId, startEdit = true) => {
    let createdId: string | null = null;
    get().mutate(t('mutations.addChild'), (draft) => {
      const sheet = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(sheet.rootTopic, parentId);
      if (!found) return;
      found.topic.folded = false;
      const child = createTopic(
        found.topic.id === sheet.rootTopic.id
          ? t('defaults.mainBranch')
          : t('defaults.subTopic')
      );
      createdId = child.id;
      found.topic.children.attached.push(child);
    });
    if (createdId) {
      set({
        selectedTopicIds: [createdId],
        selectedBoundary: null,
        selectedSummary: null,
        selectedRelationshipId: null,
        editingTopicId: startEdit ? createdId : null
      });
      emitWorkbookEvent('selectionChange');
      useUIStore.getState().requestFocusNode(createdId);
    }
    return createdId;
  },

  addSiblingTopic: (targetId, before = false, startEdit = true) => {
    const sheet = getActiveSheetFromWorkbook(get().workbook);
    if (targetId === sheet.rootTopic.id) {
      return get().addChildTopic(targetId, startEdit);
    }
    let createdId: string | null = null;
    get().mutate(t('mutations.addSibling'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, targetId);
      if (!found || !found.parent || found.container !== 'attached') return;
      const sibling = createTopic(
        found.parent.id === ds.rootTopic.id
          ? t('defaults.mainBranch')
          : t('defaults.siblingTopic')
      );
      createdId = sibling.id;
      const idx = before ? found.index : found.index + 1;
      found.parent.children.attached.splice(idx, 0, sibling);
    });
    if (createdId) {
      set({
        selectedTopicIds: [createdId],
        selectedBoundary: null,
        selectedSummary: null,
        selectedRelationshipId: null,
        editingTopicId: startEdit ? createdId : null
      });
      emitWorkbookEvent('selectionChange');
      useUIStore.getState().requestFocusNode(createdId);
    }
    return createdId;
  },

  addParentTopic: (targetId) => {
    const sheet = getActiveSheetFromWorkbook(get().workbook);
    if (targetId === sheet.rootTopic.id) return null;
    let createdId: string | null = null;
    get().mutate(t('mutations.addParent'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, targetId);
      if (!found || !found.parent || found.container !== 'attached') return;
      const newParent = createTopic(t('defaults.parentTopic'));
      createdId = newParent.id;
      const [removed] = found.parent.children.attached.splice(found.index, 1, newParent);
      newParent.children.attached.push(removed);
    });
    if (createdId) {
      set({ selectedTopicIds: [createdId], editingTopicId: createdId });
      emitWorkbookEvent('selectionChange');
      useUIStore.getState().requestFocusNode(createdId);
    }
    return createdId;
  },

  addFloatingTopic: (position = { x: -240, y: 200 }, startEdit = true) => {
    const ft = createTopic(t('defaults.floatingTopic'), { position });
    get().mutate(t('mutations.addFloating'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      if (!ds.rootTopic.children.detached) ds.rootTopic.children.detached = [];
      ds.rootTopic.children.detached.push(ft);
    });
    set({
      selectedTopicIds: [ft.id],
      editingTopicId: startEdit ? ft.id : null
    });
    emitWorkbookEvent('selectionChange');
    return ft.id;
  },

  updateTopicTitle: (id, title, opts) => {
    const nextTitle = opts?.allowEmpty ? title : title.trim();
    if (!opts?.allowEmpty && !nextTitle) return;
    get().mutate(t('mutations.editTitle'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, id);
      if (found) found.topic.title = nextTitle;
    });
  },

  deleteSelected: () => {
    const s = get();
    if (s.selectedBoundary) {
      const { parentId, id } = s.selectedBoundary;
      get().mutate(t('mutations.deleteBoundary'), (draft) => {
        const ds = getActiveSheetFromWorkbook(draft);
        const found = findTopicWithParent(ds.rootTopic, parentId);
        if (found?.topic.boundaries) {
          found.topic.boundaries = found.topic.boundaries.filter((b) => b.id !== id);
        }
      });
      set({ selectedBoundary: null });
      return;
    }
    if (s.selectedSummary) {
      const { parentId, id } = s.selectedSummary;
      get().mutate(t('mutations.deleteSummary'), (draft) => {
        const ds = getActiveSheetFromWorkbook(draft);
        const found = findTopicWithParent(ds.rootTopic, parentId);
        if (found?.topic.summaries) {
          const target = found.topic.summaries.find((sm) => sm.id === id);
          found.topic.summaries = found.topic.summaries.filter((sm) => sm.id !== id);
          if (target && found.topic.children.summary) {
            found.topic.children.summary = found.topic.children.summary.filter(
              (st) => st.id !== target.topicId
            );
          }
        }
      });
      set({ selectedSummary: null });
      return;
    }
    if (s.selectedRelationshipId) {
      get().deleteRelationship(s.selectedRelationshipId);
      set({ selectedRelationshipId: null });
      return;
    }

    const sheet = getActiveSheetFromWorkbook(s.workbook);
    const idsToDelete = pruneDescendantTopicIds(
      sheet.rootTopic,
      s.selectedTopicIds.filter((id) => id !== sheet.rootTopic.id)
    );
    if (idsToDelete.length === 0) return;

    let fallbackId = sheet.rootTopic.id;
    get().mutate(t('mutations.deleteTopic'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      for (const id of idsToDelete) {
        const found = findTopicWithParent(ds.rootTopic, id);
        if (!found || !found.parent) continue;
        const siblings = found.parent.children.attached;
        if (found.container === 'attached' && siblings.length > 1) {
          const fallbackIdx = found.index > 0 ? found.index - 1 : 1;
          fallbackId = siblings[fallbackIdx]?.id || found.parent.id;
        } else {
          fallbackId = found.parent.id;
        }

        if (found.container === 'attached') {
          found.parent.children.attached.splice(found.index, 1);
          reconcileRangesAfterRemove(found.parent, found.index);
        } else if (found.container === 'detached' && found.parent.children.detached) {
          found.parent.children.detached.splice(found.index, 1);
        } else if (found.container === 'summary' && found.parent.children.summary) {
          found.parent.children.summary.splice(found.index, 1);
          if (found.parent.summaries) {
            found.parent.summaries = found.parent.summaries.filter((sm) => sm.topicId !== id);
          }
        }
      }
      if (!findTopicWithParent(ds.rootTopic, fallbackId)) {
        fallbackId = ds.rootTopic.id;
      }
      ds.relationships = ds.relationships.filter(
        (r) =>
          Boolean(findTopicWithParent(ds.rootTopic, r.end1Id)) &&
          Boolean(findTopicWithParent(ds.rootTopic, r.end2Id))
      );
    });

    set({ selectedTopicIds: [fallbackId], editingTopicId: null });
    emitWorkbookEvent('selectionChange');
  },

  toggleFold: (id) => {
    get().mutate(t('mutations.toggleFold'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, id);
      if (found) found.topic.folded = !found.topic.folded;
    });
  },

  toggleTopicPitchHidden: (topicId) => {
    const activeSheet = getActiveSheetFromWorkbook(get().workbook);
    if (topicId === activeSheet.rootTopic.id) return false;
    const current = findTopicWithParent(activeSheet.rootTopic, topicId);
    if (!current) return false;

    const nextHidden = current.topic.extensions?.pitchHidden !== true;
    get().mutate(
      nextHidden ? t('mutations.hideInPitch') : t('mutations.showInPitch'),
      (draft) => {
        const ds = getActiveSheetFromWorkbook(draft);
        const found = findTopicWithParent(ds.rootTopic, topicId);
        if (!found) return;
        if (nextHidden) {
          found.topic.extensions = {
            ...(found.topic.extensions || {}),
            pitchHidden: true
          };
        } else if (found.topic.extensions) {
          const rest = { ...found.topic.extensions };
          delete rest.pitchHidden;
          found.topic.extensions = Object.keys(rest).length > 0 ? rest : undefined;
        }
      }
    );
    return nextHidden;
  },

  setFoldOnTopics: (ids, folded) => {
    if (ids.length === 0) return;
    get().mutate(t('mutations.toggleFold'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      for (const id of ids) {
        if (id === ds.rootTopic.id) continue;
        const found = findTopicWithParent(ds.rootTopic, id);
        if (found && found.topic.children.attached.length > 0) {
          found.topic.folded = folded;
        }
      }
    });
  },

  foldAll: (folded) => {
    get().mutate(folded ? t('mutations.foldAll') : t('mutations.unfoldAll'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      walkTopics(ds.rootTopic, (tp, depth) => {
        if (depth >= 1 && tp.children.attached.length > 0) {
          tp.folded = folded;
        }
      });
    });
  },

  foldToLevel: (maxExpandedDepth) => {
    const targetDepth = Number.isFinite(maxExpandedDepth)
      ? Math.max(1, Math.floor(maxExpandedDepth))
      : 1;
    get().mutate(t('mutations.foldToLevel', { level: targetDepth }), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      walkTopics(ds.rootTopic, (tp, depth) => {
        if (depth < targetDepth) {
          if (tp.folded) {
            tp.folded = false;
          }
        } else if (depth === targetDepth && tp.children.attached.length > 0) {
          tp.folded = true;
        }
      });
    });
  },

  moveNode: (sourceId, targetId, position, preferredSide) => {
    let moved = false;
    get().mutate(t('mutations.moveNode'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      moved = moveTopic(ds.rootTopic, sourceId, targetId, position, preferredSide);
    });
    return moved;
  },

  moveNodes: (sourceIds, targetId, position, preferredSide) => {
    const curSheet = getActiveSheetFromWorkbook(get().workbook);
    const curTarget = findTopicWithParent(curSheet.rootTopic, targetId);
    if (!curTarget) return false;
    const curDestParent = position === 'inside' ? curTarget.topic : curTarget.parent;
    if (!curDestParent) return false;

    const prunedIds = pruneDescendantTopicIds(curSheet.rootTopic, sourceIds).filter((id) => {
      if (id === curSheet.rootTopic.id || id === targetId) return false;
      const found = findTopicWithParent(curSheet.rootTopic, id);
      if (!found || !found.parent || found.container === 'summary') return false;
      return canMoveTopic(curSheet.rootTopic, id, curDestParent.id);
    });
    if (prunedIds.length === 0) return false;

    const movedIds: string[] = [];
    get().mutate(t('mutations.moveNode'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      if (position === 'after') {
        let anchorId = targetId;
        for (const id of prunedIds) {
          if (moveTopic(ds.rootTopic, id, anchorId, 'after', preferredSide)) {
            movedIds.push(id);
            anchorId = id;
          }
        }
      } else {
        for (const id of prunedIds) {
          if (moveTopic(ds.rootTopic, id, targetId, position, preferredSide)) {
            movedIds.push(id);
          }
        }
      }
    });

    if (movedIds.length > 0) {
      set({
        selectedTopicIds: movedIds,
        selectedBoundary: null,
        selectedSummary: null,
        selectedRelationshipId: null
      });
      emitWorkbookEvent('selectionChange');
    }
    return movedIds.length > 0;
  },

  reorderSibling: (id, delta) => {
    let moved = false;
    get().mutate(delta < 0 ? t('mutations.moveSiblingUp') : t('mutations.moveSiblingDown'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, id);
      if (!found || !found.parent || found.container !== 'attached') return;
      const arr = found.parent.children.attached;
      const targetIdx = found.index + delta;
      if (targetIdx < 0 || targetIdx >= arr.length) return;
      const [item] = arr.splice(found.index, 1);
      arr.splice(targetIdx, 0, item);
      moved = true;
    });
    if (moved) {
      useUIStore.getState().requestFocusNode(id);
    }
    return moved;
  },

  indentTopic: (id) => {
    let moved = false;
    get().mutate(t('mutations.indent'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, id);
      if (!found || !found.parent || found.container !== 'attached' || found.index <= 0) return;
      const prevSibling = found.parent.children.attached[found.index - 1];
      if (!prevSibling) return;
      moved = moveTopic(ds.rootTopic, id, prevSibling.id, 'inside');
    });
    return moved;
  },

  outdentTopic: (id) => {
    let moved = false;
    get().mutate(t('mutations.outdent'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, id);
      if (!found || !found.parent || found.parent.id === ds.rootTopic.id) return;
      moved = moveTopic(ds.rootTopic, id, found.parent.id, 'after');
    });
    return moved;
  },

  detachToFloating: (id, position) => {
    const sheet = getActiveSheetFromWorkbook(get().workbook);
    if (id === sheet.rootTopic.id) return;
    get().mutate(t('mutations.detachFloating'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, id);
      if (!found || !found.parent || found.container === 'summary') return;
      if (found.container === 'detached') {
        found.topic.position = position;
        return;
      }
      const [removed] = found.parent.children.attached.splice(found.index, 1);
      reconcileRangesAfterRemove(found.parent, found.index);
      removed.position = position;
      if (!ds.rootTopic.children.detached) ds.rootTopic.children.detached = [];
      ds.rootTopic.children.detached.push(removed);
    });
  },

  detachNodesToFloating: (items) => {
    const curSheet = getActiveSheetFromWorkbook(get().workbook);
    const posMap = new Map(items.map((item) => [item.id, item.position]));
    const prunedIds = pruneDescendantTopicIds(
      curSheet.rootTopic,
      items.map((i) => i.id)
    ).filter((id) => {
      if (id === curSheet.rootTopic.id || !posMap.has(id)) return false;
      const found = findTopicWithParent(curSheet.rootTopic, id);
      return Boolean(found && found.parent && found.container !== 'summary');
    });
    if (prunedIds.length === 0) return;

    const updatedIds: string[] = [];
    get().mutate(t('mutations.detachFloating'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      for (const id of prunedIds) {
        const position = posMap.get(id);
        if (!position) continue;
        const found = findTopicWithParent(ds.rootTopic, id);
        if (!found || !found.parent || found.container === 'summary') continue;
        if (found.container === 'detached') {
          found.topic.position = position;
          updatedIds.push(id);
          continue;
        }
        const [removed] = found.parent.children.attached.splice(found.index, 1);
        reconcileRangesAfterRemove(found.parent, found.index);
        removed.position = position;
        if (!ds.rootTopic.children.detached) ds.rootTopic.children.detached = [];
        ds.rootTopic.children.detached.push(removed);
        updatedIds.push(id);
      }
    });

    if (updatedIds.length > 0) {
      set({
        selectedTopicIds: updatedIds,
        selectedBoundary: null,
        selectedSummary: null,
        selectedRelationshipId: null
      });
      emitWorkbookEvent('selectionChange');
    }
  },

  updateFloatingPosition: (id, position) => {
    get().mutate(t('mutations.moveFloating'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, id);
      if (found) found.topic.position = position;
    });
  },

  alignFloatingTopics: (topicIds, mode, layout) => {
    const wb = get().workbook;
    const sheet = getActiveSheetFromWorkbook(wb);
    const detachedList = sheet.rootTopic.children?.detached || [];
    const wantedIds = new Set(topicIds);
    const targetTopics = detachedList.filter((dt) => wantedIds.has(dt.id));
    const minRequired = mode === 'distribute-h' || mode === 'distribute-v' ? 3 : 2;
    if (targetTopics.length < minRequired) return 0;

    const effectiveLayout = layout || computeSheetLayout(sheet);
    const items: FloatingAlignItem[] = targetTopics.map((dt) => {
      const idx = detachedList.indexOf(dt);
      const fallbackPos = dt.position || { x: -260, y: 200 + idx * 80 };
      const layoutNode = effectiveLayout.nodeMap[dt.id];
      return {
        id: dt.id,
        x: layoutNode ? layoutNode.x : fallbackPos.x,
        y: layoutNode ? layoutNode.y : fallbackPos.y,
        width: layoutNode ? layoutNode.width : 120,
        height: layoutNode ? layoutNode.height : 36
      };
    });

    const nextPositions = computeFloatingAlignment(items, mode);
    let updatedCount = 0;

    get().mutate(t('mutations.alignFloating'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      for (const dt of ds.rootTopic.children?.detached || []) {
        const nextPos = nextPositions[dt.id];
        if (!nextPos) continue;
        if (!dt.position || dt.position.x !== nextPos.x || dt.position.y !== nextPos.y) {
          dt.position = { x: nextPos.x, y: nextPos.y };
          updatedCount += 1;
        }
      }
    });

    return updatedCount > 0 ? targetTopics.length : 0;
  },

  toggleBoundaryOnSelected: () => {
    const ids = get().selectedTopicIds;
    if (ids.length === 0) return;

    get().mutate(t('mutations.toggleBoundary'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const topIds = ids.length > 1 ? pruneDescendantTopicIds(ds.rootTopic, ids) : ids;
      if (topIds.length > 1) {
        const infos = topIds.map((id) => findTopicWithParent(ds.rootTopic, id)).filter(Boolean);
        if (infos.length > 1) {
          const parentId = infos[0]!.parent?.id;
          if (parentId && infos.every((i) => i!.parent?.id === parentId && i!.container === 'attached')) {
            const indices = infos.map((i) => i!.index);
            const minIdx = Math.min(...indices);
            const maxIdx = Math.max(...indices);
            const parent = infos[0]!.parent!;
            if (!parent.boundaries) parent.boundaries = [];
            parent.boundaries.push({
              id: makeId('bnd'),
              range: [minIdx, maxIdx],
              title: t('defaults.boundary')
            });
            return;
          }
        }
      }

      const primaryId = topIds[0] || ids[0];
      const found = findTopicWithParent(ds.rootTopic, primaryId);
      if (!found) return;
      if (found.topic.children.attached.length > 0) {
        if (found.topic.boundaries && found.topic.boundaries.length > 0) {
          found.topic.boundaries = [];
        } else {
          found.topic.boundaries = [
            { id: makeId('bnd'), range: [0, found.topic.children.attached.length - 1], title: t('defaults.boundary') }
          ];
        }
      } else if (found.parent && found.container === 'attached') {
        if (!found.parent.boundaries) found.parent.boundaries = [];
        const existingIdx = found.parent.boundaries.findIndex(
          (b) => found.index >= b.range[0] && found.index <= b.range[1]
        );
        if (existingIdx >= 0) {
          found.parent.boundaries.splice(existingIdx, 1);
        } else {
          found.parent.boundaries.push({
            id: makeId('bnd'),
            range: [found.index, found.index],
            title: t('defaults.boundary')
          });
        }
      }
    });
  },

  updateBoundary: (parentId, id, patch) => {
    get().mutate(t('mutations.updateBoundary'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, parentId);
      const b = found?.topic.boundaries?.find((x) => x.id === id);
      if (b) Object.assign(b, patch);
    });
  },

  toggleSummaryOnSelected: () => {
    const ids = get().selectedTopicIds;
    if (ids.length === 0) return;

    get().mutate(t('mutations.toggleSummary'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const topIds = ids.length > 1 ? pruneDescendantTopicIds(ds.rootTopic, ids) : ids;
      if (topIds.length > 1) {
        const infos = topIds.map((id) => findTopicWithParent(ds.rootTopic, id)).filter(Boolean);
        const parentId = infos[0]?.parent?.id;
        if (parentId && infos.every((i) => i!.parent?.id === parentId && i!.container === 'attached')) {
          const indices = infos.map((i) => i!.index);
          const parent = infos[0]!.parent!;
          const sumTopic = createTopic(t('defaults.summary'));
          if (!parent.children.summary) parent.children.summary = [];
          if (!parent.summaries) parent.summaries = [];
          parent.children.summary.push(sumTopic);
          parent.summaries.push({
            id: makeId('sum'),
            range: [Math.min(...indices), Math.max(...indices)],
            topicId: sumTopic.id
          });
          return;
        }
      }

      const primaryId = topIds[0] || ids[0];
      const found = findTopicWithParent(ds.rootTopic, primaryId);
      if (!found) return;
      const targetParent =
        found.topic.children.attached.length > 0 ? found.topic : found.parent;
      if (!targetParent || targetParent.children.attached.length === 0) return;

      if (targetParent.summaries && targetParent.summaries.length > 0) {
        targetParent.summaries = [];
        targetParent.children.summary = [];
      } else {
        const sumTopic = createTopic(t('defaults.summary'));
        if (!targetParent.children.summary) targetParent.children.summary = [];
        targetParent.children.summary.push(sumTopic);
        targetParent.summaries = [
          {
            id: makeId('sum'),
            range: [0, targetParent.children.attached.length - 1],
            topicId: sumTopic.id
          }
        ];
      }
    });
  },

  updateSummary: (parentId, id, patch) => {
    get().mutate(t('mutations.updateSummary'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, parentId);
      const sm = found?.topic.summaries?.find((x) => x.id === id);
      if (sm) Object.assign(sm, patch);
    });
  },

  addRelationship: (end1Id, end2Id) => {
    const id = makeId('rel');
    get().mutate(t('mutations.addRelationship'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      ds.relationships.push({ id, end1Id, end2Id, title: t('defaults.relationship') });
    });
    return id;
  },

  updateRelationship: (id, patch) => {
    get().mutate(t('mutations.updateRelationship'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const rel = ds.relationships.find((r) => r.id === id);
      if (rel) Object.assign(rel, patch);
    });
  },

  deleteRelationship: (id) => {
    get().mutate(t('mutations.deleteRelationship'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      ds.relationships = ds.relationships.filter((r) => r.id !== id);
    });
  },

  setTopicStyle: (ids, patch) => {
    get().mutate(t('mutations.setStyle'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      for (const id of ids) {
        const found = findTopicWithParent(ds.rootTopic, id);
        if (found) {
          const nextStyle: Record<string, unknown> = { ...(found.topic.style || {}) };
          for (const [key, val] of Object.entries(patch)) {
            if (val === undefined) {
              delete nextStyle[key];
            } else {
              nextStyle[key] = val;
            }
          }
          if (Object.keys(nextStyle).length > 0) {
            found.topic.style = nextStyle as TopicStyle;
          } else {
            delete found.topic.style;
          }
        }
      }
    });
  },

  resetTopicStyle: (ids) => {
    get().mutate(t('mutations.resetStyle'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      for (const id of ids) {
        const found = findTopicWithParent(ds.rootTopic, id);
        if (found) delete found.topic.style;
      }
    });
  },

  clearAllNodeShapes: () => {
    let cleared = 0;
    get().mutate(t('mutations.setStyle'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const visit = (node: Topic) => {
        if (node.style && node.style.shape !== undefined) {
          delete node.style.shape;
          if (Object.keys(node.style).length === 0) {
            delete node.style;
          }
          cleared += 1;
        }
        for (const c of node.children.attached) visit(c);
        for (const d of node.children.detached || []) visit(d);
        for (const s of node.children.summary || []) visit(s);
      };
      visit(ds.rootTopic);
    });
    return cleared;
  },

  clearAllNodeLineStyles: () => {
    let cleared = 0;
    get().mutate(t('mutations.setStyle'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const visit = (node: Topic) => {
        if (node.style && node.style.lineStyle !== undefined) {
          delete node.style.lineStyle;
          if (Object.keys(node.style).length === 0) {
            delete node.style;
          }
          cleared += 1;
        }
        for (const c of node.children.attached) visit(c);
        for (const d of node.children.detached || []) visit(d);
        for (const s of node.children.summary || []) visit(s);
      };
      visit(ds.rootTopic);
    });
    return cleared;
  },

  copyTopicStyle: (topicId) => {
    const s = get();
    const sheet = getActiveSheetFromWorkbook(s.workbook);
    const id = topicId || s.selectedTopicIds[0] || sheet.rootTopic.id;
    const found = findTopicWithParent(sheet.rootTopic, id);
    if (!found) return false;
    const cloned: TopicStyle = found.topic.style ? structuredClone(found.topic.style) : {};
    set({ copiedTopicStyle: cloned });
    return true;
  },

  pasteTopicStyle: (ids) => {
    const s = get();
    if (s.copiedTopicStyle === null) return false;
    const sheet = getActiveSheetFromWorkbook(s.workbook);
    const targetIds =
      ids && ids.length > 0
        ? ids
        : s.selectedTopicIds.length > 0
          ? s.selectedTopicIds
          : [sheet.rootTopic.id];
    if (targetIds.length === 0) return false;
    const styleToApply = s.copiedTopicStyle;
    const hasKeys = Object.keys(styleToApply).length > 0;
    get().mutate(t('mutations.pasteStyle'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      for (const id of targetIds) {
        const found = findTopicWithParent(ds.rootTopic, id);
        if (!found) continue;
        if (hasKeys) {
          found.topic.style = structuredClone(styleToApply);
        } else {
          delete found.topic.style;
        }
      }
    });
    return true;
  },

  applyStyleToSiblings: (topicId) => {
    const sheet = getActiveSheetFromWorkbook(get().workbook);
    const found = findTopicWithParent(sheet.rootTopic, topicId);
    if (!found || !found.parent || found.container !== 'attached') return 0;
    const siblingIds = found.parent.children.attached
      .map((c) => c.id)
      .filter((id) => id !== topicId);
    if (siblingIds.length === 0) return 0;
    const srcStyle = found.topic.style ? structuredClone(found.topic.style) : null;
    const hasKeys = Boolean(srcStyle && Object.keys(srcStyle).length > 0);
    get().mutate(t('mutations.syncSiblingStyle'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      for (const id of siblingIds) {
        const target = findTopicWithParent(ds.rootTopic, id);
        if (!target) continue;
        if (hasKeys && srcStyle) {
          target.topic.style = structuredClone(srcStyle);
        } else {
          delete target.topic.style;
        }
      }
    });
    return siblingIds.length;
  },

  applyStyleToSameDepth: (topicId) => {
    const sheet = getActiveSheetFromWorkbook(get().workbook);
    const found = findTopicWithParent(sheet.rootTopic, topicId);
    const chain = findAncestorChain(sheet.rootTopic, topicId);
    if (!found || !chain || found.container === 'detached' || found.container === 'summary') return 0;
    const targetDepth = chain.length;
    const sameDepthIds: string[] = [];
    const walkAttached = (node: Topic, depth: number) => {
      if (depth === targetDepth && node.id !== topicId) {
        sameDepthIds.push(node.id);
      }
      for (const c of node.children?.attached || []) {
        walkAttached(c, depth + 1);
      }
    };
    walkAttached(sheet.rootTopic, 0);
    if (sameDepthIds.length === 0) return 0;
    const srcStyle = found.topic.style ? structuredClone(found.topic.style) : null;
    const hasKeys = Boolean(srcStyle && Object.keys(srcStyle).length > 0);
    get().mutate(t('mutations.syncDepthStyle'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      for (const id of sameDepthIds) {
        const target = findTopicWithParent(ds.rootTopic, id);
        if (!target) continue;
        if (hasKeys && srcStyle) {
          target.topic.style = structuredClone(srcStyle);
        } else {
          delete target.topic.style;
        }
      }
    });
    return sameDepthIds.length;
  },

  setTopicStructure: (id, structure) => {
    get().mutate(t('mutations.setStructure'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, id);
      if (found) found.topic.structure = structure;
    });
  },

  toggleMarker: (topicId, markerId) => {
    const groups = getAllCustomGroups(get().workbook);
    get().mutate(t('mutations.toggleMarker'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, topicId);
      if (!found) return;
      toggleMarkerOnTopic(found.topic, markerId, groups);
      const customGrp = groups.find((g) => g.markers.some((m) => m.id === markerId));
      if (customGrp) {
        const markerDef = customGrp.markers.find((m) => m.id === markerId);
        if (markerDef) {
          if (!draft.embeddedCustomMarkers) draft.embeddedCustomMarkers = [];
          let targetGrp = draft.embeddedCustomMarkers.find((g) => g.id === customGrp.id);
          if (!targetGrp) {
            targetGrp = { ...customGrp, markers: [] };
            draft.embeddedCustomMarkers.push(targetGrp);
          }
          if (!targetGrp.markers.some((m) => m.id === markerDef.id)) {
            targetGrp.markers.push(markerDef);
          }
        }
      }
    });
  },

  cycleMarker: (topicId, markerId) => {
    const groups = getAllCustomGroups(get().workbook);
    let nextId: string | null = null;
    get().mutate(t('mutations.cycleMarker'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, topicId);
      if (!found) return;
      nextId = cycleMarkerOnTopic(found.topic, markerId, groups);
    });
    return nextId;
  },

  addLabel: (topicId, label) => {
    const clean = label.trim();
    if (!clean) return;
    get().mutate(t('mutations.addLabel'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, topicId);
      if (!found) return;
      const cur = found.topic.labels || [];
      if (!cur.includes(clean)) found.topic.labels = [...cur, clean];
    });
  },

  removeLabel: (topicId, index) => {
    get().mutate(t('mutations.removeLabel'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, topicId);
      if (found?.topic.labels) {
        found.topic.labels.splice(index, 1);
      }
    });
  },

  setTopicLabels: (topicId, labels) => {
    const cleaned = Array.from(
      new Set(labels.map((l) => l.trim()).filter(Boolean))
    );
    get().mutate(t('mutations.addLabel'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, topicId);
      if (!found) return;
      if (cleaned.length > 0) {
        found.topic.labels = cleaned;
      } else {
        delete found.topic.labels;
      }
    });
  },

  setNotes: (topicId, plain, markdown) => {
    get().mutate(t('mutations.editNote'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, topicId);
      if (!found) return;
      const content = (markdown ?? plain).trim();
      if (content) {
        found.topic.notes = {
          plain: plain || content,
          markdown: markdown ?? plain
        };
      } else {
        delete found.topic.notes;
      }
    });
  },

  setHref: (topicId, href) => {
    get().mutate(t('mutations.editHref'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, topicId);
      if (!found) return;
      if (href.trim()) found.topic.href = href.trim();
      else delete found.topic.href;
    });
  },

  setTopicLink: (topicId, targetRef) => {
    get().mutate(t('mutations.editTopicLink'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, topicId);
      if (!found) return;
      if (targetRef && targetRef.trim()) found.topic.topicLinkId = targetRef.trim();
      else delete found.topic.topicLinkId;
    });
  },

  navigateToTopicLink: (targetRef) => {
    const parsed = parseTopicLinkRef(targetRef);
    if (!parsed) return false;
    const wb = get().workbook;
    const { sheetId, topicId } = parsed;

    if (sheetId) {
      const targetSheet = wb.sheets.find((s) => s.id === sheetId);
      if (targetSheet && findTopicWithParent(targetSheet.rootTopic, topicId)) {
        if (wb.activeSheetId !== targetSheet.id) {
          get().switchSheet(targetSheet.id);
        }
        get().revealAndSelectTopic(topicId);
        return true;
      }
    }

    // Fallback: search across all sheets by topicId
    for (const s of wb.sheets) {
      if (findTopicWithParent(s.rootTopic, topicId)) {
        if (wb.activeSheetId !== s.id) {
          get().switchSheet(s.id);
        }
        get().revealAndSelectTopic(topicId);
        return true;
      }
    }
    return false;
  },

  setImage: (topicId, image, resource) => {
    get().mutate(t('mutations.editImage'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, topicId);
      if (!found) return;
      if (image) {
        if (resource) draft.resources[image.resourceId] = resource;
        found.topic.image = image;
      } else {
        delete found.topic.image;
      }
    });
  },

  setCallout: (topicId, patch) => {
    get().mutate(t('mutations.editCallout'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, topicId);
      if (!found) return;
      if (patch === null) {
        delete found.topic.callout;
        return;
      }
      const prev = found.topic.callout;
      const nextTitle = patch.title !== undefined ? patch.title : prev?.title || t('defaults.callout');
      if (!nextTitle.trim()) {
        delete found.topic.callout;
        return;
      }
      found.topic.callout = {
        id: prev?.id || makeId('cal'),
        ...prev,
        ...patch,
        title: nextTitle
      };
    });
  },

  setEquation: (topicId, latex) => {
    get().mutate(t('mutations.editEquation'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, topicId);
      if (!found) return;
      if (latex && latex.trim()) {
        found.topic.equation = { latex: latex.trim(), displayMode: true };
      } else {
        delete found.topic.equation;
      }
    });
  },

  addAttachment: (topicId, attachment, resource) => {
    get().mutate(t('mutations.editAttachment'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, topicId);
      if (!found) return;
      draft.resources[attachment.resourceId] = resource;
      if (!found.topic.attachments) found.topic.attachments = [];
      found.topic.attachments.push(attachment);
    });
  },

  removeAttachment: (topicId, attachmentId) => {
    get().mutate(t('mutations.editAttachment'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, topicId);
      if (!found?.topic.attachments) return;
      found.topic.attachments = found.topic.attachments.filter((a) => a.id !== attachmentId);
      if (found.topic.attachments.length === 0) {
        delete found.topic.attachments;
      }
    });
  },

  setTopicTask: (topicId, patch) => {
    get().setTopicsTask([topicId], patch);
  },

  setTopicsTask: (topicIds, patch) => {
    const uniqueIds = Array.from(new Set(topicIds));
    if (uniqueIds.length === 0) return;
    get().mutate(t('mutations.editTask'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      for (const id of uniqueIds) {
        const found = findTopicWithParent(ds.rootTopic, id);
        if (!found) continue;
        applyTaskPatchToTopic(found.topic, patch);
      }
    });
  },

  batchSetTaskStatus: (topicIds, status) => {
    if (topicIds.length === 0) return;
    get().mutate(t('mutations.editTask'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      for (const id of topicIds) {
        const found = findTopicWithParent(ds.rootTopic, id);
        if (!found) continue;
        const prev = found.topic.task || {};
        found.topic.task = {
          ...prev,
          status,
          progress: status === 'done' ? 100 : status === 'todo' ? 0 : prev.progress ?? 50
        };
      }
    });
  },

  addTopicComment: (topicId, content, author = 'Me', options) => {
    const clean = content.trim();
    if (!clean) return;
    get().mutate(t('mutations.editComment'), (draft) => {
      const targetSheet =
        (options?.sheetId && draft.sheets.find((s) => s.id === options.sheetId)) ||
        getActiveSheetFromWorkbook(draft);
      let found = findTopicWithParent(targetSheet.rootTopic, topicId);
      if (!found) {
        for (const s of draft.sheets) {
          if (s.id === targetSheet.id) continue;
          const candidate = findTopicWithParent(s.rootTopic, topicId);
          if (candidate) {
            found = candidate;
            break;
          }
        }
      }
      if (!found) return;
      if (!found.topic.comments) found.topic.comments = [];

      let resolvedParentId: string | undefined;
      if (options?.parentId) {
        const parentCmt = found.topic.comments.find((c) => c.id === options.parentId);
        if (parentCmt) {
          resolvedParentId = parentCmt.parentId || parentCmt.id;
        } else {
          resolvedParentId = options.parentId;
        }
      }

      const mentions = extractMentions(clean);
      found.topic.comments.push({
        id: makeId('cmt'),
        author: author.trim() || 'Me',
        content: clean,
        createdAt: new Date().toISOString(),
        resolved: false,
        ...(mentions.length > 0 ? { mentions } : {}),
        ...(resolvedParentId ? { parentId: resolvedParentId } : {})
      });
    });
  },

  toggleResolveComment: (topicId, commentId, sheetId) => {
    get().mutate(t('mutations.editComment'), (draft) => {
      const targetSheet =
        (sheetId && draft.sheets.find((s) => s.id === sheetId)) ||
        getActiveSheetFromWorkbook(draft);
      let found = findTopicWithParent(targetSheet.rootTopic, topicId);
      if (!found) {
        for (const s of draft.sheets) {
          if (s.id === targetSheet.id) continue;
          const candidate = findTopicWithParent(s.rootTopic, topicId);
          if (candidate) {
            found = candidate;
            break;
          }
        }
      }
      const cmt = found?.topic.comments?.find((c) => c.id === commentId);
      if (cmt) {
        cmt.resolved = !cmt.resolved;
        cmt.updatedAt = new Date().toISOString();
      }
    });
  },

  deleteTopicComment: (topicId, commentId, sheetId) => {
    get().mutate(t('mutations.editComment'), (draft) => {
      const targetSheet =
        (sheetId && draft.sheets.find((s) => s.id === sheetId)) ||
        getActiveSheetFromWorkbook(draft);
      let found = findTopicWithParent(targetSheet.rootTopic, topicId);
      if (!found) {
        for (const s of draft.sheets) {
          if (s.id === targetSheet.id) continue;
          const candidate = findTopicWithParent(s.rootTopic, topicId);
          if (candidate) {
            found = candidate;
            break;
          }
        }
      }
      if (!found?.topic.comments) return;
      found.topic.comments = found.topic.comments.filter(
        (c) => c.id !== commentId && c.parentId !== commentId
      );
      if (found.topic.comments.length === 0) delete found.topic.comments;
    });
  },

  insertChildrenFromList: (topicId, titles) => {
    const cleanTitles = titles.map((s) => s.trim()).filter(Boolean);
    if (cleanTitles.length === 0) return 0;
    get().mutate(t('mutations.addChild'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, topicId);
      if (!found) return;
      found.topic.folded = false;
      for (const title of cleanTitles) {
        found.topic.children.attached.push(createTopic(title));
      }
    });
    return cleanTitles.length;
  },

  copySelected: () => {
    const sheet = getActiveSheetFromWorkbook(get().workbook);
    const topIds = pruneDescendantTopicIds(sheet.rootTopic, get().selectedTopicIds);
    const copied: Topic[] = [];
    for (const id of topIds) {
      const found = findTopicWithParent(sheet.rootTopic, id);
      if (found) copied.push(cloneSubtreeWithNewIds(found.topic));
    }
    if (copied.length > 0) {
      const textSig = serializeTopicsToIndentedText(copied).trim();
      set({ clipboardTopics: copied, clipboardTextSignature: textSig });
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(textSig).catch(() => {
          // ignore permission errors
        });
      }
    }
  },

  cutSelected: () => {
    get().copySelected();
    get().deleteSelected();
  },

  pasteToSelected: (externalText) => {
    const s = get();
    const sheet = getActiveSheetFromWorkbook(s.workbook);
    const targetId = s.selectedTopicIds[0] || sheet.rootTopic.id;

    const cleanExt = externalText?.trim() || '';
    let toInsert: Topic[] = [];

    if (
      s.clipboardTopics.length > 0 &&
      (!cleanExt || cleanExt === s.clipboardTextSignature)
    ) {
      toInsert = s.clipboardTopics.map(cloneSubtreeWithNewIds);
    } else if (cleanExt) {
      toInsert = parseIndentedTextToTopics(cleanExt);
    }
    if (toInsert.length === 0) return;

    get().mutate(t('mutations.pasteTopic'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, targetId);
      if (!found) return;
      found.topic.folded = false;
      found.topic.children.attached.push(...toInsert);
    });
  },

  switchSheet: (sheetId) => {
    const wb = get().workbook;
    const target = wb.sheets.find((s) => s.id === sheetId);
    if (!target) return;
    set({
      workbook: { ...wb, activeSheetId: sheetId },
      selectedTopicIds: [target.rootTopic.id],
      selectedBoundary: null,
      selectedSummary: null,
      selectedRelationshipId: null,
      editingTopicId: null
    });
    useUIStore.getState().setDrillRootTopicId(null);
    emitWorkbookEvent('sheetChange');
    emitWorkbookEvent('selectionChange');
  },

  addSheet: () => {
    const idx = get().workbook.sheets.length + 1;
    const newSheet = createDefaultSheet(t('defaults.sheetName', { n: idx }));
    get().mutate(t('mutations.addSheet'), (draft) => {
      draft.sheets.push(newSheet);
      draft.activeSheetId = newSheet.id;
    });
    set({ selectedTopicIds: [newSheet.rootTopic.id], editingTopicId: null });
    emitWorkbookEvent('sheetChange');
  },

  renameSheet: (sheetId, title) => {
    const clean = title.trim();
    if (!clean) return;
    get().mutate(t('mutations.renameSheet'), (draft) => {
      const s = draft.sheets.find((x) => x.id === sheetId);
      if (s) s.title = clean;
    });
  },

  duplicateSheet: (sheetId) => {
    const src = get().workbook.sheets.find((x) => x.id === sheetId);
    if (!src) return;
    const dup: Sheet = {
      ...structuredClone(src),
      id: makeId('sheet'),
      title: t('defaults.sheetCopy', { title: src.title }),
      rootTopic: cloneSubtreeWithNewIds(src.rootTopic),
      relationships: []
    };
    get().mutate(t('mutations.duplicateSheet'), (draft) => {
      draft.sheets.push(dup);
      draft.activeSheetId = dup.id;
    });
    set({ selectedTopicIds: [dup.rootTopic.id] });
    emitWorkbookEvent('sheetChange');
  },

  deleteSheet: (sheetId) => {
    if (get().workbook.sheets.length <= 1) return;
    let nextActiveId = '';
    let nextRootId = '';
    get().mutate(t('mutations.deleteSheet'), (draft) => {
      const idx = draft.sheets.findIndex((s) => s.id === sheetId);
      if (idx === -1) return;
      draft.sheets.splice(idx, 1);
      const fallback = draft.sheets[Math.max(0, idx - 1)];
      draft.activeSheetId = fallback.id;
      nextActiveId = fallback.id;
      nextRootId = fallback.rootTopic.id;
    });
    if (nextActiveId) {
      set({ selectedTopicIds: [nextRootId] });
      emitWorkbookEvent('sheetChange');
    }
  },

  reorderSheet: (fromIndex, toIndex) => {
    const len = get().workbook.sheets.length;
    if (
      len < 2 ||
      !Number.isInteger(fromIndex) ||
      !Number.isInteger(toIndex) ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= len ||
      toIndex >= len ||
      fromIndex === toIndex
    ) {
      return false;
    }
    get().mutate(t('mutations.reorderSheet'), (draft) => {
      const [moved] = draft.sheets.splice(fromIndex, 1);
      if (moved) {
        draft.sheets.splice(toIndex, 0, moved);
      }
    });
    emitWorkbookEvent('sheetChange');
    return true;
  },

  setSheetConfig: (patch) => {
    get().mutate(t('mutations.updateSheetConfig'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      Object.assign(ds, patch);
    });
  },

  openTabFromWorkbook: (wb, docTitle, origin, opts) => {
    const sheet = getActiveSheetFromWorkbook(wb);
    const derivedTitle =
      docTitle ||
      (wb.filePath
        ? wb.filePath.split(/[/\\]/).pop()?.replace(/\.[^.]+$/, '')
        : undefined) ||
      sheet.rootTopic.title ||
      t('defaults.untitledMap');

    if (wb.embeddedCustomMarkers && wb.embeddedCustomMarkers.length > 0) {
      useMarkerStore.getState().archiveImportedGroups(wb.embeddedCustomMarkers);
    }

    const adapter = getPlatformAdapter();
    const resolvedOrigin: DocOriginInfo =
      origin ??
      (adapter.kind === 'server'
        ? { scope: 'remote' }
        : { scope: 'local' });

    const cur = get();
    const syncedTabs = captureActiveTabSnapshot(cur, { markViewportPreserved: true });

    // Deduplicate already-open file by filePath + scope + spaceId unless forced/replacing
    if (!opts?.forceNew && !opts?.replaceActive && wb.filePath && wb.filePath.trim()) {
      const existingId = findMatchingTabId(syncedTabs, {
        filePath: wb.filePath,
        scope: resolvedOrigin.scope,
        spaceId: resolvedOrigin.spaceId,
        serverId: resolvedOrigin.serverId
      });
      if (existingId) {
        if (existingId !== cur.activeTabId) {
          get().switchDocumentTab(existingId);
        }
        return existingId;
      }
    }

    const canReuseOnlyBlankTab =
      !opts?.forceNew &&
      cur.hasOpenDocument &&
      syncedTabs.length === 1 &&
      Boolean(cur.activeTabId) &&
      (() => {
        const cm = getTabCommandManager(cur.activeTabId);
        return isReusableBlankTab(
          { dirty: cur.dirty, filePath: cur.workbook.filePath },
          cm.canUndo(),
          cm.canRedo()
        );
      })();

    const shouldReplaceActive =
      Boolean(cur.hasOpenDocument && cur.activeTabId) &&
      (Boolean(opts?.replaceActive) || canReuseOnlyBlankTab);

    const targetTabId = shouldReplaceActive ? cur.activeTabId! : makeId('tab');
    const cm = getTabCommandManager(targetTabId);
    cm.clear();

    const newSnapshot: DocumentTabSnapshot = {
      tabId: targetTabId,
      workbook: wb,
      docTitle: derivedTitle,
      dirty: false,
      lastSavedAt: null,
      docOrigin: resolvedOrigin,
      selectedTopicIds: [sheet.rootTopic.id],
      viewport: { ...DEFAULT_TAB_VIEWPORT },
      drillRootTopicId: null,
      viewportPreserved: false
    };
    tabSnapshots.set(targetTabId, newSnapshot);

    const newMeta = toDocumentTabMeta(newSnapshot);
    const nextTabs = shouldReplaceActive
      ? syncedTabs.map((tab) => (tab.tabId === targetTabId ? newMeta : tab))
      : [...syncedTabs, newMeta];

    set({
      tabs: nextTabs,
      activeTabId: targetTabId,
      activeTabViewportPreserved: false,
      workbook: wb,
      docTitle: derivedTitle,
      hasOpenDocument: true,
      dirty: false,
      lastSavedAt: null,
      docOrigin: resolvedOrigin,
      pendingConflict: null,
      canUndo: false,
      canRedo: false,
      selectedTopicIds: [sheet.rootTopic.id],
      selectedBoundary: null,
      selectedSummary: null,
      selectedRelationshipId: null,
      editingTopicId: null
    });

    const ui = useUIStore.getState();
    ui.setDrillRootTopicId(null);
    ui.setViewport({ ...DEFAULT_TAB_VIEWPORT });
    resetTransientOverlaysForTabSwitch();
    emitWorkbookEvent('change');
    emitWorkbookEvent('sheetChange');
    emitWorkbookEvent('selectionChange');
    clearUnsavedDraft();
    if (wb.filePath && wb.filePath.trim()) {
      writeLastOpenedFile({
        filePath: wb.filePath,
        scope: resolvedOrigin.scope,
        serverId: resolvedOrigin.serverId,
        spaceId: resolvedOrigin.spaceId ?? null,
        updatedAt: new Date().toISOString()
      });
    }
    return targetTabId;
  },

  switchDocumentTab: (tabId) => {
    const s = get();
    if (!tabId) return false;
    if (s.activeTabId === tabId && s.hasOpenDocument) return true;
    const exists = s.tabs.some((tab) => tab.tabId === tabId);
    const targetSnap = tabSnapshots.get(tabId);
    if (!exists || !targetSnap) return false;

    const syncedTabs = captureActiveTabSnapshot(s, { markViewportPreserved: true });
    const targetCm = getTabCommandManager(tabId);
    const targetSheet = getActiveSheetFromWorkbook(targetSnap.workbook);
    const validSelectedIds = targetSnap.selectedTopicIds.filter((id) =>
      Boolean(findTopicWithParent(targetSheet.rootTopic, id))
    );

    set({
      tabs: syncedTabs,
      activeTabId: tabId,
      activeTabViewportPreserved: Boolean(targetSnap.viewportPreserved),
      workbook: targetSnap.workbook,
      docTitle: targetSnap.docTitle,
      hasOpenDocument: true,
      dirty: targetSnap.dirty,
      lastSavedAt: targetSnap.lastSavedAt,
      docOrigin: targetSnap.docOrigin,
      pendingConflict: null,
      canUndo: targetCm.canUndo(),
      canRedo: targetCm.canRedo(),
      selectedTopicIds:
        validSelectedIds.length > 0 ? validSelectedIds : [targetSheet.rootTopic.id],
      selectedBoundary: null,
      selectedSummary: null,
      selectedRelationshipId: null,
      editingTopicId: null
    });

    const ui = useUIStore.getState();
    ui.setViewport(targetSnap.viewport);
    ui.setDrillRootTopicId(targetSnap.drillRootTopicId);
    resetTransientOverlaysForTabSwitch();

    if (targetSnap.workbook.filePath && targetSnap.workbook.filePath.trim()) {
      writeLastOpenedFile({
        filePath: targetSnap.workbook.filePath,
        scope: targetSnap.docOrigin.scope,
        serverId: targetSnap.docOrigin.serverId,
        spaceId: targetSnap.docOrigin.spaceId ?? null,
        updatedAt: new Date().toISOString()
      });
    }

    emitWorkbookEvent('change');
    emitWorkbookEvent('sheetChange');
    emitWorkbookEvent('selectionChange');
    return true;
  },

  closeDocumentTab: (tabId) => {
    const s = get();
    if (!s.tabs.some((tab) => tab.tabId === tabId)) return;

    const syncedTabs =
      tabId === s.activeTabId
        ? s.tabs
        : captureActiveTabSnapshot(s, { markViewportPreserved: false });
    const nextActiveId = resolveNextActiveTabIdAfterClose(syncedTabs, tabId, s.activeTabId);
    const remainingTabs = syncedTabs.filter((tab) => tab.tabId !== tabId);

    deleteTabResources(tabId);

    if (remainingTabs.length === 0 || !nextActiveId) {
      if (autoFileSaveTimer) {
        clearTimeout(autoFileSaveTimer);
        autoFileSaveTimer = null;
      }
      clearUnsavedDraft();
      writeLastOpenedFile(null);

      const blankWb = createEmptyWorkbook(t('defaults.centralTopic'));
      set({
        tabs: [],
        activeTabId: null,
        activeTabViewportPreserved: false,
        workbook: blankWb,
        docTitle: t('defaults.untitledMap'),
        hasOpenDocument: false,
        dirty: false,
        lastSavedAt: null,
        docOrigin: { scope: 'local' },
        pendingConflict: null,
        canUndo: false,
        canRedo: false,
        selectedTopicIds: [],
        selectedBoundary: null,
        selectedSummary: null,
        selectedRelationshipId: null,
        editingTopicId: null
      });

      const ui = useUIStore.getState();
      ui.setDrillRootTopicId(null);
      ui.setViewport({ ...DEFAULT_TAB_VIEWPORT });
      resetTransientOverlaysForTabSwitch();
      ui.setSearchOpen(false);
      ui.setFilterOpen(false);
      ui.setZenMode(false);
      if (ui.pitchModeOpen) {
        ui.closePitchMode();
      }

      emitWorkbookEvent('change');
      emitWorkbookEvent('sheetChange');
      emitWorkbookEvent('selectionChange');
      return;
    }

    if (tabId !== s.activeTabId) {
      set({ tabs: remainingTabs });
      return;
    }

    const nextSnap = tabSnapshots.get(nextActiveId);
    if (!nextSnap) {
      set({ tabs: remainingTabs, activeTabId: nextActiveId });
      return;
    }

    const nextCm = getTabCommandManager(nextActiveId);
    const nextSheet = getActiveSheetFromWorkbook(nextSnap.workbook);
    const validSelectedIds = nextSnap.selectedTopicIds.filter((id) =>
      Boolean(findTopicWithParent(nextSheet.rootTopic, id))
    );

    set({
      tabs: remainingTabs,
      activeTabId: nextActiveId,
      activeTabViewportPreserved: Boolean(nextSnap.viewportPreserved),
      workbook: nextSnap.workbook,
      docTitle: nextSnap.docTitle,
      hasOpenDocument: true,
      dirty: nextSnap.dirty,
      lastSavedAt: nextSnap.lastSavedAt,
      docOrigin: nextSnap.docOrigin,
      pendingConflict: null,
      canUndo: nextCm.canUndo(),
      canRedo: nextCm.canRedo(),
      selectedTopicIds:
        validSelectedIds.length > 0 ? validSelectedIds : [nextSheet.rootTopic.id],
      selectedBoundary: null,
      selectedSummary: null,
      selectedRelationshipId: null,
      editingTopicId: null
    });

    const ui = useUIStore.getState();
    ui.setViewport(nextSnap.viewport);
    ui.setDrillRootTopicId(nextSnap.drillRootTopicId);
    resetTransientOverlaysForTabSwitch();

    if (nextSnap.workbook.filePath && nextSnap.workbook.filePath.trim()) {
      writeLastOpenedFile({
        filePath: nextSnap.workbook.filePath,
        scope: nextSnap.docOrigin.scope,
        serverId: nextSnap.docOrigin.serverId,
        spaceId: nextSnap.docOrigin.spaceId ?? null,
        updatedAt: new Date().toISOString()
      });
    } else {
      writeLastOpenedFile(null);
    }

    emitWorkbookEvent('change');
    emitWorkbookEvent('sheetChange');
    emitWorkbookEvent('selectionChange');
  },

  closeOtherDocumentTabs: (tabId) => {
    const s = get();
    if (!s.tabs.some((tab) => tab.tabId === tabId)) return;
    if (s.activeTabId !== tabId) {
      get().switchDocumentTab(tabId);
    }
    const latest = get();
    for (const tab of latest.tabs) {
      if (tab.tabId !== tabId) {
        deleteTabResources(tab.tabId);
      }
    }
    set({
      tabs: latest.tabs.filter((tab) => tab.tabId === tabId),
      activeTabId: tabId
    });
  },

  closeRightDocumentTabs: (tabId) => {
    const s = get();
    const idx = s.tabs.findIndex((tab) => tab.tabId === tabId);
    if (idx === -1 || idx >= s.tabs.length - 1) return;
    const toClose = s.tabs.slice(idx + 1);
    const closingActive = toClose.some((tab) => tab.tabId === s.activeTabId);
    if (closingActive) {
      get().switchDocumentTab(tabId);
    }
    for (const tab of toClose) {
      deleteTabResources(tab.tabId);
    }
    const latest = get();
    set({
      tabs: latest.tabs.slice(0, idx + 1)
    });
  },

  reorderDocumentTab: (fromIndex, toIndex) => {
    const tabs = get().tabs;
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
      return false;
    }
    const reordered = reorderDocumentTabs(tabs, fromIndex, toIndex);
    set({ tabs: reordered });
    return true;
  },

  hasAnyDirtyTabs: () => {
    const s = get();
    if (!s.hasOpenDocument && s.tabs.length === 0) return false;
    return s.dirty || s.tabs.some((tab) => tab.tabId !== s.activeTabId && tab.dirty);
  },

  getDirtyTabs: () => {
    const s = get();
    return s.tabs
      .map((tab) =>
        tab.tabId === s.activeTabId
          ? { ...tab, docTitle: s.docTitle, filePath: s.workbook.filePath, dirty: s.dirty }
          : tab
      )
      .filter((tab) => tab.dirty);
  },

  saveDocumentTabs: async (tabIds) => {
    const uniqueIds = Array.from(new Set(tabIds));
    for (const tabId of uniqueIds) {
      const s = get();
      const tab = s.tabs.find((item) => item.tabId === tabId);
      if (!tab) continue;
      const isTabDirty = tab.tabId === s.activeTabId ? s.dirty : tab.dirty;
      if (!isTabDirty) continue;
      if (s.activeTabId !== tabId) {
        get().switchDocumentTab(tabId);
      }
      const ok = await get().saveWorkbook(false);
      if (!ok) return false;
    }
    return true;
  },

  syncRenamedDocumentPath: (oldPath, newPath, newTitle) => {
    const normOld = normalizeTabFilePath(oldPath);
    const normNew = normalizeTabFilePath(newPath);
    if (!normOld || !normNew) return;

    const remapPath = (fp?: string): { nextPath: string; exact: boolean } | null => {
      const norm = normalizeTabFilePath(fp);
      if (!norm) return null;
      if (norm === normOld) return { nextPath: newPath, exact: true };
      if (norm.startsWith(`${normOld}/`)) {
        const suffix = norm.slice(normOld.length);
        return { nextPath: `${normNew}${suffix}`, exact: false };
      }
      return null;
    };

    const s = get();
    let activeChanged = false;
    let nextActiveWb = s.workbook;
    let nextActiveTitle = s.docTitle;

    const nextTabs = s.tabs.map((tab) => {
      const curPath = tab.tabId === s.activeTabId ? s.workbook.filePath : tab.filePath;
      const remapped = remapPath(curPath);
      if (!remapped) return tab;
      const derivedTitle =
        remapped.exact && newTitle ? newTitle : tab.docTitle;
      const snap = tabSnapshots.get(tab.tabId);
      if (snap) {
        tabSnapshots.set(tab.tabId, {
          ...snap,
          docTitle: derivedTitle,
          workbook: { ...snap.workbook, filePath: remapped.nextPath }
        });
      }
      if (tab.tabId === s.activeTabId) {
        activeChanged = true;
        nextActiveWb = { ...s.workbook, filePath: remapped.nextPath };
        nextActiveTitle = remapped.exact && newTitle ? newTitle : s.docTitle;
      }
      return {
        ...tab,
        filePath: remapped.nextPath,
        docTitle: derivedTitle
      };
    });

    if (activeChanged) {
      set({
        tabs: nextTabs,
        workbook: nextActiveWb,
        docTitle: nextActiveTitle
      });
    } else {
      set({ tabs: nextTabs });
    }
  },

  loadWorkbook: (wb, docTitle, origin) => {
    get().openTabFromWorkbook(wb, docTitle, origin, { replaceActive: true });
  },

  closeCurrentDocument: () => {
    const s = get();
    if (s.activeTabId) {
      get().closeDocumentTab(s.activeTabId);
      return;
    }
    if (autoFileSaveTimer) {
      clearTimeout(autoFileSaveTimer);
      autoFileSaveTimer = null;
    }
    clearUnsavedDraft();
    writeLastOpenedFile(null);
    const blankWb = createEmptyWorkbook(t('defaults.centralTopic'));
    set({
      tabs: [],
      activeTabId: null,
      activeTabViewportPreserved: false,
      workbook: blankWb,
      docTitle: t('defaults.untitledMap'),
      hasOpenDocument: false,
      dirty: false,
      lastSavedAt: null,
      docOrigin: { scope: 'local' },
      pendingConflict: null,
      canUndo: false,
      canRedo: false,
      selectedTopicIds: [],
      selectedBoundary: null,
      selectedSummary: null,
      selectedRelationshipId: null,
      editingTopicId: null
    });
  },

  saveWorkbook: async (saveAs = false, opts) => {
    const s = get();
    const savingTabId = s.activeTabId;
    const savedWorkbookRef = s.workbook;
    const savedDocTitleRef = s.docTitle;
    const adapter = getPlatformAdapter();
    const remoteState = useRemoteServerStore.getState();
    const availableCustomGroups = getAllCustomGroups(s.workbook);
    const includeHook = useUIStore.getState().mmIncludeHookDefault;
    const xml = exportToFreeMindMM(s.workbook, {
      includeHook,
      availableCustomGroups
    });

    const targetFolderRelPath =
      opts?.targetFolderRelPath ??
      (!s.workbook.filePath ? useWorkspaceStore.getState().activeFolderRelPath : undefined);

    const isDesktopRemoteTarget =
      adapter.kind === 'electron' &&
      remoteState.isRemoteConnected() &&
      (opts?.targetScope === 'remote' ||
        (!opts?.targetScope &&
          ((!saveAs && s.docOrigin.scope === 'remote') ||
            ((saveAs || !s.workbook.filePath) && remoteState.activeWorkspaceScope === 'remote'))));

    const isAnyRemoteTarget = isDesktopRemoteTarget || adapter.kind === 'server';
    const targetSpaceId = isAnyRemoteTarget
      ? !saveAs && s.docOrigin.scope === 'remote'
        ? (s.docOrigin.spaceId ?? null)
        : remoteState.activeRemoteSpaceId
      : null;
    const targetTeamSpace = targetSpaceId
      ? remoteState.teamSpaces.find((sp) => sp.id === targetSpaceId) || null
      : null;
    const targetSpaceName = targetTeamSpace?.name || (targetSpaceId ? s.docOrigin.spaceName : undefined);

    if (
      isAnyRemoteTarget &&
      ((!saveAs && s.docOrigin.scope === 'remote' && s.docOrigin.readOnly) ||
        (targetTeamSpace && !targetTeamSpace.canWrite))
    ) {
      if (!opts?.silent) {
        useUIStore.getState().showToast(t('teamSpaces.readOnlySaveHint'));
      }
      return false;
    }

    const expectedEtag = opts?.forceOverwrite || saveAs ? undefined : s.docOrigin.etag;

    const handleConflictError = async (
      conflictErr: RemoteConflictError,
      remoteRelPath: string
    ): Promise<false> => {
      const client = remoteState.getConnectedClient();
      let remoteXml = '';
      let remoteEtag = conflictErr.serverEtag;
      let remoteUpdatedAt = conflictErr.serverUpdatedAt;
      let diff: WorkbookDiffSummary = {
        addedCount: 0,
        removedCount: 0,
        modifiedCount: 0,
        entries: []
      };

      if (client) {
        try {
          const latest = await client.readFileWithMeta(remoteRelPath, targetSpaceId);
          remoteXml = new TextDecoder().decode(latest.data);
          remoteEtag = latest.etag || remoteEtag;
          remoteUpdatedAt = latest.updatedAt || remoteUpdatedAt;
          const remoteWb = importFromFreeMindMM(remoteXml, remoteRelPath);
          diff = diffWorkbooks(remoteWb, s.workbook);
        } catch {
          // show conflict modal even if diff preview couldn't be parsed
        }
      }

      set({
        pendingConflict: {
          filePath: remoteRelPath,
          docTitle: s.docTitle,
          serverId: s.docOrigin.serverId || remoteState.activeServerId || undefined,
          spaceId: targetSpaceId,
          spaceName: targetSpaceName,
          localXml: xml,
          localEtag: s.docOrigin.etag,
          remoteXml,
          remoteEtag,
          remoteUpdatedAt,
          diff
        }
      });
      useUIStore.getState().openModal('syncConflict');
      return false;
    };

    try {
      let res: { savedName: string; filePath?: string; etag?: string } | null = null;
      let nextOrigin: DocOriginInfo = { scope: 'local' };

      if (isDesktopRemoteTarget) {
        const client = remoteState.getConnectedClient();
        if (!client) {
          useUIStore.getState().showToast(t('remote.notConnected'));
          return false;
        }
        const profile = remoteState.getActiveProfile();
        const cleanBase = s.docTitle.replace(/\.[^./\\]+$/, '').trim() || '未命名导图';
        const cleanLeaf = `${cleanBase}.mm`;
        let finalRelPath = cleanLeaf;

        if (s.workbook.filePath && s.docOrigin.scope === 'remote' && !saveAs) {
          const parts = s.workbook.filePath.split('/');
          const parentDir = parts.slice(0, -1).join('/');
          const oldLeaf = parts[parts.length - 1];
          finalRelPath = parentDir ? `${parentDir}/${cleanLeaf}` : cleanLeaf;
          if (s.workbook.filePath.toLowerCase().endsWith('.mm') && oldLeaf !== cleanLeaf) {
            try {
              const renamed = await client.renameEntry(
                s.workbook.filePath,
                cleanLeaf,
                targetSpaceId
              );
              finalRelPath = renamed.newPath;
            } catch {
              // fallback to writing directly
            }
          }
        } else if (targetFolderRelPath) {
          const cleanFolder = targetFolderRelPath.replace(/^\/+|\/+$/g, '');
          finalRelPath = cleanFolder ? `${cleanFolder}/${cleanLeaf}` : cleanLeaf;
        }

        try {
          const saved = await client.writeFile(finalRelPath, xml, {
            expectedEtag,
            spaceId: targetSpaceId
          });
          res = {
            savedName: finalRelPath.split('/').pop() || cleanLeaf,
            filePath: finalRelPath,
            etag: saved.etag
          };
          nextOrigin = {
            scope: 'remote',
            serverId: profile?.id,
            serverName: profile?.name,
            spaceId: targetSpaceId,
            spaceName: targetSpaceName,
            readOnly: false,
            etag: saved.etag
          };
        } catch (err) {
          if (err instanceof RemoteConflictError) {
            return await handleConflictError(err, finalRelPath);
          }
          throw err;
        }
      } else {
        try {
          res = await adapter.saveFile(`${s.docTitle}.mm`, xml, {
            existingPath: s.workbook.filePath,
            saveAs,
            ext: '.mm',
            mimeType: 'application/xml;charset=utf-8',
            targetFolderRelPath,
            expectedEtag: adapter.kind === 'server' ? expectedEtag : undefined,
            spaceId: adapter.kind === 'server' ? targetSpaceId : undefined
          });
          nextOrigin =
            adapter.kind === 'server'
              ? {
                  scope: 'remote',
                  spaceId: targetSpaceId,
                  spaceName: targetSpaceName,
                  readOnly: false,
                  etag: res?.etag
                }
              : { scope: 'local' };
        } catch (err) {
          if (err instanceof RemoteConflictError) {
            const fallbackPath = s.workbook.filePath || `${s.docTitle}.mm`;
            return await handleConflictError(err, fallbackPath);
          }
          throw err;
        }
      }

      if (!res) return false;

      const nowIso = new Date().toISOString();
      const savedFilePath = res.filePath || res.savedName;
      const nextTitle = res.savedName.replace(/\.[^.]+$/, '');
      const savedWbForSnapshot: Workbook = {
        ...savedWorkbookRef,
        filePath: savedFilePath,
        sourceFormat: 'mm'
      };

      const latest = get();
      const tabStillExists = Boolean(
        savingTabId && latest.tabs.some((tab) => tab.tabId === savingTabId)
      );

      if (tabStillExists && savingTabId) {
        if (latest.activeTabId === savingTabId) {
          const editedInFlight =
            latest.workbook !== savedWorkbookRef || latest.docTitle !== savedDocTitleRef;
          const mergedWb: Workbook = {
            ...latest.workbook,
            filePath: savedFilePath,
            sourceFormat: 'mm'
          };
          const finalTitle =
            latest.docTitle !== savedDocTitleRef ? latest.docTitle : nextTitle;
          const finalDirty = editedInFlight;

          set((prev) => ({
            dirty: finalDirty,
            lastSavedAt: nowIso,
            docTitle: finalTitle,
            docOrigin: nextOrigin,
            pendingConflict: null,
            workbook: mergedWb,
            tabs: syncActiveTabMetaList(prev.tabs, savingTabId, {
              docTitle: finalTitle,
              filePath: savedFilePath,
              dirty: finalDirty,
              docOrigin: nextOrigin,
              lastSavedAt: nowIso
            })
          }));
          captureActiveTabSnapshot(get());
          if (!finalDirty) {
            clearUnsavedDraft();
          }
          if (savedFilePath && savedFilePath.trim()) {
            writeLastOpenedFile({
              filePath: savedFilePath,
              scope: nextOrigin.scope,
              serverId: nextOrigin.serverId,
              spaceId: nextOrigin.spaceId ?? null,
              updatedAt: nowIso
            });
          }
        } else {
          const bgSnap = tabSnapshots.get(savingTabId);
          const bgEditedInFlight = Boolean(
            bgSnap &&
              (bgSnap.workbook !== savedWorkbookRef || bgSnap.docTitle !== savedDocTitleRef)
          );
          const bgFinalTitle =
            bgSnap && bgSnap.docTitle !== savedDocTitleRef ? bgSnap.docTitle : nextTitle;
          const bgMergedWb: Workbook = bgSnap
            ? {
                ...bgSnap.workbook,
                filePath: savedFilePath,
                sourceFormat: 'mm'
              }
            : savedWbForSnapshot;

          if (bgSnap) {
            tabSnapshots.set(savingTabId, {
              ...bgSnap,
              workbook: bgMergedWb,
              docTitle: bgFinalTitle,
              dirty: bgEditedInFlight,
              lastSavedAt: nowIso,
              docOrigin: nextOrigin
            });
          }

          set((prev) => ({
            tabs: prev.tabs.map((tab) =>
              tab.tabId === savingTabId
                ? {
                    ...tab,
                    docTitle: bgFinalTitle,
                    filePath: savedFilePath,
                    dirty: bgEditedInFlight,
                    docOrigin: nextOrigin,
                    lastSavedAt: nowIso
                  }
                : tab
            )
          }));
        }
      }

      useWorkspaceStore.getState().recordSnapshot(savedWbForSnapshot, nextTitle, xml, { source: 'manual' });
      void useWorkspaceStore.getState().refreshWorkspace();

      // If saved locally on Desktop and mindmaps bidirectional sync is enabled, sync to self-hosted
      if (
        nextOrigin.scope === 'local' &&
        adapter.kind === 'electron' &&
        useUIStore.getState().accountFeaturesEnabled &&
        remoteState.isRemoteConnected() &&
        remoteState.getAssetPolicy('mindmaps') === 'sync'
      ) {
        void remoteState.runMindmapsBidirectionalSync().then(() => {
          void useWorkspaceStore.getState().refreshWorkspace();
        });
      }

      if (!opts?.silent) {
        useUIStore.getState().showToast(t('toasts.saved', { name: res.savedName }));
      }
      return true;
    } catch (err) {
      if (!opts?.silent) {
        useUIStore
          .getState()
          .showToast(err instanceof Error ? err.message : t('toasts.serverLoadFailed'));
      }
      return false;
    }
  },

  resolveConflictOverwriteRemote: async () => {
    const ok = await get().saveWorkbook(false, {
      forceOverwrite: true,
      targetScope: 'remote'
    });
    if (ok) {
      useUIStore.getState().closeModal();
    }
    return ok;
  },

  resolveConflictLoadRemote: async () => {
    const conflict = get().pendingConflict;
    if (!conflict) return;
    const remoteState = useRemoteServerStore.getState();
    const profile = remoteState.getActiveProfile();

    if (conflict.remoteXml) {
      await get().openWorkbookFromBytes(
        conflict.remoteXml,
        conflict.filePath.split('/').pop() || `${conflict.docTitle}.mm`,
        conflict.filePath,
        {
          scope: 'remote',
          serverId: conflict.serverId || profile?.id,
          serverName: profile?.name,
          spaceId: conflict.spaceId ?? null,
          spaceName: conflict.spaceName,
          readOnly: false,
          etag: conflict.remoteEtag
        },
        { reload: true }
      );
    } else {
      await get().openWorkspaceFile(conflict.filePath, conflict.spaceId, { reload: true });
    }
    set({ pendingConflict: null });
    useUIStore.getState().closeModal();
  },

  resolveConflictSaveCopy: async () => {
    const conflict = get().pendingConflict;
    if (!conflict) return false;
    const now = new Date();
    const stamp = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
    const copyTitle = `${conflict.docTitle} (${t('conflict.copySuffix')} ${stamp})`;
    const parentFolder = conflict.filePath.includes('/')
      ? conflict.filePath.split('/').slice(0, -1).join('/')
      : '';
    set({ docTitle: copyTitle });
    const ok = await get().saveWorkbook(true, {
      forceOverwrite: true,
      targetScope: 'remote',
      targetFolderRelPath: parentFolder
    });
    if (ok) {
      set({ pendingConflict: null });
      useUIStore.getState().closeModal();
    }
    return ok;
  },

  dismissConflict: () => {
    set({ pendingConflict: null });
    useUIStore.getState().closeModal();
  },

  createManualSnapshot: () => {
    const s = get();
    const availableCustomGroups = getAllCustomGroups(s.workbook);
    const xml = exportToFreeMindMM(s.workbook, {
      includeHook: true,
      availableCustomGroups
    });
    useWorkspaceStore.getState().recordSnapshot(s.workbook, s.docTitle, xml, { source: 'manual' });
    useUIStore.getState().showToast(t('toasts.snapshotCreated'));
  },

  restoreFromSnapshotXml: (xmlContent, docTitle, filePath) => {
    const wb = importFromFreeMindMM(xmlContent, filePath);
    get().loadWorkbook(wb, docTitle);
    set((s) => ({
      dirty: true,
      tabs: syncActiveTabMetaList(s.tabs, s.activeTabId, { dirty: true })
    }));
    useUIStore.getState().closeAllModals();
    useUIStore.getState().showToast(t('toasts.snapshotRestored', { title: docTitle }));
  },

  restoreDraftIfAvailable: () => {
    try {
      if (typeof localStorage === 'undefined') return false;
      const raw = localStorage.getItem(AUTOSAVE_DRAFT_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as {
        workbook?: Workbook;
        docTitle?: string;
        dirty?: boolean;
        docOrigin?: DocOriginInfo;
      };
      if (
        parsed?.dirty &&
        parsed.workbook &&
        Array.isArray(parsed.workbook.sheets) &&
        parsed.workbook.sheets.length > 0
      ) {
        get().loadWorkbook(parsed.workbook, parsed.docTitle, parsed.docOrigin);
        set((s) => ({
          dirty: true,
          tabs: syncActiveTabMetaList(s.tabs, s.activeTabId, { dirty: true })
        }));
        return true;
      }
    } catch {
      // ignore corrupted draft
    }
    return false;
  },

  restoreStartupSession: async () => {
    // 1. Always preserve unsaved edits if the previous session closed with a dirty draft
    if (get().restoreDraftIfAvailable()) {
      return 'draft';
    }

    const adapter = getPlatformAdapter();
    const remoteState = useRemoteServerStore.getState();

    // 2. Try reopening the explicitly remembered last opened file
    const lastRecord = readLastOpenedFile();
    if (lastRecord) {
      if (lastRecord.scope === 'remote') {
        const canOpenRemote =
          adapter.kind === 'server'
            ? remoteState.connectionStatus === 'connected'
            : adapter.kind === 'electron' &&
              useUIStore.getState().accountFeaturesEnabled &&
              remoteState.isRemoteConnected() &&
              (!lastRecord.serverId || remoteState.activeServerId === lastRecord.serverId);
        if (canOpenRemote) {
          if (adapter.kind === 'electron' && remoteState.activeWorkspaceScope !== 'remote') {
            remoteState.setActiveWorkspaceScope('remote');
          }
          const opened = await get().openWorkspaceFile(lastRecord.filePath, lastRecord.spaceId, {
            silent: true
          });
          if (opened) return 'last-file';
        }
      } else {
        const opened = await get().openWorkspaceFile(lastRecord.filePath, undefined, {
          silent: true,
          forceLocal: true
        });
        if (opened) return 'last-file';
      }
      // Last opened file no longer exists or is inaccessible -> clear stale pointer
      writeLastOpenedFile(null);
    }

    // 3. Fallback for existing users upgrading without LAST_OPENED_FILE_KEY: try most recent file
    const recentFiles = useWorkspaceStore.getState().recentFiles;
    if (recentFiles.length > 0) {
      const opened = await get().openWorkspaceFile(recentFiles[0], undefined, {
        silent: true,
        forceLocal: adapter.kind === 'electron'
      });
      if (opened) return 'last-file';
    }

    // 4. First launch or no valid recent file -> open Document Library
    return 'library';
  },

  openWorkbookFromPicker: async () => {
    const adapter = getPlatformAdapter();
    const picked = await adapter.openFile();
    if (!picked) return false;
    await get().openWorkbookFromBytes(picked.data, picked.fileName, picked.filePath);
    if (picked.filePath) {
      await adapter.addRecentFile(picked.filePath);
      void useWorkspaceStore.getState().refreshWorkspace();
    }
    return true;
  },

  openWorkspaceFile: async (targetPath, spaceIdOverride, opts) => {
    const adapter = getPlatformAdapter();
    const remoteState = useRemoteServerStore.getState();
    const isDesktopRemote =
      !opts?.forceLocal &&
      adapter.kind === 'electron' &&
      remoteState.activeWorkspaceScope === 'remote' &&
      remoteState.isRemoteConnected();

    if (!opts?.reload) {
      const targetScope: 'local' | 'remote' =
        isDesktopRemote || adapter.kind === 'server' ? 'remote' : 'local';
      const targetSpaceId =
        targetScope === 'remote'
          ? spaceIdOverride !== undefined
            ? spaceIdOverride
            : remoteState.activeRemoteSpaceId
          : null;
      const targetServerId = isDesktopRemote ? remoteState.getActiveProfile()?.id : undefined;
      const matchedTabId = findMatchingTabId(get().tabs, {
        filePath: targetPath,
        scope: targetScope,
        spaceId: targetSpaceId,
        serverId: targetServerId
      });
      if (matchedTabId) {
        get().switchDocumentTab(matchedTabId);
        useUIStore.getState().closeAllModals();
        return true;
      }
    }

    try {
      if (isDesktopRemote) {
        const client = remoteState.getConnectedClient();
        if (!client) return false;
        const profile = remoteState.getActiveProfile();
        const effectiveSpaceId =
          spaceIdOverride !== undefined ? spaceIdOverride : remoteState.activeRemoteSpaceId;
        const teamSpace = effectiveSpaceId
          ? remoteState.teamSpaces.find((sp) => sp.id === effectiveSpaceId) || null
          : null;
        const { data, etag, canWrite } = await client.readFileWithMeta(
          targetPath,
          effectiveSpaceId
        );
        const fileName = targetPath.split('/').pop() || targetPath;
        await get().openWorkbookFromBytes(
          data,
          fileName,
          targetPath,
          {
            scope: 'remote',
            serverId: profile?.id,
            serverName: profile?.name,
            spaceId: effectiveSpaceId,
            spaceName: teamSpace?.name,
            readOnly: canWrite === false || (teamSpace ? !teamSpace.canWrite : false),
            etag
          },
          { silent: opts?.silent, reload: opts?.reload }
        );
        void useWorkspaceStore.getState().refreshWorkspace();
        useUIStore.getState().closeAllModals();
        return true;
      }

      if (!adapter.readWorkspaceFile) return false;
      const res = await adapter.readWorkspaceFile(targetPath);
      const effectiveSpaceId =
        res.spaceId !== undefined
          ? res.spaceId
          : spaceIdOverride !== undefined
            ? spaceIdOverride
            : adapter.kind === 'server'
              ? remoteState.activeRemoteSpaceId
              : null;
      const teamSpace = effectiveSpaceId
        ? remoteState.teamSpaces.find((sp) => sp.id === effectiveSpaceId) || null
        : null;
      await get().openWorkbookFromBytes(
        res.data,
        res.fileName,
        res.filePath || targetPath,
        res.sourceScope === 'remote' || adapter.kind === 'server'
          ? {
              scope: 'remote',
              spaceId: effectiveSpaceId,
              spaceName: teamSpace?.name,
              readOnly: res.canWrite === false || (teamSpace ? !teamSpace.canWrite : false),
              etag: res.etag
            }
          : { scope: 'local' },
        { silent: opts?.silent, reload: opts?.reload }
      );
      await adapter.addRecentFile(res.filePath || targetPath);
      void useWorkspaceStore.getState().refreshWorkspace();
      const ui = useUIStore.getState();
      ui.closeAllModals();
      return true;
    } catch (err) {
      if (!opts?.silent) {
        useUIStore
          .getState()
          .showToast(
            t('toasts.openFailed', {
              err: err instanceof Error ? err.message : String(err)
            })
          );
      }
      return false;
    }
  },

  openWorkbookFromBytes: async (data, fileName, filePath, origin, opts) => {
    const adapter = getPlatformAdapter();
    const resolvedOrigin: DocOriginInfo =
      origin ?? (adapter.kind === 'server' ? { scope: 'remote' } : { scope: 'local' });
    const resolvedPath = filePath || fileName;

    if (!opts?.reload && filePath) {
      const matchedTabId = findMatchingTabId(get().tabs, {
        filePath: resolvedPath,
        scope: resolvedOrigin.scope,
        spaceId: resolvedOrigin.spaceId,
        serverId: resolvedOrigin.serverId
      });
      if (matchedTabId) {
        get().switchDocumentTab(matchedTabId);
        useUIStore.getState().closeAllModals();
        return;
      }
    }

    const textProbe = typeof data === 'string' ? data : new TextDecoder().decode(data);
    if (fileName.toLowerCase().endsWith('.mfenc') || isEncryptedMindFlowyEnvelope(textProbe)) {
      let hint: string | undefined;
      try {
        const parsed = JSON.parse(textProbe) as { hint?: string };
        hint = parsed.hint;
      } catch {
        // ignore
      }
      useUIStore.getState().openDecryptModal({
        raw: textProbe,
        fileName,
        filePath,
        hint
      });
      return;
    }
    const wb = await codecRegistry.importFile(data, fileName);
    wb.filePath = resolvedPath;
    get().openTabFromWorkbook(wb, fileName.replace(/\.[^.]+$/, ''), resolvedOrigin, {
      replaceActive: opts?.reload
    });
    const ui = useUIStore.getState();
    ui.closeAllModals();
    if (!opts?.silent) {
      ui.showToast(t('toasts.fileOpened', { name: fileName }));
    }
  }
}));
