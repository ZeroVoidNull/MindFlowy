import { create } from 'zustand';
import { t } from '../core/i18n';
import { codecRegistry } from '../core/io/codecRegistry';
import { isEncryptedMindFlowyEnvelope } from '../core/io/cryptoIO';
import { exportToFreeMindMM } from '../core/io/freemindIO';
import { createWorkbookFromTemplate, makeId } from '../core/model/factory';
import { pruneVersionSnapshots } from '../core/model/snapshotPolicy';
import { countTopics } from '../core/model/treeUtils';
import type { Workbook } from '../core/model/types';
import {
  extractDocSearchIndex,
  type WorkspaceDocIndexEntry
} from '../core/model/workspaceSearch';
import { getPlatformAdapter } from '../platform';
import type { TrashEntry, VersionSnapshot, WorkspaceEntry } from '../platform/adapter';
import { broadcastWindowSync } from '../window/windowSync';
import { useRemoteServerStore } from './useRemoteServerStore';
import { useUIStore } from './useUIStore';

const FAVORITES_KEY = 'mf_favorite_files_v1';
const SNAPSHOTS_KEY = 'mf_version_snapshots_v1';
const SEEDED_BROWSER_WS_KEY = 'mf_browser_ws_seeded_v1';
const INDEXABLE_SEARCH_EXTENSIONS = new Set(['.mm', '.xmind', '.md', '.opml', '.canvas']);
const SEARCH_INDEX_CONCURRENCY = 4;

let inFlightSearchIndexRun: {
  signature: string;
  generation: number;
  promise: Promise<WorkspaceDocIndexEntry[]>;
} | null = null;
const skippedSearchCacheKeys = new Set<string>();
let searchIndexGeneration = 0;
let latestSearchIndexRunId = 0;

function invalidateSearchIndexState(pathPrefix?: string): void {
  searchIndexGeneration += 1;
  inFlightSearchIndexRun = null;
  if (!pathPrefix) {
    skippedSearchCacheKeys.clear();
    return;
  }
  const exactPrefix = `${pathPrefix}::`;
  const childPrefix = `${pathPrefix}/`;
  for (const key of skippedSearchCacheKeys) {
    if (key.startsWith(exactPrefix) || key.startsWith(childPrefix)) {
      skippedSearchCacheKeys.delete(key);
    }
  }
}

function getNormalizedEntryExt(entry: WorkspaceEntry): string {
  if (entry.ext) {
    const clean = entry.ext.trim().toLowerCase();
    return clean.startsWith('.') ? clean : `.${clean}`;
  }
  const source = (entry.name || entry.path || '').toLowerCase();
  const dotIdx = source.lastIndexOf('.');
  return dotIdx >= 0 ? source.slice(dotIdx) : '';
}

function isIndexableWorkspaceFile(entry: WorkspaceEntry): boolean {
  if (entry.kind !== 'file') return false;
  return INDEXABLE_SEARCH_EXTENSIONS.has(getNormalizedEntryExt(entry));
}

