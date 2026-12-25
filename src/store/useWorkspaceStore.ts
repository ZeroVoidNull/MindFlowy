import { create } from 'zustand';
import { t } from '../core/i18n';
import { exportToFreeMindMM } from '../core/io/freemindIO';
import { createWorkbookFromTemplate, makeId } from '../core/model/factory';
import { pruneVersionSnapshots } from '../core/model/snapshotPolicy';
import { countTopics } from '../core/model/treeUtils';
import type { Workbook } from '../core/model/types';
import { getPlatformAdapter } from '../platform';
import type { TrashEntry, VersionSnapshot, WorkspaceEntry } from '../platform/adapter';
import { broadcastWindowSync } from '../window/windowSync';
import { useRemoteServerStore } from './useRemoteServerStore';
import { useUIStore } from './useUIStore';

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
  if (typeof localStorage === 'undefined') return;
  let candidate = list;
  while (candidate.length >= 0) {
    try {
      localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(candidate));
      return;
    } catch {
      if (candidate.length === 0) return;
      candidate = pruneVersionSnapshots(candidate, Math.max(0, Math.floor(candidate.length * 0.7)));
    }
  }
}

function isUsingDesktopRemoteWorkspace(): boolean {
  const adapter = getPlatformAdapter();
  if (adapter.kind !== 'electron') return false;
  const remote = useRemoteServerStore.getState();
  return remote.activeWorkspaceScope === 'remote' && remote.isRemoteConnected();
}

export interface WorkspaceStoreState {
  workspaceInfo: { rootPath: string; label: string; canChangeRoot: boolean };
  entries: WorkspaceEntry[];
  trashEntries: TrashEntry[];
  trashLoading: boolean;
  recentFiles: string[];
  favoritePaths: string[];
  snapshots: VersionSnapshot[];
  loading: boolean;
  searchQuery: string;
  sortBy: 'updatedAt' | 'name' | 'size';
  expandedFolders: Record<string, boolean>;
  activeFolderRelPath: string;

  refreshWorkspace: () => Promise<void>;
  refreshTrash: () => Promise<void>;
  refreshSnapshots: () => Promise<void>;
  chooseWorkspaceDirectory: () => Promise<boolean>;
  createFolder: (folderRelPath: string) => Promise<boolean>;
  renameEntry: (
    targetPath: string,
    newName: string
  ) => Promise<{ newPath: string; newName: string } | null>;
  duplicateFile: (targetPath: string) => Promise<{ newPath: string; newName: string } | null>;
  deleteEntry: (targetPath: string) => Promise<boolean>;
  restoreFromTrash: (id: string) => Promise<{ restoredPath: string; renamed?: boolean } | null>;
  permanentlyDeleteFromTrash: (id: string) => Promise<boolean>;
  emptyTrash: () => Promise<number>;
  revealEntry: (targetPath: string) => Promise<void>;

  pushLocalFileToRemote: (localPath: string, remoteFolderRelPath?: string) => Promise<string | null>;
  pullRemoteFileToLocal: (remotePath: string, localFolderRelPath?: string) => Promise<string | null>;

  toggleFavorite: (filePath: string) => void;
  removeRecent: (filePath: string) => Promise<void>;
  clearRecents: () => Promise<void>;

  setSearchQuery: (q: string) => void;
  setSortBy: (sort: 'updatedAt' | 'name' | 'size') => void;
  toggleFolderExpanded: (relPath: string) => void;
  setActiveFolderRelPath: (relPath: string) => void;

  recordSnapshot: (
    wb: Workbook,
    docTitle: string,
    xmlContent: string,
    options?: { source?: 'manual' | 'auto' }
  ) => void;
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
  trashEntries: [],
  trashLoading: false,
  recentFiles: [],
  favoritePaths: readFavorites(),
  snapshots: readSnapshots(),
  loading: false,
  searchQuery: '',
  sortBy: 'updatedAt',
  expandedFolders: {},
  activeFolderRelPath: '',

