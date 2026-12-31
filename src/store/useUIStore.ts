import { create } from 'zustand';
import {
  registerLocalePreferenceBridge,
  resolveLocale,
  setActiveLocale,
  type LocaleId,
  type LocalePreference
} from '../core/i18n';
import type { LayoutResult, TopicFilterCriteria } from '../core/model/types';
import type { TopicSearchMatch, TopicSearchScope } from '../core/model/topicSearch';
import type {
  CanvasLeftDragMode,
  CanvasMiddleDragMode,
  CanvasRightClickMode
} from '../core/viewport/canvasInteraction';
import { clampViewportPan, type WheelMode } from '../core/viewport/wheelController';
import {
  clampPanelWidth,
  clearStoredFloatingGeometry,
  computeHorizontalUiOffset,
  isDetachableModal,
  isStandaloneModalWindowContext,
  PANEL_WIDTH_SPECS,
  readStoredPanelWidth,
  writeStoredPanelWidth,
  type ResizablePanelId
} from '../core/ui/panelLayout';
import {
  getShortcutDefinition,
  isShortcutActionId,
  normalizeShortcutSpec,
  type ShortcutActionId
} from '../core/ui/shortcutRegistry';
import type { PlatformKind } from '../platform/adapter';
import { broadcastWindowSync, type UIPrefsSyncPatch } from '../window/windowSync';

export type { CanvasLeftDragMode, CanvasMiddleDragMode, CanvasRightClickMode };

export type SidebarTab = 'files' | 'git';

export type ModalKind =
  | 'none'
  | 'home'
  | 'settings'
  | 'licenses'
  | 'markerStudio'
  | 'exportCenter'
  | 'pluginManager'
  | 'templates'
  | 'shortcuts'
  | 'imageModal'
  | 'serverFiles'
  | 'authModal'
  | 'quickSwitcher'
  | 'versionHistory'
  | 'unsavedGuard'
  | 'aiGenerate'
  | 'aiReorganize'
  | 'equationModal'
  | 'themeEditor'
  | 'shareModal'
  | 'decryptModal'
  | 'syncConflict'
  | 'teamSpaces';

export type ActiveModalKind = Exclude<ModalKind, 'none'>;

export type ViewMode = 'mindmap' | 'split' | 'outline' | 'gantt' | 'kanban';

export const DEFAULT_FILTER_CRITERIA: TopicFilterCriteria = {
  mode: 'spotlight'
};

export type PitchDisplayMode = 'slide' | 'canvas';

export type QuickSwitcherInitialMode = 'all' | 'commands';

export type AppearanceMode = 'system' | 'light' | 'dark';

export type GlassStyle = 'luminous' | 'frosted' | 'solid';

export type AutoSnapshotIntervalMin = 0 | 5 | 10 | 30;

export type AutoSnapshotMaxCount = 15 | 30 | 50;

export type SettingsSectionId =
  | 'appearance'
  | 'ai'
  | 'interaction'
  | 'storage'
  | 'account'
  | 'about';

export type ContextMenuTarget =
  | { kind: 'topic'; topicId: string }
  | { kind: 'multi-topic'; topicIds: string[]; primaryTopicId: string }
  | { kind: 'canvas'; worldX: number; worldY: number }
  | { kind: 'boundary'; parentId: string; id: string }
  | { kind: 'summary'; parentId: string; id: string }
  | { kind: 'relationship'; id: string };

export type ContextMenuState = {
  x: number;
  y: number;
} & ContextMenuTarget;

function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return fallback;
  } catch {
    return fallback;
  }
}

function readStringPref(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePref(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // ignore storage errors
  }
}

export function detectSystemDark(): boolean {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
  } catch {
    // ignore
  }
  return false;
}

export function resolveWorkbenchMode(
  mode: AppearanceMode,
  systemDark = detectSystemDark()
): 'light' | 'dark' {
  if (mode === 'light') return 'light';
  if (mode === 'dark') return 'dark';
  return systemDark ? 'dark' : 'light';
}

function readInitialAppearanceMode(): AppearanceMode {
  const storedMode = readStringPref('mf_appearance_mode');
  if (storedMode === 'system' || storedMode === 'light' || storedMode === 'dark') {
    return storedMode;
  }
  const legacyWb = readStringPref('mf_workbench');
  if (legacyWb === 'dark' || legacyWb === 'light') {
    return legacyWb;
  }
  return 'system';
}

function readInitialLocalePreference(): LocalePreference {
  const raw = readStringPref('mf_locale');
  if (raw === 'system' || raw === 'zh-CN' || raw === 'en' || raw === 'zh-TW' || raw === 'ja') {
    return raw;
  }
  return 'system';
}

function readInitialGlassStyle(): GlassStyle {
  const raw = readStringPref('mf_glass_style');
  if (raw === 'luminous' || raw === 'frosted' || raw === 'solid') {
    return raw;
  }
  return 'luminous';
}

function readInitialAutoSnapshotIntervalMin(): AutoSnapshotIntervalMin {
  const rawStr = readStringPref('mf_auto_snapshot_interval_min');
  if (rawStr === null || rawStr.trim() === '') return 10;
  const raw = Number(rawStr);
  if (raw === 0 || raw === 5 || raw === 10 || raw === 30) {
    return raw;
  }
  return 10;
}

function readInitialAutoSnapshotMaxCount(): AutoSnapshotMaxCount {
  const rawStr = readStringPref('mf_auto_snapshot_max_count');
  if (rawStr === null || rawStr.trim() === '') return 30;
  const raw = Number(rawStr);
  if (raw === 15 || raw === 30 || raw === 50) {
    return raw;
  }
  return 30;
}

