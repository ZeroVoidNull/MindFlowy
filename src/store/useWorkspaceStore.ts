import { create } from 'zustand';
import { t } from '../core/i18n';
import { exportToFreeMindMM } from '../core/io/freemindIO';
import { createWorkbookFromTemplate, makeId } from '../core/model/factory';
import { countTopics } from '../core/model/treeUtils';
import type { Workbook } from '../core/model/types';
import { getPlatformAdapter } from '../platform';
import type { VersionSnapshot, WorkspaceEntry } from '../platform/adapter';
import { broadcastWindowSync } from '../window/windowSync';

const FAVORITES_KEY = 'mf_favorite_files_v1';
const SNAPSHOTS_KEY = 'mf_version_snapshots_v1';
const SEEDED_BROWSER_WS_KEY = 'mf_browser_ws_seeded_v1';

function readFavorites(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(FAVORITES_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeFavorites(paths: string[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(paths));
    }
  } catch {
    // ignore
  }
}

function readSnapshots(): VersionSnapshot[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(SNAPSHOTS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function writeSnapshots(list: VersionSnapshot[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(list.slice(0, 15)));
    }
  } catch {
    // ignore quota issues
  }
}

export interface WorkspaceStoreState {
  workspaceInfo: { rootPath: string; label: string; canChangeRoot: boolean };
  entries: WorkspaceEntry[];
  recentFiles: string[];
  favoritePaths: string[];
  snapshots: VersionSnapshot[];
  loading: boolean;
  searchQuery: string;
  sortBy: 'updatedAt' | 'name' | 'size';
  expandedFolders: Record<string, boolean>;
  activeFolderRelPath: string;

  refreshWorkspace: () => Promise<void>;
  chooseWorkspaceDirectory: () => Promise<boolean>;
  createFolder: (folderRelPath: string) => Promise<boolean>;
  renameEntry: (
    targetPath: string,
    newName: string
  ) => Promise<{ newPath: string; newName: string } | null>;
  duplicateFile: (targetPath: string) => Promise<{ newPath: string; newName: string } | null>;
  deleteEntry: (targetPath: string) => Promise<boolean>;
  revealEntry: (targetPath: string) => Promise<void>;

  toggleFavorite: (filePath: string) => void;
  removeRecent: (filePath: string) => Promise<void>;
  clearRecents: () => Promise<void>;

  setSearchQuery: (q: string) => void;
  setSortBy: (sort: 'updatedAt' | 'name' | 'size') => void;
  toggleFolderExpanded: (relPath: string) => void;
  setActiveFolderRelPath: (relPath: string) => void;

  recordSnapshot: (wb: Workbook, docTitle: string, xmlContent: string) => void;
  deleteSnapshot: (id: string) => void;
  clearSnapshots: () => void;
}

