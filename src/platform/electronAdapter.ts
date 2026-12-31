import type {
  ExternalPluginPackage,
  OpenedFileResult,
  PlatformAdapter,
  TrashEntry,
  WorkspaceEntry
} from './adapter';
import type {
  AssetCategory,
  AssetCategoryConfig,
  ClientAssetStorageConfig,
  RemoteHealthInfo,
  RemoteServerProfilePublic,
  RemoteTemplateMeta,
  RemoteTransportResponse
} from './remoteServerClient';
import type { VersionSnapshot } from './adapter';
import type { AppUpdateState } from '../core/meta/githubUpdater';
import type {
  GitBranchInfo,
  GitCommitDetail,
  GitCommitEntry,
  GitDiffResult,
  GitStashEntry,
  GitSyncResult,
  GitSyncStatus
} from '../core/sync/gitSyncTypes';
import type { SyncRunSummary } from '../core/sync/syncPlanner';
import type { WebDavConfig, WebDavTestResult } from '../core/sync/webdavClient';
import type { WebDavSyncResult } from '../core/sync/webdavSyncEngine';
import type { RemoteSyncEvent } from './remoteServerClient';

export interface ElectronWindowAPI {
  getPlatform(): Promise<string>;
  windowMinimize(): Promise<void>;
  windowMaximizeToggle(): Promise<boolean>;
  windowClose(): Promise<void>;
  windowIsMaximized(): Promise<boolean>;
  windowIsFullScreen?(): Promise<boolean>;
  openFileDialog(): Promise<{ filePath: string; data: Uint8Array } | null>;
  readFile(filePath: string): Promise<{ filePath: string; data: Uint8Array }>;
  saveFile(filePath: string, data: Uint8Array | string): Promise<{ filePath: string }>;
  saveAsDialog(
    defaultName: string,
    filters?: Array<{ name: string; extensions: string[] }>
  ): Promise<string | null>;
  getRecentFiles(): Promise<string[]>;
  addRecentFile(filePath: string): Promise<string[]>;
  removeRecentFile(filePath: string): Promise<string[]>;
  clearRecentFiles(): Promise<void>;

  getWorkspaceInfo(): Promise<{ rootPath: string; label: string; canChangeRoot: boolean }>;
  chooseWorkspaceRoot(): Promise<string | null>;
  listWorkspaceEntries(): Promise<WorkspaceEntry[]>;
  createWorkspaceFolder(folderRelPath: string): Promise<boolean>;
  renameWorkspaceEntry(
    targetPath: string,
    newName: string
  ): Promise<{ newPath: string; newName: string } | null>;
  duplicateWorkspaceFile(
    targetPath: string
  ): Promise<{ newPath: string; newName: string } | null>;
  deleteWorkspaceEntry(targetPath: string): Promise<boolean>;
  listTrashEntries(): Promise<TrashEntry[]>;
  restoreTrashEntry(id: string): Promise<{ restoredPath: string; renamed: boolean } | null>;
  permanentlyDeleteTrashEntry(id: string): Promise<boolean>;
  emptyTrash(): Promise<number>;
  revealInFileManager(targetPath: string): Promise<void>;