interface UIState {
  appearanceMode: AppearanceMode;
  workbench: 'light' | 'dark';
  glassStyle: GlassStyle;
  canvasDarkSync: boolean;
  localePreference: LocalePreference;
  resolvedLocale: LocaleId;
  viewMode: ViewMode;
  zenMode: boolean;
  drillRootTopicId: string | null;
  splitOutlineWidth: number;
  pitchModeOpen: boolean;
  pitchSlideIndex: number;
  pitchDisplayMode: PitchDisplayMode;
  pitchShowNotes: boolean;
  quickSwitcherInitialMode: QuickSwitcherInitialMode;
  workspaceSidebarOpen: boolean;
  workspaceSidebarWidth: number;
  sidebarTab: SidebarTab;
  inspectorOpen: boolean;
  inspectorWidth: number;
  inspectorTab: string;
  collapsedInspectorSections: Record<string, boolean>;
  aiPanelOpen: boolean;
  aiPanelWidth: number;
  activeResizingPanel: ResizablePanelId | null;
  openModalWindows: ActiveModalKind[];
  settingsSection: SettingsSectionId;
  viewport: { panX: number; panY: number; scale: number };
  wheelMode: WheelMode;
  showDotGrid: boolean;
  showMiniMap: boolean;
  dragDetachEnabled: boolean;
  canvasLeftDragMode: CanvasLeftDragMode;
  canvasMiddleDragMode: CanvasMiddleDragMode;
  canvasRightClickMode: CanvasRightClickMode;
  mmIncludeHookDefault: boolean;
  autoSaveEnabled: boolean;
  autoSnapshotIntervalMin: AutoSnapshotIntervalMin;
  autoSnapshotMaxCount: AutoSnapshotMaxCount;
  accountFeaturesEnabled: boolean;
  customShortcuts: Record<string, string>;
  activeModal: ModalKind;
  modalStack: ActiveModalKind[];
  searchOpen: boolean;
  searchQuery: string;
  searchMatches: TopicSearchMatch[];
  searchIndex: number;
  searchScope: TopicSearchScope;
  searchCaseSensitive: boolean;
  searchUseRegex: boolean;
  searchReplaceInNotes: boolean;
  filterOpen: boolean;
  filterCriteria: TopicFilterCriteria;
  relationDraftFromId: string | null;
  notePopoverTopicId: string | null;
  linkPopoverTopicId: string | null;
  commentPopoverTopicId: string | null;
  commentCenterOpen: boolean;
  pendingEncryptedFile: { raw: string; fileName: string; filePath?: string; hint?: string } | null;
  editingRelationshipId: string | null;
  editingBoundary: { parentId: string; id: string } | null;
  editingCalloutTopicId: string | null;
  contextMenu: ContextMenuState | null;
  pendingDirtyAction: {
    title: string;
    onProceed: () => void | Promise<void>;
    variant?: 'default' | 'close';
    onCancel?: () => void;
    docTitle?: string;
    dirtyCount?: number;
    onSave?: () => Promise<boolean>;
  } | null;
  focusNodeRequest: { nodeId: string; seq: number } | null;
  toast: string | null;
  osPlatform: 'darwin' | 'win32' | 'linux' | 'web';
  platformKind: PlatformKind;
  isMaximized: boolean;
  isFullScreen: boolean;

  setAppearanceMode: (mode: AppearanceMode) => void;
  syncSystemAppearance: (isDark: boolean) => void;
  setGlassStyle: (style: GlassStyle) => void;
  setCanvasDarkSync: (enabled: boolean) => void;
  setWorkbench: (mode: 'light' | 'dark') => void;
  toggleWorkbench: () => void;
  setLocalePreference: (pref: LocalePreference) => void;
  setViewMode: (mode: ViewMode) => void;
  setZenMode: (enabled: boolean) => void;
  toggleZenMode: () => void;
  setDrillRootTopicId: (topicId: string | null) => void;
  setSplitOutlineWidth: (width: number) => void;
  openPitchMode: (startSlideIndex?: number) => void;
  closePitchMode: () => void;
  setPitchSlideIndex: (index: number) => void;
  setPitchDisplayMode: (mode: PitchDisplayMode) => void;
  setPitchShowNotes: (show: boolean) => void;
  openCommandPalette: () => void;
  setWorkspaceSidebarOpen: (open: boolean) => void;
  toggleWorkspaceSidebar: () => void;
  setSidebarTab: (tab: SidebarTab) => void;
  openGitSidebar: () => void;
  toggleGitSidebar: () => void;
  setPanelWidth: (panel: ResizablePanelId, width: number, viewportWidth?: number) => void;
  resetPanelWidth: (panel: ResizablePanelId) => void;
  setActiveResizingPanel: (panel: ResizablePanelId | null) => void;
  setOpenModalWindows: (modals: ActiveModalKind[]) => void;
  applySyncedPreferences: (patch: UIPrefsSyncPatch) => void;
  setInspectorOpen: (open: boolean) => void;
  setInspectorTab: (tab: string) => void;
  toggleInspectorSection: (sectionId: string, defaultCollapsed?: boolean) => void;
  setInspectorSectionCollapsed: (sectionId: string, collapsed: boolean) => void;
  setAiPanelOpen: (open: boolean) => void;
  toggleAiPanel: () => void;
  setSettingsSection: (section: SettingsSectionId) => void;
  openSettingsSection: (section: SettingsSectionId) => void;
  setViewport: (patch: Partial<{ panX: number; panY: number; scale: number }>) => void;
  panViewportBy: (
    dx: number,
    dy: number,
    clamp?: { bounds: LayoutResult['bounds']; width: number; height: number }
  ) => void;
  setWheelMode: (mode: WheelMode) => void;
  toggleWheelMode: () => void;
  setShowDotGrid: (show: boolean) => void;
  setShowMiniMap: (show: boolean) => void;
  setDragDetachEnabled: (enabled: boolean) => void;
  setCanvasLeftDragMode: (mode: CanvasLeftDragMode) => void;
  setCanvasMiddleDragMode: (mode: CanvasMiddleDragMode) => void;
  setCanvasRightClickMode: (mode: CanvasRightClickMode) => void;
  setMmIncludeHookDefault: (enabled: boolean) => void;
  setAutoSaveEnabled: (enabled: boolean) => void;
  setAutoSnapshotIntervalMin: (minutes: AutoSnapshotIntervalMin) => void;
  setAutoSnapshotMaxCount: (count: AutoSnapshotMaxCount) => void;
  setAccountFeaturesEnabled: (enabled: boolean) => void;
  setCustomShortcut: (actionId: ShortcutActionId, spec: string) => void;
  resetCustomShortcut: (actionId: ShortcutActionId) => void;
  resetAllCustomShortcuts: () => void;
  resetPreferences: () => void;
  openModal: (modal: ModalKind, options?: { push?: boolean; inline?: boolean }) => void;
  toggleModal: (modal: ActiveModalKind) => void;
  closeModal: () => void;
  closeAllModals: () => void;
  setSearchOpen: (open: boolean) => void;
  setSearchQuery: (q: string, matches?: TopicSearchMatch[], index?: number) => void;
  setSearchIndex: (index: number) => void;
  setSearchOptions: (
    patch: Partial<{
      searchScope: TopicSearchScope;
      searchCaseSensitive: boolean;
      searchUseRegex: boolean;
      searchReplaceInNotes: boolean;
    }>
  ) => void;
  stepSearch: (delta: number) => TopicSearchMatch | null;
  setFilterOpen: (open: boolean) => void;
  setFilterCriteria: (patch: Partial<TopicFilterCriteria>) => void;
  resetFilterCriteria: () => void;
  setRelationDraftFromId: (id: string | null) => void;
  setNotePopoverTopicId: (id: string | null) => void;
  setLinkPopoverTopicId: (id: string | null) => void;
  setCommentPopoverTopicId: (id: string | null) => void;
  setCommentCenterOpen: (open: boolean) => void;
  toggleCommentCenter: () => void;
  openDecryptModal: (payload: { raw: string; fileName: string; filePath?: string; hint?: string }) => void;
  clearPendingEncryptedFile: () => void;
  setEditingRelationshipId: (id: string | null) => void;
  setEditingBoundary: (b: { parentId: string; id: string } | null) => void;
  setEditingCalloutTopicId: (id: string | null) => void;
  setContextMenu: (menu: ContextMenuState | null) => void;
  requestWithDirtyGuard: (
    isDirty: boolean,
    title: string,
    onProceed: () => void | Promise<void>,
    options?: {
      variant?: 'default' | 'close';
      onCancel?: () => void;
      docTitle?: string;
      dirtyCount?: number;
      onSave?: () => Promise<boolean>;
    }
  ) => void;
  clearPendingDirtyAction: (options?: { skipCancel?: boolean }) => void;
  requestFocusNode: (nodeId: string) => void;
  showToast: (msg: string) => void;
  setPlatformInfo: (kind: PlatformKind, os: 'darwin' | 'win32' | 'linux' | 'web') => void;
  setIsMaximized: (max: boolean) => void;
  setIsFullScreen: (fullScreen: boolean) => void;
}