export const useWorkspaceStore = create<WorkspaceStoreState>((set, get) => ({
  workspaceInfo: {
    rootPath: '',
    label: t('defaults.localWorkspace'),
    canChangeRoot: false
  },
  entries: [],
  recentFiles: [],
  favoritePaths: readFavorites(),
  snapshots: readSnapshots(),
  loading: false,
  searchQuery: '',
  sortBy: 'updatedAt',
  expandedFolders: {},
  activeFolderRelPath: '',

  refreshWorkspace: async () => {
    const adapter = getPlatformAdapter();
    set({ loading: true });
    try {
      // Seed default sample in Browser-Local mode on first visit so workspace isn't blank
      if (
        adapter.kind === 'browser-local' &&
        typeof localStorage !== 'undefined' &&
        !localStorage.getItem(SEEDED_BROWSER_WS_KEY)
      ) {
        const existing = (await adapter.listWorkspaceEntries?.()) || [];
        if (existing.length === 0) {
          const sampleFolder = t('defaults.sampleFolder');
          await adapter.createWorkspaceFolder?.(sampleFolder);
          const sampleWb = createWorkbookFromTemplate('product-roadmap');
          const sampleXml = exportToFreeMindMM(sampleWb, {
            includeHook: true,
            availableCustomGroups: sampleWb.embeddedCustomMarkers
          });
          await adapter.saveFile(t('defaults.sampleFilename'), sampleXml, {
            targetFolderRelPath: sampleFolder
          });
        }
        localStorage.setItem(SEEDED_BROWSER_WS_KEY, 'true');
      }

      const [info, entries, recentFiles] = await Promise.all([
        adapter.getWorkspaceInfo?.() ??
          Promise.resolve({ rootPath: '', label: t('defaults.localWorkspace'), canChangeRoot: false }),
        adapter.listWorkspaceEntries?.() ?? Promise.resolve([]),
        adapter.getRecentFiles()
      ]);

      set((s) => {
        const nextExpanded = { ...s.expandedFolders };
        for (const e of entries) {
          if (e.kind === 'directory' && nextExpanded[e.relPath] === undefined) {
            nextExpanded[e.relPath] = true;
          }
        }
        return {
          workspaceInfo: info,
          entries,
          recentFiles,
          favoritePaths: readFavorites(),
          expandedFolders: nextExpanded
        };
      });
    } catch {
      // ignore if server auth not yet unlocked
    } finally {
      set({ loading: false });
    }
  },

  chooseWorkspaceDirectory: async () => {
    const adapter = getPlatformAdapter();
    if (!adapter.chooseWorkspaceRoot) return false;
    const chosen = await adapter.chooseWorkspaceRoot();
    if (!chosen) return false;
    set({ activeFolderRelPath: '' });
    await get().refreshWorkspace();
    broadcastWindowSync({ domain: 'workspace-refresh' });
    return true;
  },

  createFolder: async (folderRelPath) => {
    const adapter = getPlatformAdapter();
    if (!adapter.createWorkspaceFolder) return false;
    const clean = folderRelPath.trim().replace(/^\/+|\/+$/g, '');
    if (!clean) return false;
    const ok = await adapter.createWorkspaceFolder(clean);
    if (ok) {
      set((s) => ({
        expandedFolders: { ...s.expandedFolders, [clean]: true },
        activeFolderRelPath: clean
      }));
      await get().refreshWorkspace();
      broadcastWindowSync({ domain: 'workspace-refresh' });
    }
    return ok;
  },

  renameEntry: async (targetPath, newName) => {
    const adapter = getPlatformAdapter();
    if (!adapter.renameWorkspaceEntry) return null;
    const res = await adapter.renameWorkspaceEntry(targetPath, newName);
    if (res) {
      // Update favorites if renamed
      const favs = get().favoritePaths;
      if (favs.includes(targetPath)) {
        const nextFavs = favs.map((f) => (f === targetPath ? res.newPath : f));
        writeFavorites(nextFavs);
        set({ favoritePaths: nextFavs });
      }
      await get().refreshWorkspace();
      broadcastWindowSync({ domain: 'workspace-refresh' });
    }
    return res;
  },

  duplicateFile: async (targetPath) => {
    const adapter = getPlatformAdapter();
    if (!adapter.duplicateWorkspaceFile) return null;
    const res = await adapter.duplicateWorkspaceFile(targetPath);
    if (res) {
      await get().refreshWorkspace();
      broadcastWindowSync({ domain: 'workspace-refresh' });
    }
    return res;
  },

  deleteEntry: async (targetPath) => {
    const adapter = getPlatformAdapter();
    if (!adapter.deleteWorkspaceEntry) return false;
    const ok = await adapter.deleteWorkspaceEntry(targetPath);
    if (ok) {
      const nextFavs = get().favoritePaths.filter(
        (f) => f !== targetPath && !f.startsWith(`${targetPath}/`)
      );
      writeFavorites(nextFavs);
      set((s) => ({
        favoritePaths: nextFavs,
        activeFolderRelPath:
          s.activeFolderRelPath === targetPath ||
          s.activeFolderRelPath.startsWith(`${targetPath}/`)
            ? ''
            : s.activeFolderRelPath
      }));
      await get().refreshWorkspace();
      broadcastWindowSync({ domain: 'workspace-refresh' });
    }
    return ok;
  },

  revealEntry: async (targetPath) => {
    const adapter = getPlatformAdapter();
    await adapter.revealInFileManager?.(targetPath);
  },

  toggleFavorite: (filePath) => {
    const cur = get().favoritePaths;
    const next = cur.includes(filePath)
      ? cur.filter((p) => p !== filePath)
      : [filePath, ...cur];
    writeFavorites(next);
    set({ favoritePaths: next });
    broadcastWindowSync({ domain: 'workspace-refresh' });
  },

  removeRecent: async (filePath) => {
    const adapter = getPlatformAdapter();
    if (adapter.removeRecentFile) {
      const next = await adapter.removeRecentFile(filePath);
      set({ recentFiles: next });
    } else {
      set((s) => ({ recentFiles: s.recentFiles.filter((p) => p !== filePath) }));
    }
  },

  clearRecents: async () => {
    const adapter = getPlatformAdapter();
    await adapter.clearRecentFiles?.();
    set({ recentFiles: [] });
  },

  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setSortBy: (sortBy) => set({ sortBy }),

  toggleFolderExpanded: (relPath) =>
    set((s) => ({
      expandedFolders: {
        ...s.expandedFolders,
        [relPath]: !s.expandedFolders[relPath]
      }
    })),

  setActiveFolderRelPath: (activeFolderRelPath) => set({ activeFolderRelPath }),

  recordSnapshot: (wb, docTitle, xmlContent) => {
    let topicCount = 0;
    for (const s of wb.sheets) {
      topicCount += countTopics(s.rootTopic, true);
    }
    const snap: VersionSnapshot = {
      id: makeId('snap'),
      filePath: wb.filePath || `${docTitle}.mm`,
      docTitle,
      createdAt: new Date().toISOString(),
      topicCount,
      size: new Blob([xmlContent]).size,
      xmlContent
    };
    const next = [snap, ...get().snapshots.filter((x) => x.xmlContent !== xmlContent)].slice(0, 15);
    writeSnapshots(next);
    set({ snapshots: next });
  },

  deleteSnapshot: (id) => {
    const next = get().snapshots.filter((s) => s.id !== id);
    writeSnapshots(next);
    set({ snapshots: next });
  },

  clearSnapshots: () => {
    writeSnapshots([]);
    set({ snapshots: [] });
  }
}));