  loadCustomMarkers(): Promise<string | null>;
  saveCustomMarkers(json: string): Promise<void>;
  exportToPDF(
    defaultName: string,
    options?: { landscape?: boolean; svgMarkup?: string }
  ): Promise<string | null>;
  listLocalPlugins(): Promise<Array<{ id: string; dir: string; manifestJson: string; entryCode?: string }>>;
  openPluginsDirectory(): Promise<string>;
  focusMainWindow?(): Promise<void>;
  cancelClose?(): Promise<void>;
  forceClose(): Promise<void>;
  setAppearance?(mode: 'system' | 'light' | 'dark', resolved: 'light' | 'dark'): Promise<void>;
  setLocale?(locale: 'zh-CN' | 'en' | 'zh-TW' | 'ja'): Promise<void>;
  aiChatStream?(
    requestId: string,
    payload: {
      url: string;
      headers: Record<string, string>;
      body: Record<string, unknown>;
      protocol: 'openai' | 'anthropic';
    }
  ): Promise<void>;
  aiChatAbort?(requestId: string): Promise<void>;
  aiTestConnection?(payload: {
    url: string;
    headers: Record<string, string>;
    body: Record<string, unknown>;
    protocol: 'openai' | 'anthropic';
  }): Promise<{ ok: boolean; latencyMs: number; error?: string }>;
  aiListModels?(payload: {
    url: string;
    headers: Record<string, string>;
    fallbackUrl?: string;
  }): Promise<{ ok: boolean; models: string[]; error?: string }>;
  onAiStreamEvent?(
    cb: (ev: {
      requestId: string;
      type: 'delta' | 'done' | 'error';
      chunk?: string;
      fullText?: string;
      error?: string;
    }) => void
  ): () => void;
  onMenuAction(cb: (action: string) => void): () => void;
  onOpenFile(cb: (filePath: string) => void): () => void;
  onBeforeClose(cb: () => void): () => void;
  onMaximizedChanged(cb: (maximized: boolean) => void): () => void;
  onFullScreenChanged?(cb: (fullScreen: boolean) => void): () => void;
  openModalWindow?(
    modalKind: string,
    params?: Record<string, string | undefined>
  ): Promise<void>;
  closeModalWindow?(modalKind: string): Promise<void>;
  listOpenModalWindows?(): Promise<string[]>;
  broadcastWindowSync?(message: unknown): Promise<void>;
  dispatchMainAction?(action: unknown): Promise<void>;
  onWindowSync?(cb: (message: unknown) => void): () => void;
  onMainAction?(cb: (action: unknown) => void): () => void;
  onModalWindowParams?(cb: (params: Record<string, string | undefined>) => void): () => void;
  onOpenModalWindowsChanged?(cb: (modals: string[]) => void): () => void;

  // Self-Hosted Remote Server Bridge & User-Chosen Local Asset Storage Policy
  remoteListProfiles?(): Promise<{
    activeServerId: string | null;
    servers: RemoteServerProfilePublic[];
  }>;
  remoteSaveProfile?(input: {
    id?: string;
    name: string;
    url: string;
    authMode?: 'multi-user' | 'token' | 'none';
    username?: string;
    displayName?: string;
    role?: 'admin' | 'member';
    token?: string | null;
    setActive?: boolean;
  }): Promise<{
    profile: RemoteServerProfilePublic;
    activeServerId: string | null;
    servers: RemoteServerProfilePublic[];
  }>;
  remoteSetActiveProfile?(serverId: string | null): Promise<{
    activeServerId: string | null;
    servers: RemoteServerProfilePublic[];
  }>;
  remoteDeleteProfile?(serverId: string): Promise<{
    activeServerId: string | null;
    servers: RemoteServerProfilePublic[];
  }>;
  remoteProbeServer?(url: string): Promise<{
    ok: boolean;
    latencyMs: number;
    health?: RemoteHealthInfo;
    error?: string;
  }>;
  remoteRequest?(payload: {
    serverId?: string;
    baseUrl?: string;
    tokenOverride?: string;
    method: string;
    path: string;
    headers?: Record<string, string>;
    bodyText?: string;
    bodyBytes?: Uint8Array;
    responseType?: 'json' | 'text' | 'bytes';
    timeoutMs?: number;
  }): Promise<RemoteTransportResponse>;

  storagePolicyGet?(): Promise<{
    config: ClientAssetStorageConfig;
    effectiveDirs: Record<AssetCategory, string>;
    safeStorageAvailable: boolean;
  }>;
  storagePolicyUpdate?(
    patch: Partial<Record<AssetCategory, Partial<AssetCategoryConfig>>>
  ): Promise<{
    config: ClientAssetStorageConfig;
    effectiveDirs: Record<AssetCategory, string>;
    safeStorageAvailable: boolean;
  }>;
  storagePolicyChooseDir?(category: AssetCategory): Promise<{
    config: ClientAssetStorageConfig;
    effectiveDirs: Record<AssetCategory, string>;
    safeStorageAvailable: boolean;
  } | null>;
  storagePolicyOpenDir?(category: AssetCategory): Promise<void>;
  storagePolicyReadJson?(category: 'markers' | 'themes'): Promise<string | null>;
  storagePolicyWriteJson?(category: 'markers' | 'themes', jsonText: string): Promise<void>;
  storagePolicyListTemplates?(): Promise<RemoteTemplateMeta[]>;
  storagePolicyReadTemplate?(name: string): Promise<string | null>;
  storagePolicyWriteTemplate?(name: string, xmlContent: string): Promise<RemoteTemplateMeta>;
  storagePolicyDeleteTemplate?(name: string): Promise<boolean>;
  storagePolicyListSnapshots?(): Promise<VersionSnapshot[]>;
  storagePolicySaveSnapshot?(snap: VersionSnapshot): Promise<void>;
  storagePolicyDeleteSnapshot?(id: string): Promise<void>;
  storagePolicyClearSnapshots?(): Promise<void>;