let toastTimeout: ReturnType<typeof setTimeout> | null = null;

const initialAppearanceMode = readInitialAppearanceMode();
const initialWorkbench = resolveWorkbenchMode(initialAppearanceMode);
const initialGlassStyle = readInitialGlassStyle();
const initialCanvasDarkSync = readBoolPref('mf_canvas_dark_sync', true);
const initialLocalePreference = readInitialLocalePreference();
const initialResolvedLocale = resolveLocale(initialLocalePreference);
setActiveLocale(initialResolvedLocale, initialLocalePreference);

const initialWheelMode: WheelMode =
  readStringPref('mf_wheel_mode') === 'scroll' ? 'scroll' : 'zoom';
const initialShowDotGrid = readBoolPref('mf_show_dot_grid', true);
const initialShowMiniMap = readBoolPref('mf_show_minimap', true);
const initialDragDetachEnabled = readBoolPref('mf_drag_detach', true);
const rawLeftDrag = readStringPref('mf_canvas_left_drag');
const initialCanvasLeftDragMode: CanvasLeftDragMode =
  rawLeftDrag === 'pan' || rawLeftDrag === 'pan-longpress' ? rawLeftDrag : 'marquee';
const rawMiddleDrag = readStringPref('mf_canvas_middle_drag');
const initialCanvasMiddleDragMode: CanvasMiddleDragMode =
  rawMiddleDrag === 'marquee' || rawMiddleDrag === 'none' ? rawMiddleDrag : 'pan';
const rawRightClick = readStringPref('mf_canvas_right_click');
const initialCanvasRightClickMode: CanvasRightClickMode =
  rawRightClick === 'pan-or-menu' || rawRightClick === 'native' ? rawRightClick : 'menu';
const initialMmIncludeHookDefault = readBoolPref('mf_mm_include_hook', true);
const initialAutoSaveEnabled = readBoolPref('mf_auto_save', true);
const initialAutoSnapshotIntervalMin = readInitialAutoSnapshotIntervalMin();
const initialAutoSnapshotMaxCount = readInitialAutoSnapshotMaxCount();
const initialAccountFeaturesEnabled = readBoolPref('mf_account_features_enabled', false);
function detectInitialPlatform(): {
  platformKind: PlatformKind;
  osPlatform: 'darwin' | 'win32' | 'linux' | 'web';
} {
  if (typeof window !== 'undefined' && window.electronAPI) {
    const plat = typeof navigator !== 'undefined' ? navigator.platform || '' : '';
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const osPlatform =
      /Mac|Darwin/i.test(plat) || /Macintosh/i.test(ua)
        ? 'darwin'
        : /Win/i.test(plat) || /Windows/i.test(ua)
          ? 'win32'
          : 'linux';
    return { platformKind: 'electron', osPlatform };
  }
  return { platformKind: 'browser-local', osPlatform: 'web' };
}

const initialPlatform = detectInitialPlatform();
const initialWorkspaceSidebarOpen = readBoolPref('mf_workspace_sidebar', false);
const rawSidebarTab = readStringPref('mf_sidebar_tab');
const initialSidebarTab: SidebarTab =
  rawSidebarTab === 'git' && initialPlatform.platformKind === 'electron' ? 'git' : 'files';
const initialSplitOutlineWidth = (() => {
  const raw = readStringPref('mf_split_outline_width');
  const parsed = raw ? Number(raw) : NaN;
  if (Number.isFinite(parsed)) {
    return Math.round(Math.max(240, Math.min(640, parsed)));
  }
  return 340;
})();
const initialWorkspaceSidebarWidth = readStoredPanelWidth('workspaceSidebar');
const initialInspectorWidth = readStoredPanelWidth('inspector');
const initialAiPanelWidth = readStoredPanelWidth('aiPanel');
const INSPECTOR_COLLAPSED_KEY = 'mf_inspector_collapsed_v1';
const CUSTOM_SHORTCUTS_KEY = 'mf_custom_shortcuts_v1';

function sanitizeCustomShortcuts(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!isShortcutActionId(k) || typeof v !== 'string') continue;
    const normalized = normalizeShortcutSpec(v);
    if (!normalized) continue;
    const defSpec = normalizeShortcutSpec(getShortcutDefinition(k).defaultSpec);
    if (normalized !== defSpec) {
      out[k] = normalized;
    }
  }
  return out;
}

function readCustomShortcuts(): Record<string, string> {
  try {
    const raw = readStringPref(CUSTOM_SHORTCUTS_KEY);
    if (!raw) return {};
    return sanitizeCustomShortcuts(JSON.parse(raw));
  } catch {
    return {};
  }
}

const initialCustomShortcuts = readCustomShortcuts();

function readCollapsedInspectorSections(): Record<string, boolean> {
  try {
    const raw = readStringPref(INSPECTOR_COLLAPSED_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'boolean') out[k] = v;
      }
      return out;
    }
  } catch {
    // ignore malformed preference
  }
  return {};
}