  refreshTrash: async () => {
    set({ trashLoading: true });
    try {
      let trashEntries: TrashEntry[] = [];
      if (isUsingDesktopRemoteWorkspace()) {
        const remote = useRemoteServerStore.getState();
        const client = remote.getConnectedClient();
        if (client) {
          trashEntries = await client.listTrash(remote.activeRemoteSpaceId);
        }
      } else {
        const adapter = getPlatformAdapter();
        if (adapter.listTrashEntries) {
          trashEntries = await adapter.listTrashEntries();
        }
      }
      set({ trashEntries });
    } catch {
      // ignore if server auth not yet unlocked or unsupported
    } finally {
      set({ trashLoading: false });
    }
  },

  refreshSnapshots: async () => {
    try {
      const list = await useRemoteServerStore
        .getState()
        .loadSyncedSnapshots(readSnapshots());
      set({ snapshots: list });
    } catch {
      // keep existing snapshots
    }
  },

  refreshWorkspace: async () => {
    const adapter = getPlatformAdapter();
    set({ loading: true });
    try {
      // Desktop connected to self-hosted remote workspace
      if (isUsingDesktopRemoteWorkspace()) {
        const remote = useRemoteServerStore.getState();
        const client = remote.getConnectedClient();
        if (client) {
          const profile = remote.getActiveProfile();
          const activeSpace = remote.getActiveTeamSpace();
          const [entries, trashEntries] = await Promise.all([
            client.listEntries(remote.activeRemoteSpaceId),
            client.listTrash(remote.activeRemoteSpaceId).catch(() => [])
          ]);
          const userLabel = remote.currentUser
            ? ` · ${remote.currentUser.displayName || remote.currentUser.username}`
            : '';
          const info = {
            rootPath: profile?.url || 'remote',
            label: activeSpace
              ? `${profile?.name || '自部署云端'} · ${activeSpace.name}`
              : `${profile?.name || '自部署云端'}${userLabel}`,
            canChangeRoot: false
          };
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
              trashEntries,
              favoritePaths: readFavorites(),
              expandedFolders: nextExpanded
            };
          });
          return;
        }
      }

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
          const savedSample = await adapter.saveFile(t('defaults.sampleFilename'), sampleXml, {
            targetFolderRelPath: sampleFolder
          });
          // Do not treat the seeded sample as a user-opened recent file on first launch
          if (savedSample?.filePath && adapter.removeRecentFile) {
            await adapter.removeRecentFile(savedSample.filePath);
          }
        }
        localStorage.setItem(SEEDED_BROWSER_WS_KEY, 'true');
      }

      const [info, entries, recentFiles, trashEntries] = await Promise.all([
        adapter.getWorkspaceInfo?.() ??
          Promise.resolve({ rootPath: '', label: t('defaults.localWorkspace'), canChangeRoot: false }),
        adapter.listWorkspaceEntries?.() ?? Promise.resolve([]),
        adapter.getRecentFiles(),
        adapter.listTrashEntries?.().catch(() => []) ?? Promise.resolve([])
      ]);

      const remoteState = useRemoteServerStore.getState();
      const activeTeamSpace = remoteState.getActiveTeamSpace();
      const enrichedInfo =
        adapter.kind === 'server' && activeTeamSpace
          ? {
              ...info,
              label: activeTeamSpace.name
            }
          : adapter.kind === 'server' && remoteState.currentUser
            ? {
                ...info,
                label: `${remoteState.currentUser.displayName || remoteState.currentUser.username} (@${remoteState.currentUser.username})`
              }
            : info;

      set((s) => {
        const nextExpanded = { ...s.expandedFolders };
        for (const e of entries) {
          if (e.kind === 'directory' && nextExpanded[e.relPath] === undefined) {
            nextExpanded[e.relPath] = true;
          }
        }
        return {
          workspaceInfo: enrichedInfo,
          entries,
          trashEntries,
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
    // Keep mindmaps custom storage directory in sync with workspace root
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    if (api?.storagePolicyUpdate) {
      await api.storagePolicyUpdate({ mindmaps: { localDir: chosen } }).catch(() => {});
      await useRemoteServerStore.getState().refreshStoragePolicy();
    }
    set({ activeFolderRelPath: '' });
    await get().refreshWorkspace();
    broadcastWindowSync({ domain: 'workspace-refresh' });
    broadcastWindowSync({ domain: 'storage-policy-refresh' });
    return true;
  },

  createFolder: async (folderRelPath) => {
    const clean = folderRelPath.trim().replace(/^\/+|\/+$/g, '');
    if (!clean) return false;

    let ok = false;
    if (isUsingDesktopRemoteWorkspace()) {
      const client = useRemoteServerStore.getState().getConnectedClient();
      if (!client) return false;
      ok = await client.createFolder(clean);
    } else {
      const adapter = getPlatformAdapter();
      if (!adapter.createWorkspaceFolder) return false;
      ok = await adapter.createWorkspaceFolder(clean);
    }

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
    let res: { newPath: string; newName: string } | null = null;
    if (isUsingDesktopRemoteWorkspace()) {
      const client = useRemoteServerStore.getState().getConnectedClient();
      if (!client) return null;
      res = await client.renameEntry(targetPath, newName).catch(() => null);
    } else {
      const adapter = getPlatformAdapter();
      if (!adapter.renameWorkspaceEntry) return null;
      res = await adapter.renameWorkspaceEntry(targetPath, newName);
    }

    if (res) {
      const favs = get().favoritePaths;
      if (favs.includes(targetPath)) {
        const nextFavs = favs.map((f) => (f === targetPath ? res!.newPath : f));
        writeFavorites(nextFavs);
        set({ favoritePaths: nextFavs });
      }
      await get().refreshWorkspace();
      broadcastWindowSync({ domain: 'workspace-refresh' });
    }
    return res;
  },

  duplicateFile: async (targetPath) => {
    let res: { newPath: string; newName: string } | null = null;
    if (isUsingDesktopRemoteWorkspace()) {
      const client = useRemoteServerStore.getState().getConnectedClient();
      if (!client) return null;
      res = await client.duplicateFile(targetPath).catch(() => null);
    } else {
      const adapter = getPlatformAdapter();
      if (!adapter.duplicateWorkspaceFile) return null;
      res = await adapter.duplicateWorkspaceFile(targetPath);
    }

    if (res) {
      await get().refreshWorkspace();
      broadcastWindowSync({ domain: 'workspace-refresh' });
    }
    return res;
  },

  deleteEntry: async (targetPath) => {
    let ok = false;
    if (isUsingDesktopRemoteWorkspace()) {
      const client = useRemoteServerStore.getState().getConnectedClient();
      if (!client) return false;
      await client.deleteEntry(targetPath);
      ok = true;
    } else {
      const adapter = getPlatformAdapter();
      if (!adapter.deleteWorkspaceEntry) return false;
      ok = await adapter.deleteWorkspaceEntry(targetPath);
    }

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

  restoreFromTrash: async (id) => {
    let res: { restoredPath: string; renamed?: boolean } | null = null;
    if (isUsingDesktopRemoteWorkspace()) {
      const remote = useRemoteServerStore.getState();
      const client = remote.getConnectedClient();
      if (!client) return null;
      res = await client.restoreTrash(id, remote.activeRemoteSpaceId);
    } else {
      const adapter = getPlatformAdapter();
      if (!adapter.restoreTrashEntry) return null;
      res = await adapter.restoreTrashEntry(id);
    }
    if (res) {
      await get().refreshWorkspace();
      broadcastWindowSync({ domain: 'workspace-refresh' });
    }
    return res;
  },

  permanentlyDeleteFromTrash: async (id) => {
    let ok = false;
    if (isUsingDesktopRemoteWorkspace()) {
      const remote = useRemoteServerStore.getState();
      const client = remote.getConnectedClient();
      if (!client) return false;
      ok = await client.permanentlyDeleteTrash(id, remote.activeRemoteSpaceId);
    } else {
      const adapter = getPlatformAdapter();
      if (!adapter.permanentlyDeleteTrashEntry) return false;
      ok = await adapter.permanentlyDeleteTrashEntry(id);
    }
    if (ok) {
      await get().refreshTrash();
      broadcastWindowSync({ domain: 'workspace-refresh' });
    }
    return ok;
  },

  emptyTrash: async () => {
    let count = 0;
    if (isUsingDesktopRemoteWorkspace()) {
      const remote = useRemoteServerStore.getState();
      const client = remote.getConnectedClient();
      if (!client) return 0;
      count = await client.emptyTrash(remote.activeRemoteSpaceId);
    } else {
      const adapter = getPlatformAdapter();
      if (!adapter.emptyTrash) return 0;
      count = await adapter.emptyTrash();
    }
    await get().refreshTrash();
    broadcastWindowSync({ domain: 'workspace-refresh' });
    return count;
  },

  revealEntry: async (targetPath) => {
    if (isUsingDesktopRemoteWorkspace()) return;
    const adapter = getPlatformAdapter();
    await adapter.revealInFileManager?.(targetPath);
  },

  pushLocalFileToRemote: async (localPath, remoteFolderRelPath) => {
    const adapter = getPlatformAdapter();
    const client = useRemoteServerStore.getState().getConnectedClient();
    if (adapter.kind !== 'electron' || !adapter.readWorkspaceFile || !client) return null;

    const opened = await adapter.readWorkspaceFile(localPath);
    const leaf = opened.fileName || localPath.split(/[/\\]/).pop() || 'document.mm';
    const cleanFolder = (remoteFolderRelPath || '').trim().replace(/^\/+|\/+$/g, '');
    const targetRel = cleanFolder ? `${cleanFolder}/${leaf}` : leaf;
    await client.writeFile(targetRel, opened.data);
    if (isUsingDesktopRemoteWorkspace()) {
      await get().refreshWorkspace();
    }
    return targetRel;
  },

  pullRemoteFileToLocal: async (remotePath, localFolderRelPath) => {
    const adapter = getPlatformAdapter();
    const client = useRemoteServerStore.getState().getConnectedClient();
    if (adapter.kind !== 'electron' || !client) return null;

    const { data } = await client.readFileWithMeta(remotePath);
    const parts = remotePath.split('/');
    const fileName = parts[parts.length - 1] || 'document.mm';
    const parentFolder = localFolderRelPath ?? parts.slice(0, -1).join('/');
    const saved = await adapter.saveFile(fileName, data, {
      targetFolderRelPath: parentFolder
    });
    if (!saved) return null;
    if (!isUsingDesktopRemoteWorkspace()) {
      await get().refreshWorkspace();
    }
    return saved.filePath || saved.savedName;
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
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem('mf_last_opened_file_v1');
        if (raw) {
          const parsed = JSON.parse(raw) as { filePath?: string };
          if (parsed?.filePath === filePath) {
            localStorage.removeItem('mf_last_opened_file_v1');
          }
        }
      }
    } catch {
      // ignore
    }
    broadcastWindowSync({ domain: 'workspace-refresh' });
  },

  clearRecents: async () => {
    const adapter = getPlatformAdapter();
    await adapter.clearRecentFiles?.();
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('mf_last_opened_file_v1');
      }
    } catch {
      // ignore
    }
    set({ recentFiles: [] });
    broadcastWindowSync({ domain: 'workspace-refresh' });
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

  recordSnapshot: (wb, docTitle, xmlContent, options) => {
    const source: 'manual' | 'auto' = options?.source === 'auto' ? 'auto' : 'manual';
    const prev = get().snapshots;

    // Never downgrade an existing manual (or identical) snapshot when an auto snapshot matches its XML
    if (source === 'auto' && prev.some((x) => x.xmlContent === xmlContent)) {
      return;
    }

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
      xmlContent,
      source
    };
    const maxCount = useUIStore.getState().autoSnapshotMaxCount || 30;
    const deduped = [snap, ...prev.filter((x) => x.xmlContent !== xmlContent)];
    const next = pruneVersionSnapshots(deduped, maxCount);
    const keptIds = new Set(next.map((x) => x.id));
    const dropped = prev.filter((x) => !keptIds.has(x.id));
    writeSnapshots(next);
    set({ snapshots: next });
    if (keptIds.has(snap.id)) {
      void useRemoteServerStore.getState().persistSnapshotAsset(snap);
    }
    for (const old of dropped) {
      void useRemoteServerStore.getState().deleteSnapshotAsset(old.id);
    }
  },

  deleteSnapshot: (id) => {
    const next = get().snapshots.filter((s) => s.id !== id);
    writeSnapshots(next);
    set({ snapshots: next });
    void useRemoteServerStore.getState().deleteSnapshotAsset(id);
  },

  clearSnapshots: () => {
    writeSnapshots([]);
    set({ snapshots: [] });
    void useRemoteServerStore.getState().clearSnapshotAssets();
  }
}));