  remoteAiChatStream?(
    requestId: string,
    payload: {
      serverId: string;
      config: Record<string, unknown>;
      messages: Array<{
        role: 'system' | 'user' | 'assistant';
        content:
          | string
          | Array<
              | { type: 'text'; text: string }
              | { type: 'image'; mimeType: string; base64: string }
            >;
      }>;
      protocol: 'openai' | 'anthropic';
    }
  ): Promise<void>;
  remoteAiChatAbort?(requestId: string): Promise<void>;
  remoteEventsStart?(serverId: string, clientId: string, spaceId?: string | null): Promise<void>;
  remoteEventsStop?(): Promise<void>;
  onRemoteEvent?(
    cb: (payload: { serverId: string; spaceId?: string | null; event: RemoteSyncEvent }) => void
  ): () => void;
  syncRunMindmaps?(serverId: string, clientId?: string): Promise<SyncRunSummary>;
  syncGetLastSummary?(serverId: string): Promise<SyncRunSummary | null>;
  webdavTest?(config: WebDavConfig): Promise<WebDavTestResult>;
  webdavSync?(config: WebDavConfig): Promise<WebDavSyncResult>;
  gitStatus?(): Promise<GitSyncStatus>;
  gitInit?(): Promise<GitSyncResult>;
  gitFetch?(opts?: { remote?: string }): Promise<GitSyncResult>;
  gitPull?(opts?: { remote?: string; branch?: string }): Promise<GitSyncResult>;
  gitPush?(opts?: {
    remote?: string;
    branch?: string;
    setUpstream?: boolean;
  }): Promise<GitSyncResult>;
  gitCommitAndPush?(opts: {
    message: string;
    push?: boolean;
    remote?: string;
    branch?: string;
    files?: string[];
    amend?: boolean;
  }): Promise<GitSyncResult>;
  gitDiscard?(files: string[]): Promise<GitSyncResult>;
  gitDiff?(opts: {
    filePath?: string;
    commitHash?: string;
    stashRef?: string;
    staged?: boolean;
  }): Promise<GitDiffResult>;
  gitLog?(limit?: number, opts?: { search?: string; branch?: string }): Promise<GitCommitEntry[]>;
  gitCommitDetail?(hash: string): Promise<GitCommitDetail | null>;
  gitBranches?(): Promise<GitBranchInfo[]>;
  gitCheckout?(opts: {
    branch: string;
    create?: boolean;
    isRemote?: boolean;
    startPoint?: string;
  }): Promise<GitSyncResult>;
  gitDeleteBranch?(opts: { branch: string; force?: boolean }): Promise<GitSyncResult>;
  gitMergeBranch?(opts: { branch: string }): Promise<GitSyncResult>;
  gitSetRemote?(opts: { name?: string; url: string }): Promise<GitSyncResult>;
  gitStashList?(): Promise<GitStashEntry[]>;
  gitStashCreate?(message?: string): Promise<GitSyncResult>;
  gitStashApply?(stashRef: string, pop?: boolean): Promise<GitSyncResult>;
  gitStashDrop?(stashRef: string): Promise<GitSyncResult>;
  openExternalUrl?(url: string): Promise<boolean>;
  onDeepLink?(cb: (url: string) => void): () => void;

  // GitHub Releases Self-Updater
  updateGetState?(): Promise<AppUpdateState>;
  updateCheck?(): Promise<AppUpdateState>;
  updateDownload?(): Promise<AppUpdateState>;
  updateCancelDownload?(): Promise<AppUpdateState>;
  updateInstall?(): Promise<{ ok: boolean; error?: string; launchedPath?: string }>;
  updateRevealDownloaded?(): Promise<boolean>;
  updateOpenReleasePage?(): Promise<boolean>;
  onUpdateStateChanged?(cb: (state: AppUpdateState) => void): () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronWindowAPI;
  }
}

export class ElectronPlatformAdapter implements PlatformAdapter {
  readonly kind = 'electron' as const;
  osPlatform: 'darwin' | 'win32' | 'linux' = 'darwin';

  private api: ElectronWindowAPI;