const initialCollapsedInspectorSections = readCollapsedInspectorSections();

function canDelegateToElectronModalWindow(
  platformKind: PlatformKind,
  modal: ModalKind
): modal is ActiveModalKind {
  if (platformKind !== 'electron') return false;
  if (typeof window === 'undefined' || !window.electronAPI?.openModalWindow) return false;
  return isDetachableModal(modal);
}

function invokeElectronModal(
  promise: Promise<void> | undefined,
  onFallback: () => void
): void {
  if (!promise || typeof promise.catch !== 'function') return;
  promise.catch(() => {
    onFallback();
  });
}

export const useUIStore = create<UIState>((set, get) => ({
  appearanceMode: initialAppearanceMode,
  workbench: initialWorkbench,
  glassStyle: initialGlassStyle,
  canvasDarkSync: initialCanvasDarkSync,
  localePreference: initialLocalePreference,
  resolvedLocale: initialResolvedLocale,
  viewMode: 'mindmap',
  zenMode: false,
  drillRootTopicId: null,
  splitOutlineWidth: initialSplitOutlineWidth,
  pitchModeOpen: false,
  pitchSlideIndex: 0,
  pitchDisplayMode: 'slide',
  pitchShowNotes: true,
  quickSwitcherInitialMode: 'all',
  workspaceSidebarOpen: initialWorkspaceSidebarOpen,
  workspaceSidebarWidth: initialWorkspaceSidebarWidth,
  sidebarTab: initialSidebarTab,
  inspectorOpen: true,
  inspectorWidth: initialInspectorWidth,
  inspectorTab: 'style',
  collapsedInspectorSections: initialCollapsedInspectorSections,
  aiPanelOpen: false,
  aiPanelWidth: initialAiPanelWidth,
  activeResizingPanel: null,
  openModalWindows: [],
  settingsSection: 'appearance',
  viewport: { panX: 0, panY: 0, scale: 1 },
  wheelMode: initialWheelMode,
  showDotGrid: initialShowDotGrid,
  showMiniMap: initialShowMiniMap,
  dragDetachEnabled: initialDragDetachEnabled,
  canvasLeftDragMode: initialCanvasLeftDragMode,
  canvasMiddleDragMode: initialCanvasMiddleDragMode,
  canvasRightClickMode: initialCanvasRightClickMode,
  mmIncludeHookDefault: initialMmIncludeHookDefault,
  autoSaveEnabled: initialAutoSaveEnabled,
  autoSnapshotIntervalMin: initialAutoSnapshotIntervalMin,
  autoSnapshotMaxCount: initialAutoSnapshotMaxCount,
  accountFeaturesEnabled: initialAccountFeaturesEnabled,
  customShortcuts: initialCustomShortcuts,
  activeModal: 'none',
  modalStack: [],
  searchOpen: false,
  searchQuery: '',
  searchMatches: [],
  searchIndex: 0,
  searchScope: 'sheet',
  searchCaseSensitive: false,
  searchUseRegex: false,
  searchReplaceInNotes: false,
  filterOpen: false,
  filterCriteria: { ...DEFAULT_FILTER_CRITERIA },
  relationDraftFromId: null,
  notePopoverTopicId: null,
  linkPopoverTopicId: null,
  commentPopoverTopicId: null,
  commentCenterOpen: false,
  pendingEncryptedFile: null,
  editingRelationshipId: null,
  editingBoundary: null,
  editingCalloutTopicId: null,
  contextMenu: null,
  pendingDirtyAction: null,
  focusNodeRequest: null,
  toast: null,
  osPlatform: initialPlatform.osPlatform,
  platformKind: initialPlatform.platformKind,
  isMaximized: false,
  isFullScreen: false,

  setAppearanceMode: (mode) => {
    const nextWb = resolveWorkbenchMode(mode);
    writePref('mf_appearance_mode', mode);
    writePref('mf_workbench', nextWb);
    set({ appearanceMode: mode, workbench: nextWb });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { appearanceMode: mode } });
  },
  syncSystemAppearance: (isDark) => {
    if (get().appearanceMode !== 'system') return;
    const nextWb: 'light' | 'dark' = isDark ? 'dark' : 'light';
    writePref('mf_workbench', nextWb);
    set({ workbench: nextWb });
  },
  setGlassStyle: (style) => {
    writePref('mf_glass_style', style);
    set({ glassStyle: style });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { glassStyle: style } });
  },
  setCanvasDarkSync: (enabled) => {
    writePref('mf_canvas_dark_sync', String(enabled));
    set({ canvasDarkSync: enabled });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { canvasDarkSync: enabled } });
  },
  setWorkbench: (mode) => {
    get().setAppearanceMode(mode);
  },
  toggleWorkbench: () => {
    const next = get().workbench === 'light' ? 'dark' : 'light';
    get().setAppearanceMode(next);
  },
  setLocalePreference: (pref) => {
    const resolved = resolveLocale(pref);
    writePref('mf_locale', pref);
    setActiveLocale(resolved, pref);
    set({ localePreference: pref, resolvedLocale: resolved });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { localePreference: pref } });
  },
  setViewMode: (mode) =>
    set({
      viewMode: mode,
      contextMenu: null
    }),
  setZenMode: (enabled) =>
    set((s) => ({
      zenMode: enabled,
      viewMode: enabled && s.viewMode === 'outline' ? 'mindmap' : s.viewMode,
      contextMenu: null
    })),
  toggleZenMode: () => {
    const next = !get().zenMode;
    get().setZenMode(next);
  },
  setDrillRootTopicId: (topicId) =>
    set({
      drillRootTopicId: topicId,
      contextMenu: null
    }),
  setSplitOutlineWidth: (width) => {
    const clamped = Math.round(Math.max(240, Math.min(640, width)));
    writePref('mf_split_outline_width', String(clamped));
    set({ splitOutlineWidth: clamped });
  },
  openPitchMode: (startSlideIndex = 0) =>
    set({
      pitchModeOpen: true,
      pitchSlideIndex: Math.max(0, startSlideIndex),
      contextMenu: null,
      searchOpen: false,
      activeModal: 'none',
      modalStack: []
    }),
  closePitchMode: () =>
    set({
      pitchModeOpen: false
    }),
  setPitchSlideIndex: (index) =>
    set({
      pitchSlideIndex: Math.max(0, index)
    }),
  setPitchDisplayMode: (pitchDisplayMode) => set({ pitchDisplayMode }),
  setPitchShowNotes: (pitchShowNotes) => set({ pitchShowNotes }),
  openCommandPalette: () =>
    set({
      quickSwitcherInitialMode: 'commands',
      activeModal: 'quickSwitcher',
      modalStack: [],
      contextMenu: null
    }),
  setWorkspaceSidebarOpen: (open) => {
    writePref('mf_workspace_sidebar', String(open));
    set({ workspaceSidebarOpen: open });
  },
  toggleWorkspaceSidebar: () => {
    const next = !get().workspaceSidebarOpen;
    get().setWorkspaceSidebarOpen(next);
  },
  setSidebarTab: (tab) => {
    const resolved: SidebarTab =
      tab === 'git' && get().platformKind === 'electron' ? 'git' : 'files';
    writePref('mf_sidebar_tab', resolved);
    set({ sidebarTab: resolved });
  },
  openGitSidebar: () => {
    if (get().platformKind !== 'electron') return;
    writePref('mf_workspace_sidebar', 'true');
    writePref('mf_sidebar_tab', 'git');
    set({ workspaceSidebarOpen: true, sidebarTab: 'git' });
  },
  toggleGitSidebar: () => {
    if (get().platformKind !== 'electron') return;
    const { workspaceSidebarOpen, sidebarTab } = get();
    if (workspaceSidebarOpen && sidebarTab === 'git') {
      writePref('mf_workspace_sidebar', 'false');
      set({ workspaceSidebarOpen: false });
    } else {
      writePref('mf_workspace_sidebar', 'true');
      writePref('mf_sidebar_tab', 'git');
      set({ workspaceSidebarOpen: true, sidebarTab: 'git' });
    }
  },
  setPanelWidth: (panel, width, viewportWidth) => {
    const clamped = clampPanelWidth(panel, width, viewportWidth);
    writeStoredPanelWidth(panel, clamped);
    if (panel === 'workspaceSidebar') {
      set({ workspaceSidebarWidth: clamped });
    } else if (panel === 'inspector') {
      set({ inspectorWidth: clamped });
    } else {
      set({ aiPanelWidth: clamped });
    }
  },
  resetPanelWidth: (panel) => {
    const def = PANEL_WIDTH_SPECS[panel].defaultWidth;
    writeStoredPanelWidth(panel, def);
    if (panel === 'workspaceSidebar') {
      set({ workspaceSidebarWidth: def });
    } else if (panel === 'inspector') {
      set({ inspectorWidth: def });
    } else {
      set({ aiPanelWidth: def });
    }
  },
  setActiveResizingPanel: (activeResizingPanel) => set({ activeResizingPanel }),
  setOpenModalWindows: (openModalWindows) => set({ openModalWindows }),
  applySyncedPreferences: (patch) => {
    if (patch.resetAll) {
      const nextWb = resolveWorkbenchMode('system');
      const nextLocale = resolveLocale('system');
      writePref('mf_appearance_mode', 'system');
      writePref('mf_workbench', nextWb);
      writePref('mf_glass_style', 'luminous');
      writePref('mf_canvas_dark_sync', 'true');
      writePref('mf_locale', 'system');
      writePref('mf_wheel_mode', 'zoom');
      writePref('mf_show_dot_grid', 'true');
      writePref('mf_show_minimap', 'true');
      writePref('mf_drag_detach', 'true');
      writePref('mf_canvas_left_drag', 'marquee');
      writePref('mf_canvas_middle_drag', 'pan');
      writePref('mf_canvas_right_click', 'menu');
      writePref('mf_mm_include_hook', 'true');
      writePref('mf_auto_save', 'true');
      writePref('mf_auto_snapshot_interval_min', '10');
      writePref('mf_auto_snapshot_max_count', '30');
      writePref(CUSTOM_SHORTCUTS_KEY, '{}');
      clearStoredFloatingGeometry();
      setActiveLocale(nextLocale, 'system');
      set({
        appearanceMode: 'system',
        workbench: nextWb,
        glassStyle: 'luminous',
        canvasDarkSync: true,
        localePreference: 'system',
        resolvedLocale: nextLocale,
        wheelMode: 'zoom',
        showDotGrid: true,
        showMiniMap: true,
        dragDetachEnabled: true,
        canvasLeftDragMode: 'marquee',
        canvasMiddleDragMode: 'pan',
        canvasRightClickMode: 'menu',
        mmIncludeHookDefault: true,
        autoSaveEnabled: true,
        autoSnapshotIntervalMin: 10,
        autoSnapshotMaxCount: 30,
        customShortcuts: {},
        workspaceSidebarWidth: PANEL_WIDTH_SPECS.workspaceSidebar.defaultWidth,
        inspectorWidth: PANEL_WIDTH_SPECS.inspector.defaultWidth,
        aiPanelWidth: PANEL_WIDTH_SPECS.aiPanel.defaultWidth
      });
      return;
    }

    const next: Partial<UIState> = {};
    if (patch.appearanceMode !== undefined) {
      const nextWb = resolveWorkbenchMode(patch.appearanceMode);
      writePref('mf_appearance_mode', patch.appearanceMode);
      writePref('mf_workbench', nextWb);
      next.appearanceMode = patch.appearanceMode;
      next.workbench = nextWb;
    }
    if (patch.glassStyle !== undefined) {
      writePref('mf_glass_style', patch.glassStyle);
      next.glassStyle = patch.glassStyle;
    }
    if (patch.canvasDarkSync !== undefined) {
      writePref('mf_canvas_dark_sync', String(patch.canvasDarkSync));
      next.canvasDarkSync = patch.canvasDarkSync;
    }
    if (patch.localePreference !== undefined) {
      const resolved = resolveLocale(patch.localePreference);
      writePref('mf_locale', patch.localePreference);
      setActiveLocale(resolved, patch.localePreference);
      next.localePreference = patch.localePreference;
      next.resolvedLocale = resolved;
    }
    if (patch.wheelMode !== undefined) {
      writePref('mf_wheel_mode', patch.wheelMode);
      next.wheelMode = patch.wheelMode;
    }
    if (patch.showDotGrid !== undefined) {
      writePref('mf_show_dot_grid', String(patch.showDotGrid));
      next.showDotGrid = patch.showDotGrid;
    }
    if (patch.showMiniMap !== undefined) {
      writePref('mf_show_minimap', String(patch.showMiniMap));
      next.showMiniMap = patch.showMiniMap;
    }
    if (patch.dragDetachEnabled !== undefined) {
      writePref('mf_drag_detach', String(patch.dragDetachEnabled));
      next.dragDetachEnabled = patch.dragDetachEnabled;
    }
    if (patch.canvasLeftDragMode !== undefined) {
      writePref('mf_canvas_left_drag', patch.canvasLeftDragMode);
      next.canvasLeftDragMode = patch.canvasLeftDragMode;
    }
    if (patch.canvasMiddleDragMode !== undefined) {
      writePref('mf_canvas_middle_drag', patch.canvasMiddleDragMode);
      next.canvasMiddleDragMode = patch.canvasMiddleDragMode;
    }
    if (patch.canvasRightClickMode !== undefined) {
      writePref('mf_canvas_right_click', patch.canvasRightClickMode);
      next.canvasRightClickMode = patch.canvasRightClickMode;
    }
    if (patch.mmIncludeHookDefault !== undefined) {
      writePref('mf_mm_include_hook', String(patch.mmIncludeHookDefault));
      next.mmIncludeHookDefault = patch.mmIncludeHookDefault;
    }
    if (patch.autoSaveEnabled !== undefined) {
      writePref('mf_auto_save', String(patch.autoSaveEnabled));
      next.autoSaveEnabled = patch.autoSaveEnabled;
    }
    if (patch.autoSnapshotIntervalMin !== undefined) {
      writePref('mf_auto_snapshot_interval_min', String(patch.autoSnapshotIntervalMin));
      next.autoSnapshotIntervalMin = patch.autoSnapshotIntervalMin;
    }
    if (patch.autoSnapshotMaxCount !== undefined) {
      writePref('mf_auto_snapshot_max_count', String(patch.autoSnapshotMaxCount));
      next.autoSnapshotMaxCount = patch.autoSnapshotMaxCount;
    }
    if (patch.accountFeaturesEnabled !== undefined) {
      writePref('mf_account_features_enabled', String(patch.accountFeaturesEnabled));
      next.accountFeaturesEnabled = patch.accountFeaturesEnabled;
    }
    if (patch.customShortcuts !== undefined) {
      const sanitized = sanitizeCustomShortcuts(patch.customShortcuts);
      writePref(CUSTOM_SHORTCUTS_KEY, JSON.stringify(sanitized));
      next.customShortcuts = sanitized;
    }
    if (Object.keys(next).length > 0) {
      set(next);
    }
  },
  setInspectorOpen: (open) =>
    set((s) => ({
      inspectorOpen: open,
      aiPanelOpen: open ? false : s.aiPanelOpen
    })),
  setInspectorTab: (tab) =>
    set({
      inspectorTab: tab,
      inspectorOpen: true,
      aiPanelOpen: false
    }),
  toggleInspectorSection: (sectionId, defaultCollapsed = false) =>
    set((s) => {
      const current = s.collapsedInspectorSections[sectionId] ?? defaultCollapsed;
      const next = { ...s.collapsedInspectorSections, [sectionId]: !current };
      writePref(INSPECTOR_COLLAPSED_KEY, JSON.stringify(next));
      return { collapsedInspectorSections: next };
    }),
  setInspectorSectionCollapsed: (sectionId, collapsed) =>
    set((s) => {
      if (s.collapsedInspectorSections[sectionId] === collapsed) return s;
      const next = { ...s.collapsedInspectorSections, [sectionId]: collapsed };
      writePref(INSPECTOR_COLLAPSED_KEY, JSON.stringify(next));
      return { collapsedInspectorSections: next };
    }),
  setAiPanelOpen: (open) =>
    set((s) => ({
      aiPanelOpen: open,
      inspectorOpen: open ? false : s.inspectorOpen
    })),
  toggleAiPanel: () => {
    get().setAiPanelOpen(!get().aiPanelOpen);
  },
  setSettingsSection: (settingsSection) => set({ settingsSection }),
  openSettingsSection: (settingsSection) => {
    const state = get();
    if (canDelegateToElectronModalWindow(state.platformKind, 'settings')) {
      set({ settingsSection, contextMenu: null });
      invokeElectronModal(
        window.electronAPI?.openModalWindow?.('settings', { section: settingsSection }),
        () => set({ settingsSection, activeModal: 'settings', modalStack: [], contextMenu: null })
      );
      return;
    }
    set({ settingsSection, activeModal: 'settings', modalStack: [], contextMenu: null });
  },
  setViewport: (patch) =>
    set((s) => ({
      viewport: {
        ...s.viewport,
        ...patch,
        scale: Math.max(0.15, Math.min(3.5, patch.scale ?? s.viewport.scale))
      }
    })),
  panViewportBy: (dx, dy, clamp) =>
    set((s) => {
      const nextX = s.viewport.panX + dx;
      const nextY = s.viewport.panY + dy;
      if (!clamp) {
        return { viewport: { ...s.viewport, panX: nextX, panY: nextY } };
      }
      const uiOffset = computeHorizontalUiOffset(s, clamp.width);
      const clamped = clampViewportPan(
        nextX,
        nextY,
        s.viewport.scale,
        clamp.bounds,
        { width: clamp.width, height: clamp.height },
        uiOffset
      );
      return { viewport: { ...s.viewport, panX: clamped.panX, panY: clamped.panY } };
    }),
  setWheelMode: (mode) => {
    writePref('mf_wheel_mode', mode);
    set({ wheelMode: mode });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { wheelMode: mode } });
  },
  toggleWheelMode: () => {
    const next: WheelMode = get().wheelMode === 'scroll' ? 'zoom' : 'scroll';
    get().setWheelMode(next);
  },
  setShowDotGrid: (show) => {
    writePref('mf_show_dot_grid', String(show));
    set({ showDotGrid: show });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { showDotGrid: show } });
  },
  setShowMiniMap: (show) => {
    writePref('mf_show_minimap', String(show));
    set({ showMiniMap: show });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { showMiniMap: show } });
  },
  setDragDetachEnabled: (enabled) => {
    writePref('mf_drag_detach', String(enabled));
    set({ dragDetachEnabled: enabled });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { dragDetachEnabled: enabled } });
  },
  setCanvasLeftDragMode: (mode) => {
    writePref('mf_canvas_left_drag', mode);
    set({ canvasLeftDragMode: mode });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { canvasLeftDragMode: mode } });
  },
  setCanvasMiddleDragMode: (mode) => {
    writePref('mf_canvas_middle_drag', mode);
    set({ canvasMiddleDragMode: mode });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { canvasMiddleDragMode: mode } });
  },
  setCanvasRightClickMode: (mode) => {
    writePref('mf_canvas_right_click', mode);
    set({ canvasRightClickMode: mode });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { canvasRightClickMode: mode } });
  },
  setMmIncludeHookDefault: (enabled) => {
    writePref('mf_mm_include_hook', String(enabled));
    set({ mmIncludeHookDefault: enabled });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { mmIncludeHookDefault: enabled } });
  },
  setAutoSaveEnabled: (enabled) => {
    writePref('mf_auto_save', String(enabled));
    set({ autoSaveEnabled: enabled });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { autoSaveEnabled: enabled } });
  },
  setAutoSnapshotIntervalMin: (minutes) => {
    writePref('mf_auto_snapshot_interval_min', String(minutes));
    set({ autoSnapshotIntervalMin: minutes });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { autoSnapshotIntervalMin: minutes } });
  },
  setAutoSnapshotMaxCount: (count) => {
    writePref('mf_auto_snapshot_max_count', String(count));
    set({ autoSnapshotMaxCount: count });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { autoSnapshotMaxCount: count } });
  },
  setAccountFeaturesEnabled: (enabled) => {
    writePref('mf_account_features_enabled', String(enabled));
    set({ accountFeaturesEnabled: enabled });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { accountFeaturesEnabled: enabled } });
  },
  setCustomShortcut: (actionId, spec) => {
    const normalized = normalizeShortcutSpec(spec);
    if (!normalized) return;
    const defSpec = normalizeShortcutSpec(getShortcutDefinition(actionId).defaultSpec);
    const next = { ...get().customShortcuts };
    if (normalized === defSpec) {
      delete next[actionId];
    } else {
      next[actionId] = normalized;
    }
    writePref(CUSTOM_SHORTCUTS_KEY, JSON.stringify(next));
    set({ customShortcuts: next });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { customShortcuts: next } });
  },
  resetCustomShortcut: (actionId) => {
    const cur = get().customShortcuts;
    if (!(actionId in cur)) return;
    const next = { ...cur };
    delete next[actionId];
    writePref(CUSTOM_SHORTCUTS_KEY, JSON.stringify(next));
    set({ customShortcuts: next });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { customShortcuts: next } });
  },
  resetAllCustomShortcuts: () => {
    writePref(CUSTOM_SHORTCUTS_KEY, '{}');
    set({ customShortcuts: {} });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { customShortcuts: {} } });
  },
  resetPreferences: () => {
    const nextWb = resolveWorkbenchMode('system');
    const nextLocale = resolveLocale('system');
    writePref('mf_appearance_mode', 'system');
    writePref('mf_workbench', nextWb);
    writePref('mf_glass_style', 'luminous');
    writePref('mf_canvas_dark_sync', 'true');
    writePref('mf_locale', 'system');
    writePref('mf_wheel_mode', 'zoom');
    writePref('mf_show_dot_grid', 'true');
    writePref('mf_show_minimap', 'true');
    writePref('mf_drag_detach', 'true');
    writePref('mf_canvas_left_drag', 'marquee');
    writePref('mf_canvas_middle_drag', 'pan');
    writePref('mf_canvas_right_click', 'menu');
    writePref('mf_mm_include_hook', 'true');
    writePref('mf_auto_save', 'true');
    writePref('mf_auto_snapshot_interval_min', '10');
    writePref('mf_auto_snapshot_max_count', '30');
    writePref(INSPECTOR_COLLAPSED_KEY, '{}');
    writePref(CUSTOM_SHORTCUTS_KEY, '{}');
    clearStoredFloatingGeometry();
    setActiveLocale(nextLocale, 'system');
    set({
      appearanceMode: 'system',
      workbench: nextWb,
      glassStyle: 'luminous',
      canvasDarkSync: true,
      localePreference: 'system',
      resolvedLocale: nextLocale,
      wheelMode: 'zoom',
      showDotGrid: true,
      showMiniMap: true,
      dragDetachEnabled: true,
      canvasLeftDragMode: 'marquee',
      canvasMiddleDragMode: 'pan',
      canvasRightClickMode: 'menu',
      mmIncludeHookDefault: true,
      autoSaveEnabled: true,
      autoSnapshotIntervalMin: 10,
      autoSnapshotMaxCount: 30,
      workspaceSidebarWidth: PANEL_WIDTH_SPECS.workspaceSidebar.defaultWidth,
      inspectorWidth: PANEL_WIDTH_SPECS.inspector.defaultWidth,
      aiPanelWidth: PANEL_WIDTH_SPECS.aiPanel.defaultWidth,
      collapsedInspectorSections: {},
      customShortcuts: {}
    });
    broadcastWindowSync({ domain: 'ui-prefs', patch: { resetAll: true } });
  },
  openModal: (modal, options) => {
    const cur = get();
    if (
      modal !== 'none' &&
      !options?.inline &&
      canDelegateToElectronModalWindow(cur.platformKind, modal)
    ) {
      set({ contextMenu: null });
      const params = modal === 'settings' ? { section: cur.settingsSection } : undefined;
      invokeElectronModal(
        window.electronAPI?.openModalWindow?.(modal, params),
        () =>
          set({
            activeModal: modal,
            modalStack: [],
            pendingDirtyAction: null,
            contextMenu: null
          })
      );
      return;
    }
    if (
      modal !== 'none' &&
      cur.platformKind === 'electron' &&
      isStandaloneModalWindowContext() &&
      window.electronAPI?.dispatchMainAction
    ) {
      void window.electronAPI.dispatchMainAction({ type: 'modal:open-in-main', modal });
      return;
    }
    set((s) => {
      if (modal === 'none') {
        return {
          activeModal: 'none',
          modalStack: [],
          pendingDirtyAction: null,
          contextMenu: null
        };
      }
      if (options?.push && s.activeModal !== 'none') {
        if (s.activeModal === modal) {
          return { contextMenu: null };
        }
        const nextStack =
          s.modalStack[s.modalStack.length - 1] === s.activeModal
            ? s.modalStack
            : [...s.modalStack, s.activeModal];
        return {
          activeModal: modal,
          modalStack: nextStack,
          contextMenu: null
        };
      }
      return {
        activeModal: modal,
        modalStack: [],
        pendingDirtyAction: modal === 'unsavedGuard' ? s.pendingDirtyAction : null,
        contextMenu: null,
        ...(modal === 'quickSwitcher' ? { quickSwitcherInitialMode: 'all' as const } : {})
      };
    });
  },
  toggleModal: (modal) => {
    const cur = get();
    if (cur.activeModal === modal) {
      set({
        activeModal: 'none',
        modalStack: [],
        pendingDirtyAction: null
      });
      return;
    }
    if (canDelegateToElectronModalWindow(cur.platformKind, modal)) {
      set({ contextMenu: null });
      if (cur.openModalWindows.includes(modal)) {
        invokeElectronModal(window.electronAPI?.closeModalWindow?.(modal), () =>
          set({ activeModal: 'none', modalStack: [], pendingDirtyAction: null })
        );
      } else {
        const params = modal === 'settings' ? { section: cur.settingsSection } : undefined;
        invokeElectronModal(window.electronAPI?.openModalWindow?.(modal, params), () =>
          set((s) =>
            s.activeModal === modal
              ? { activeModal: 'none', modalStack: [], pendingDirtyAction: null }
              : { activeModal: modal, modalStack: [], pendingDirtyAction: null, contextMenu: null }
          )
        );
      }
      return;
    }
    set((s) => {
      if (s.activeModal === modal) {
        return {
          activeModal: 'none',
          modalStack: [],
          pendingDirtyAction: null
        };
      }
      return {
        activeModal: modal,
        modalStack: [],
        pendingDirtyAction: null,
        contextMenu: null,
        ...(modal === 'quickSwitcher' ? { quickSwitcherInitialMode: 'all' as const } : {})
      };
    });
  },
  closeModal: () => {
    if (isStandaloneModalWindowContext() && typeof window !== 'undefined' && window.electronAPI?.windowClose) {
      void window.electronAPI.windowClose();
      return;
    }
    const pendingCancel =
      get().activeModal === 'unsavedGuard' ? get().pendingDirtyAction?.onCancel : undefined;
    set((s) => {
      if (s.modalStack.length > 0) {
        const prev = s.modalStack[s.modalStack.length - 1];
        return {
          activeModal: prev,
          modalStack: s.modalStack.slice(0, -1),
          pendingDirtyAction: null
        };
      }
      return {
        activeModal: 'none',
        modalStack: [],
        pendingDirtyAction: null
      };
    });
    pendingCancel?.();
  },
  closeAllModals: () => {
    if (isStandaloneModalWindowContext() && typeof window !== 'undefined' && window.electronAPI?.windowClose) {
      void window.electronAPI.windowClose();
      return;
    }
    set({
      activeModal: 'none',
      modalStack: [],
      pendingDirtyAction: null
    });
  },
  setSearchOpen: (open) =>
    set((s) => ({
      searchOpen: open,
      ...(open ? {} : { searchQuery: '', searchMatches: [], searchIndex: 0 })
    })),
  setSearchQuery: (q, matches = [], index = 0) =>
    set({
      searchQuery: q,
      searchMatches: matches,
      searchIndex: matches.length > 0 ? Math.max(0, Math.min(index, matches.length - 1)) : 0
    }),
  setSearchIndex: (index) =>
    set((s) => ({
      searchIndex:
        s.searchMatches.length > 0
          ? Math.max(0, Math.min(index, s.searchMatches.length - 1))
          : 0
    })),
  setSearchOptions: (patch) => set((s) => ({ ...s, ...patch })),
  stepSearch: (delta) => {
    const { searchMatches, searchIndex } = get();
    if (searchMatches.length === 0) return null;
    const next = (searchIndex + delta + searchMatches.length) % searchMatches.length;
    set({ searchIndex: next });
    return searchMatches[next];
  },
  setFilterOpen: (open) => set({ filterOpen: open }),
  setFilterCriteria: (patch) =>
    set((s) => ({
      filterCriteria: { ...s.filterCriteria, ...patch }
    })),
  resetFilterCriteria: () =>
    set((s) => ({
      filterCriteria: { mode: s.filterCriteria.mode }
    })),
  setRelationDraftFromId: (id) => set({ relationDraftFromId: id }),
  setNotePopoverTopicId: (id) =>
    set({ notePopoverTopicId: id, linkPopoverTopicId: null, commentPopoverTopicId: null }),
  setLinkPopoverTopicId: (id) =>
    set({ linkPopoverTopicId: id, notePopoverTopicId: null, commentPopoverTopicId: null }),
  setCommentPopoverTopicId: (id) =>
    set({ commentPopoverTopicId: id, notePopoverTopicId: null, linkPopoverTopicId: null }),
  setCommentCenterOpen: (open) =>
    set((s) => ({
      commentCenterOpen: open,
      commentPopoverTopicId: open ? null : s.commentPopoverTopicId
    })),
  toggleCommentCenter: () => {
    get().setCommentCenterOpen(!get().commentCenterOpen);
  },
  openDecryptModal: (payload) =>
    set({
      pendingEncryptedFile: payload,
      activeModal: 'decryptModal',
      modalStack: [],
      contextMenu: null
    }),
  clearPendingEncryptedFile: () => set({ pendingEncryptedFile: null }),
  setEditingRelationshipId: (id) => set({ editingRelationshipId: id }),
  setEditingBoundary: (b) => set({ editingBoundary: b }),
  setEditingCalloutTopicId: (id) => set({ editingCalloutTopicId: id }),
  setContextMenu: (menu) => set({ contextMenu: menu }),
  requestWithDirtyGuard: (isDirty, title, onProceed, options) => {
    if (!isDirty) {
      void onProceed();
      return;
    }
    set((s) => {
      const canPush = s.activeModal !== 'none' && s.activeModal !== 'unsavedGuard';
      const nextStack =
        canPush && s.modalStack[s.modalStack.length - 1] !== s.activeModal
          ? [...s.modalStack, s.activeModal as ActiveModalKind]
          : s.modalStack;
      return {
        activeModal: 'unsavedGuard',
        modalStack: nextStack,
        pendingDirtyAction: {
          title,
          onProceed,
          variant: options?.variant,
          onCancel: options?.onCancel,
          docTitle: options?.docTitle,
          dirtyCount: options?.dirtyCount,
          onSave: options?.onSave
        },
        contextMenu: null
      };
    });
  },
  clearPendingDirtyAction: (options) => {
    if (options?.skipCancel) {
      set({ pendingDirtyAction: null });
    }
    get().closeModal();
  },
  requestFocusNode: (nodeId) =>
    set((s) => ({
      focusNodeRequest: { nodeId, seq: (s.focusNodeRequest?.seq || 0) + 1 }
    })),
  showToast: (msg) => {
    if (toastTimeout) clearTimeout(toastTimeout);
    set({ toast: msg });
    toastTimeout = setTimeout(() => {
      set({ toast: null });
    }, 2800);
  },
  setPlatformInfo: (platformKind, osPlatform) =>
    set((s) => ({
      platformKind,
      osPlatform,
      sidebarTab: platformKind === 'electron' ? s.sidebarTab : 'files'
    })),
  setIsMaximized: (isMaximized) => set({ isMaximized }),
  setIsFullScreen: (isFullScreen) => set({ isFullScreen })
}));

registerLocalePreferenceBridge((pref) => {
  useUIStore.getState().setLocalePreference(pref);
});
