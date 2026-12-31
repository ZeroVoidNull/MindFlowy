import type {
  GitBranchInfo,
  GitCommitDetail,
  GitCommitEntry,
  GitDiffResult,
  GitStashEntry,
  GitSyncResult,
  GitSyncStatus
} from '../core/sync/gitSyncTypes';
import type { WebDavConfig, WebDavTestResult } from '../core/sync/webdavClient';
import type { WebDavSyncResult } from '../core/sync/webdavSyncEngine';

export type PlatformKind = 'electron' | 'server' | 'browser-local';

export interface OpenedFileResult {
  fileName: string;
  filePath?: string;
  data: Uint8Array;
  etag?: string;
  sourceScope?: 'local' | 'remote';
  serverId?: string;
  spaceId?: string | null;
  canWrite?: boolean;
}

export interface ServerFileInfo {
  name: string;
  size: number;
  updatedAt: string;
  path?: string;
  kind?: 'file' | 'directory';
  etag?: string;
}

export interface WorkspaceEntry {
  /** Relative path inside workspace (e.g. "产品规划/2027路线图.mm" or "demo.mm") or full path on desktop */
  path: string;
  /** Relative path from workspace root for tree hierarchy */
  relPath: string;
  name: string;
  kind: 'file' | 'directory';
  ext?: string;
  size: number;
  updatedAt: string;
  etag?: string;
}

export interface TrashEntry {
  id: string;
  originalRelPath: string;
  name: string;
  kind: 'file' | 'directory';
  size: number;
  deletedAt: string;
}

export interface VersionSnapshot {
  id: string;
  filePath: string;
  docTitle: string;
  createdAt: string;
  topicCount: number;
  size: number;
  xmlContent: string;
  source?: 'manual' | 'auto';
}

export interface ExternalPluginPackage {
  id: string;
  manifestJson: string;
  entryCode?: string;
  dir?: string;
}

export interface PlatformAdapter {
  readonly kind: PlatformKind;
  readonly osPlatform: 'darwin' | 'win32' | 'linux' | 'web';

  openFile(): Promise<OpenedFileResult | null>;
  saveFile(
    suggestedName: string,
    data: Uint8Array | string,
    opts?: {
      existingPath?: string;
      saveAs?: boolean;
      mimeType?: string;
      ext?: string;
      targetFolderRelPath?: string;
      expectedEtag?: string;
      spaceId?: string | null;
    }
  ): Promise<{ savedName: string; filePath?: string; etag?: string } | null>;
  exportOtherFile(
    suggestedName: string,
    data: Uint8Array | string,
    opts: { ext: string; mimeType: string; filterName?: string }
  ): Promise<boolean>;
  exportPDF(defaultName: string, svgMarkup?: string): Promise<boolean>;

  loadCustomMarkers(): Promise<string | null>;
  saveCustomMarkers(json: string): Promise<void>;

  getRecentFiles(): Promise<string[]>;
  addRecentFile(filePath: string): Promise<string[]>;
  removeRecentFile?(filePath: string): Promise<string[]>;
  clearRecentFiles?(): Promise<void>;

  listExternalPlugins(): Promise<ExternalPluginPackage[]>;
  openPluginsDirectory?(): Promise<void>;

  readPluginStorage<T>(pluginId: string, key: string, fallback: T): Promise<T>;
  writePluginStorage<T>(pluginId: string, key: string, value: T): Promise<void>;

  // Unified Workspace & File Management Operations (Electron, Server, Browser-Local)
  getWorkspaceInfo?(): Promise<{ rootPath: string; label: string; canChangeRoot: boolean }>;
  chooseWorkspaceRoot?(): Promise<string | null>;
  listWorkspaceEntries?(): Promise<WorkspaceEntry[]>;
  readWorkspaceFile?(targetPath: string): Promise<OpenedFileResult>;
  createWorkspaceFolder?(folderRelPath: string): Promise<boolean>;
  renameWorkspaceEntry?(
    targetPath: string,
    newName: string
  ): Promise<{ newPath: string; newName: string } | null>;
  duplicateWorkspaceFile?(
    targetPath: string
  ): Promise<{ newPath: string; newName: string } | null>;
  deleteWorkspaceEntry?(targetPath: string): Promise<boolean>;
  listTrashEntries?(): Promise<TrashEntry[]>;
  restoreTrashEntry?(id: string): Promise<{ restoredPath: string; renamed?: boolean } | null>;
  permanentlyDeleteTrashEntry?(id: string): Promise<boolean>;
  emptyTrash?(): Promise<number>;
  revealInFileManager?(targetPath: string): Promise<void>;

  // Legacy Self-Hosted Server Workspace Hooks (maintained for compatibility)
  listServerFiles?(): Promise<ServerFileInfo[]>;
  readServerFile?(name: string): Promise<Uint8Array>;
  deleteServerFile?(name: string): Promise<void>;
  verifyServerAuth?(token: string): Promise<boolean>;
  isAuthRequired?(): boolean;
  setAccessToken?(token: string): void;
  getAccessToken?(): string;

  // WebDAV & Workspace Git Sync
  testWebDavConnection?(config: WebDavConfig): Promise<WebDavTestResult>;
  syncWebDav?(config: WebDavConfig): Promise<WebDavSyncResult>;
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

  // Multi-user Self-Hosted Auth Metadata
  getAuthMode?(): 'multi-user' | 'token' | 'none';
  isSetupRequired?(): boolean;
  isRegistrationEnabled?(): boolean;
  setAuthRequired?(required: boolean): void;
  updateHealthInfo?(info: {
    authMode: 'multi-user' | 'token' | 'none';
    authRequired: boolean;
    setupRequired: boolean;
    registrationEnabled: boolean;
  }): void;
}