  constructor(api: ElectronWindowAPI, platformStr: string) {
    this.api = api;
    if (platformStr === 'win32' || platformStr === 'linux' || platformStr === 'darwin') {
      this.osPlatform = platformStr;
    }
  }

  async openFile(): Promise<OpenedFileResult | null> {
    const res = await this.api.openFileDialog();
    if (!res) return null;
    const parts = res.filePath.split(/[/\\]/);
    return {
      fileName: parts[parts.length - 1] || 'document.mm',
      filePath: res.filePath,
      data: new Uint8Array(res.data)
    };
  }

  async saveFile(
    suggestedName: string,
    data: Uint8Array | string,
    opts?: {
      existingPath?: string;
      saveAs?: boolean;
      targetFolderRelPath?: string;
    }
  ): Promise<{ savedName: string; filePath?: string } | null> {
    const cleanSuggested = suggestedName.toLowerCase().endsWith('.mm')
      ? suggestedName
      : `${suggestedName.replace(/\.[^.]+$/, '')}.mm`;

    const existingIsMm = Boolean(
      opts?.existingPath && opts.existingPath.toLowerCase().endsWith('.mm')
    );

    let targetPath = !opts?.saveAs && existingIsMm ? opts?.existingPath : undefined;

    // If existing .mm file was renamed via TitleBar docTitle, rename it on disk as well
    if (targetPath && existingIsMm) {
      const parts = targetPath.split(/[/\\]/);
      const oldBase = parts[parts.length - 1];
      if (oldBase && oldBase !== cleanSuggested) {
        try {
          const renamed = await this.api.renameWorkspaceEntry(targetPath, cleanSuggested);
          if (renamed) {
            targetPath = renamed.newPath;
          }
        } catch {
          // fallback to writing existing path if rename fails
        }
      }
    }

    if (!targetPath && opts?.targetFolderRelPath !== undefined) {
      const ws = await this.api.getWorkspaceInfo();
      const sep = this.osPlatform === 'win32' ? '\\' : '/';
      const sub = opts.targetFolderRelPath.replace(/^[/\\]+|[/\\]+$/g, '');
      targetPath = sub
        ? `${ws.rootPath}${sep}${sub.replace(/[/\\]/g, sep)}${sep}${cleanSuggested}`
        : `${ws.rootPath}${sep}${cleanSuggested}`;
    }

    if (!targetPath) {
      let defaultDialogPath = cleanSuggested;
      if (opts?.existingPath && !existingIsMm) {
        // e.g. opened /path/to/demo.xmind -> suggest /path/to/demo.mm in Save As dialog
        defaultDialogPath = opts.existingPath.replace(/\.[^./\\]+$/, '.mm');
      }
      const picked = await this.api.saveAsDialog(defaultDialogPath, [
        { name: 'FreeMind / MindFlowy 通用导图 (.mm)', extensions: ['mm'] }
      ]);
      if (!picked) return null;
      targetPath = picked.toLowerCase().endsWith('.mm') ? picked : `${picked}.mm`;
    }

    const saved = await this.api.saveFile(targetPath, data);
    await this.api.addRecentFile(saved.filePath);
    const parts = saved.filePath.split(/[/\\]/);
    return {
      savedName: parts[parts.length - 1] || cleanSuggested,
      filePath: saved.filePath
    };
  }

  async exportOtherFile(
    suggestedName: string,
    data: Uint8Array | string,
    opts: { ext: string; mimeType: string; filterName?: string }
  ): Promise<boolean> {
    const extClean = opts.ext.replace(/^\./, '');
    const picked = await this.api.saveAsDialog(
      suggestedName.endsWith(`.${extClean}`) ? suggestedName : `${suggestedName}.${extClean}`,
      [{ name: opts.filterName || `${extClean.toUpperCase()} 文件`, extensions: [extClean] }]
    );
    if (!picked) return false;
    await this.api.saveFile(picked, data);
    return true;
  }

  async exportPDF(defaultName: string, svgMarkup?: string): Promise<boolean> {
    const saved = await this.api.exportToPDF(defaultName, { landscape: true, svgMarkup });
    return Boolean(saved);
  }

  async loadCustomMarkers(): Promise<string | null> {
    return this.api.loadCustomMarkers();
  }

  async saveCustomMarkers(json: string): Promise<void> {
    await this.api.saveCustomMarkers(json);
  }

  async getRecentFiles(): Promise<string[]> {
    return this.api.getRecentFiles();
  }