function buildSearchCacheKey(filePath: string, updatedAt: string): string {
  return `${filePath}::${updatedAt}`;
}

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
  docSearchIndex: Record<string, WorkspaceDocIndexEntry>;
  indexingSearch: boolean;

  refreshWorkspace: () => Promise<void>;
  refreshTrash: () => Promise<void>;
  refreshSnapshots: () => Promise<void>;
  ensureSearchIndex: () => Promise<WorkspaceDocIndexEntry[]>;
  invalidateSearchIndex: () => void;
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
  docSearchIndex: {},
  indexingSearch: false,

  invalidateSearchIndex: () => {
    invalidateSearchIndexState();
    set({ docSearchIndex: {}, indexingSearch: false });
  },

  ensureSearchIndex: async () => {
    const indexableEntries = get().entries.filter(isIndexableWorkspaceFile);
    const activeCacheKeys = new Set(
      indexableEntries.map((e) => buildSearchCacheKey(e.path, e.updatedAt || ''))
    );
    const signature = Array.from(activeCacheKeys).sort().join('\n');

    if (
      inFlightSearchIndexRun &&
      inFlightSearchIndexRun.signature === signature &&
      inFlightSearchIndexRun.generation === searchIndexGeneration
    ) {
      return inFlightSearchIndexRun.promise;
    }

    const runGeneration = searchIndexGeneration;
    const runId = ++latestSearchIndexRunId;

    const run = (async (): Promise<WorkspaceDocIndexEntry[]> => {
      // Prune skipped/unreadable keys for deleted or modified files
      for (const key of skippedSearchCacheKeys) {
        if (!activeCacheKeys.has(key)) {
          skippedSearchCacheKeys.delete(key);
        }
      }

      const currentCache = get().docSearchIndex;
      const nextIndex: Record<string, WorkspaceDocIndexEntry> = {};
      const pending: WorkspaceEntry[] = [];

      for (const entry of indexableEntries) {
        const updatedAt = entry.updatedAt || '';
        const cacheKey = buildSearchCacheKey(entry.path, updatedAt);
        const cached = currentCache[cacheKey] || currentCache[entry.path];
        if (cached && cached.filePath === entry.path && cached.updatedAt === updatedAt) {
          nextIndex[cacheKey] = cached;
        } else if (skippedSearchCacheKeys.has(cacheKey)) {
          // Previously determined encrypted/corrupt for this exact path + updatedAt
          continue;
        } else {
          pending.push(entry);
        }
      }

      if (pending.length === 0) {
        if (runGeneration !== searchIndexGeneration || runId !== latestSearchIndexRunId) {
          return Object.values(get().docSearchIndex);
        }
        const prevKeys = Object.keys(currentCache);
        const nextKeys = Object.keys(nextIndex);
        const changed =
          prevKeys.length !== nextKeys.length ||
          nextKeys.some((k) => currentCache[k] !== nextIndex[k]);
        if (changed) {
          set({ docSearchIndex: nextIndex });
        }
        return Object.values(nextIndex);
      }

      const adapter = getPlatformAdapter();
      const useRemoteDesktop = isUsingDesktopRemoteWorkspace();
      const remoteState = useRemoteDesktop ? useRemoteServerStore.getState() : null;
      const remoteClient = useRemoteDesktop ? remoteState?.getConnectedClient() ?? null : null;

      if (!useRemoteDesktop && !adapter.readWorkspaceFile) {
        if (runGeneration === searchIndexGeneration && runId === latestSearchIndexRunId) {
          set({ docSearchIndex: nextIndex });
        }
        return Object.values(nextIndex);
      }
      if (useRemoteDesktop && !remoteClient) {
        if (runGeneration === searchIndexGeneration && runId === latestSearchIndexRunId) {
          set({ docSearchIndex: nextIndex });
        }
        return Object.values(nextIndex);
      }

      set({ indexingSearch: true });
      const runSkippedKeys: string[] = [];
      try {
        let cursor = 0;
        const workerCount = Math.min(SEARCH_INDEX_CONCURRENCY, pending.length);

        const worker = async (): Promise<void> => {
          while (cursor < pending.length) {
            if (runGeneration !== searchIndexGeneration || runId !== latestSearchIndexRunId) {
              return;
            }
            const entry = pending[cursor];
            cursor += 1;
            const ext = getNormalizedEntryExt(entry);
            const updatedAt = entry.updatedAt || '';
            const cacheKey = buildSearchCacheKey(entry.path, updatedAt);

            try {
              let data: Uint8Array | string;
              let fileName = entry.name || entry.path.split(/[/\\]/).pop() || 'document.mm';

              if (useRemoteDesktop && remoteClient) {
                const remoteRes = await remoteClient.readFileWithMeta(
                  entry.path,
                  remoteState?.activeRemoteSpaceId
                );
                data = remoteRes.data;
              } else if (adapter.readWorkspaceFile) {
                const opened = await adapter.readWorkspaceFile(entry.path);
                data = opened.data;
                if (opened.fileName) fileName = opened.fileName;
              } else {
                continue;
              }

              // Skip encrypted MindFlowy envelopes cleanly without crashing or prompting
              if (ext !== '.xmind') {
                const textProbe =
                  typeof data === 'string' ? data : new TextDecoder().decode(data);
                if (isEncryptedMindFlowyEnvelope(textProbe)) {
                  runSkippedKeys.push(cacheKey);
                  continue;
                }
                data = textProbe;
              }

              const workbook = await codecRegistry.importFile(data, fileName);
              if (!workbook || !Array.isArray(workbook.sheets) || workbook.sheets.length === 0) {
                runSkippedKeys.push(cacheKey);
                continue;
              }

              const docTitle = fileName.replace(/\.[^.]+$/, '') || entry.name;
              nextIndex[cacheKey] = extractDocSearchIndex(workbook, {
                filePath: entry.path,
                relPath: entry.relPath || entry.path,
                docTitle,
                updatedAt
              });
            } catch {
              // Tolerate encrypted, binary-corrupt, or unreadable files gracefully and cache skip
              runSkippedKeys.push(cacheKey);
            }
          }
        };

        await Promise.all(Array.from({ length: workerCount }, () => worker()));

        // Stale-run guard: never overwrite newer workspace state or cleared index
        if (runGeneration !== searchIndexGeneration || runId !== latestSearchIndexRunId) {
          return Object.values(get().docSearchIndex);
        }

        for (const k of runSkippedKeys) {
          skippedSearchCacheKeys.add(k);
        }
        set({ docSearchIndex: nextIndex });
        return Object.values(nextIndex);
      } finally {
        if (runId === latestSearchIndexRunId) {
          set({ indexingSearch: false });
        }
      }
    })();

    inFlightSearchIndexRun = { signature, generation: runGeneration, promise: run };
    try {
      return await run;
    } finally {
      if (inFlightSearchIndexRun?.promise === run) {
        inFlightSearchIndexRun = null;
      }
    }
  },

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
    invalidateSearchIndexState();
    set({ activeFolderRelPath: '', docSearchIndex: {}, indexingSearch: false });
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
      invalidateSearchIndexState(targetPath);
      const favs = get().favoritePaths;
      if (favs.includes(targetPath)) {
        const nextFavs = favs.map((f) => (f === targetPath ? res!.newPath : f));
        writeFavorites(nextFavs);
        set({ favoritePaths: nextFavs });
      }
      set((s) => {
        const nextSearchIndex: Record<string, WorkspaceDocIndexEntry> = {};
        for (const [key, item] of Object.entries(s.docSearchIndex)) {
          if (item.filePath !== targetPath && !item.filePath.startsWith(`${targetPath}/`)) {
            nextSearchIndex[key] = item;
          }
        }
        return { docSearchIndex: nextSearchIndex };
      });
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
      invalidateSearchIndexState(targetPath);
      const nextFavs = get().favoritePaths.filter(
        (f) => f !== targetPath && !f.startsWith(`${targetPath}/`)
      );
      writeFavorites(nextFavs);
      set((s) => {
        const nextSearchIndex: Record<string, WorkspaceDocIndexEntry> = {};
        for (const [key, item] of Object.entries(s.docSearchIndex)) {
          if (item.filePath !== targetPath && !item.filePath.startsWith(`${targetPath}/`)) {
            nextSearchIndex[key] = item;
          }
        }
        return {
          favoritePaths: nextFavs,
          docSearchIndex: nextSearchIndex,
          activeFolderRelPath:
            s.activeFolderRelPath === targetPath ||
            s.activeFolderRelPath.startsWith(`${targetPath}/`)
              ? ''
              : s.activeFolderRelPath
        };
      });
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
      invalidateSearchIndexState(res.restoredPath);
      set((s) => {
        const nextSearchIndex: Record<string, WorkspaceDocIndexEntry> = {};
        for (const [key, item] of Object.entries(s.docSearchIndex)) {
          if (
            item.filePath !== res!.restoredPath &&
            item.relPath !== res!.restoredPath &&
            !item.filePath.startsWith(`${res!.restoredPath}/`) &&
            !item.relPath.startsWith(`${res!.restoredPath}/`)
          ) {
            nextSearchIndex[key] = item;
          }
        }
        return { docSearchIndex: nextSearchIndex };
      });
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