  async addRecentFile(filePath: string): Promise<string[]> {
    return this.api.addRecentFile(filePath);
  }

  async removeRecentFile(filePath: string): Promise<string[]> {
    return this.api.removeRecentFile(filePath);
  }

  async clearRecentFiles(): Promise<void> {
    await this.api.clearRecentFiles();
  }

  async getWorkspaceInfo(): Promise<{ rootPath: string; label: string; canChangeRoot: boolean }> {
    return this.api.getWorkspaceInfo();
  }

  async chooseWorkspaceRoot(): Promise<string | null> {
    return this.api.chooseWorkspaceRoot();
  }

  async listWorkspaceEntries(): Promise<WorkspaceEntry[]> {
    return this.api.listWorkspaceEntries();
  }

  async readWorkspaceFile(targetPath: string): Promise<OpenedFileResult> {
    const res = await this.api.readFile(targetPath);
    const parts = res.filePath.split(/[/\\]/);
    return {
      fileName: parts[parts.length - 1] || 'document.mm',
      filePath: res.filePath,
      data: new Uint8Array(res.data)
    };
  }

  async createWorkspaceFolder(folderRelPath: string): Promise<boolean> {
    return this.api.createWorkspaceFolder(folderRelPath);
  }

  async renameWorkspaceEntry(
    targetPath: string,
    newName: string
  ): Promise<{ newPath: string; newName: string } | null> {
    return this.api.renameWorkspaceEntry(targetPath, newName);
  }

  async duplicateWorkspaceFile(
    targetPath: string
  ): Promise<{ newPath: string; newName: string } | null> {
    return this.api.duplicateWorkspaceFile(targetPath);
  }

  async deleteWorkspaceEntry(targetPath: string): Promise<boolean> {
    return this.api.deleteWorkspaceEntry(targetPath);
  }

  async listTrashEntries(): Promise<TrashEntry[]> {
    return this.api.listTrashEntries();
  }

  async restoreTrashEntry(id: string): Promise<{ restoredPath: string; renamed: boolean } | null> {
    return this.api.restoreTrashEntry(id);
  }

  async permanentlyDeleteTrashEntry(id: string): Promise<boolean> {
    return this.api.permanentlyDeleteTrashEntry(id);
  }

  async emptyTrash(): Promise<number> {
    return this.api.emptyTrash();
  }

  async revealInFileManager(targetPath: string): Promise<void> {
    return this.api.revealInFileManager(targetPath);
  }

  async listExternalPlugins(): Promise<ExternalPluginPackage[]> {
    return this.api.listLocalPlugins();
  }

  async openPluginsDirectory(): Promise<void> {
    await this.api.openPluginsDirectory();
  }

  async readPluginStorage<T>(pluginId: string, key: string, fallback: T): Promise<T> {
    try {
      const raw = localStorage.getItem(`mf_plugin:${pluginId}:${key}`);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  async writePluginStorage<T>(pluginId: string, key: string, value: T): Promise<void> {
    localStorage.setItem(`mf_plugin:${pluginId}:${key}`, JSON.stringify(value));
  }

  async testWebDavConnection(config: WebDavConfig): Promise<WebDavTestResult> {
    if (!this.api.webdavTest) {
      return { ok: false, latencyMs: 0, error: 'WebDAV bridge is unavailable' };
    }
    return this.api.webdavTest(config);
  }

  async syncWebDav(config: WebDavConfig): Promise<WebDavSyncResult> {
    if (!this.api.webdavSync) {
      throw new Error('WebDAV sync bridge is unavailable');
    }
    return this.api.webdavSync(config);
  }

  async gitStatus(): Promise<GitSyncStatus> {
    if (!this.api.gitStatus) {
      return {
        isRepo: false,
        gitAvailable: false,
        branch: '',
        remoteUrl: '',
        ahead: 0,
        behind: 0,
        staged: [],
        modified: [],
        untracked: [],
        changes: [],
        clean: true
      };
    }
    return this.api.gitStatus();
  }

  async gitInit(): Promise<GitSyncResult> {
    if (!this.api.gitInit) {
      return { ok: false, message: '', error: 'Git bridge is unavailable' };
    }
    return this.api.gitInit();
  }

  async gitFetch(opts?: { remote?: string }): Promise<GitSyncResult> {
    if (!this.api.gitFetch) {
      return { ok: false, message: '', error: 'Git bridge is unavailable' };
    }
    return this.api.gitFetch(opts);
  }

  async gitPull(opts?: { remote?: string; branch?: string }): Promise<GitSyncResult> {
    if (!this.api.gitPull) {
      return { ok: false, message: '', error: 'Git bridge is unavailable' };
    }
    return this.api.gitPull(opts);
  }

  async gitPush(opts?: {
    remote?: string;
    branch?: string;
    setUpstream?: boolean;
  }): Promise<GitSyncResult> {
    if (!this.api.gitPush) {
      return { ok: false, message: '', error: 'Git bridge is unavailable' };
    }
    return this.api.gitPush(opts);
  }

  async gitCommitAndPush(opts: {
    message: string;
    push?: boolean;
    remote?: string;
    branch?: string;
    files?: string[];
    amend?: boolean;
  }): Promise<GitSyncResult> {
    if (!this.api.gitCommitAndPush) {
      return { ok: false, message: '', error: 'Git bridge is unavailable' };
    }
    return this.api.gitCommitAndPush(opts);
  }

  async gitDiscard(files: string[]): Promise<GitSyncResult> {
    if (!this.api.gitDiscard) {
      return { ok: false, message: '', error: 'Git bridge is unavailable' };
    }
    return this.api.gitDiscard(files);
  }

  async gitDiff(opts: {
    filePath?: string;
    commitHash?: string;
    stashRef?: string;
    staged?: boolean;
  }): Promise<GitDiffResult> {
    if (!this.api.gitDiff) {
      return {
        path: opts.filePath || '',
        raw: '',
        lines: [],
        additions: 0,
        deletions: 0,
        isBinary: false,
        truncated: false
      };
    }
    return this.api.gitDiff(opts);
  }

  async gitLog(
    limit?: number,
    opts?: { search?: string; branch?: string }
  ): Promise<GitCommitEntry[]> {
    if (!this.api.gitLog) return [];
    return this.api.gitLog(limit, opts);
  }

  async gitCommitDetail(hash: string): Promise<GitCommitDetail | null> {
    if (!this.api.gitCommitDetail) return null;
    return this.api.gitCommitDetail(hash);
  }

  async gitBranches(): Promise<GitBranchInfo[]> {
    if (!this.api.gitBranches) return [];
    return this.api.gitBranches();
  }

  async gitCheckout(opts: {
    branch: string;
    create?: boolean;
    isRemote?: boolean;
    startPoint?: string;
  }): Promise<GitSyncResult> {
    if (!this.api.gitCheckout) {
      return { ok: false, message: '', error: 'Git bridge is unavailable' };
    }
    return this.api.gitCheckout(opts);
  }

  async gitDeleteBranch(opts: { branch: string; force?: boolean }): Promise<GitSyncResult> {
    if (!this.api.gitDeleteBranch) {
      return { ok: false, message: '', error: 'Git bridge is unavailable' };
    }
    return this.api.gitDeleteBranch(opts);
  }

  async gitMergeBranch(opts: { branch: string }): Promise<GitSyncResult> {
    if (!this.api.gitMergeBranch) {
      return { ok: false, message: '', error: 'Git bridge is unavailable' };
    }
    return this.api.gitMergeBranch(opts);
  }

  async gitSetRemote(opts: { name?: string; url: string }): Promise<GitSyncResult> {
    if (!this.api.gitSetRemote) {
      return { ok: false, message: '', error: 'Git bridge is unavailable' };
    }
    return this.api.gitSetRemote(opts);
  }

  async gitStashList(): Promise<GitStashEntry[]> {
    if (!this.api.gitStashList) return [];
    return this.api.gitStashList();
  }

  async gitStashCreate(message?: string): Promise<GitSyncResult> {
    if (!this.api.gitStashCreate) {
      return { ok: false, message: '', error: 'Git bridge is unavailable' };
    }
    return this.api.gitStashCreate(message);
  }

  async gitStashApply(stashRef: string, pop?: boolean): Promise<GitSyncResult> {
    if (!this.api.gitStashApply) {
      return { ok: false, message: '', error: 'Git bridge is unavailable' };
    }
    return this.api.gitStashApply(stashRef, pop);
  }

  async gitStashDrop(stashRef: string): Promise<GitSyncResult> {
    if (!this.api.gitStashDrop) {
      return { ok: false, message: '', error: 'Git bridge is unavailable' };
    }
    return this.api.gitStashDrop(stashRef);
  }
}
