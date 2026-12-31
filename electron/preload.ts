import { contextBridge, ipcRenderer } from 'electron';

const electronAPI = {
  getPlatform: (): Promise<string> => ipcRenderer.invoke('app:get-platform'),
  windowMinimize: (): Promise<void> => ipcRenderer.invoke('win:minimize'),
  windowMaximizeToggle: (): Promise<boolean> => ipcRenderer.invoke('win:maximizeToggle'),
  windowClose: (): Promise<void> => ipcRenderer.invoke('win:close'),
  windowIsMaximized: (): Promise<boolean> => ipcRenderer.invoke('win:isMaximized'),
  windowIsFullScreen: (): Promise<boolean> => ipcRenderer.invoke('win:isFullScreen'),

  openFileDialog: (): Promise<{ filePath: string; data: Uint8Array } | null> =>
    ipcRenderer.invoke('file:open-dialog'),
  readFile: (filePath: string): Promise<{ filePath: string; data: Uint8Array }> =>
    ipcRenderer.invoke('file:read', filePath),
  saveFile: (filePath: string, data: Uint8Array | string): Promise<{ filePath: string }> =>
    ipcRenderer.invoke('file:save', filePath, data),
  saveAsDialog: (
    defaultName: string,
    filters?: Array<{ name: string; extensions: string[] }>
  ): Promise<string | null> => ipcRenderer.invoke('file:save-as-dialog', defaultName, filters),
  getRecentFiles: (): Promise<string[]> => ipcRenderer.invoke('file:get-recent'),
  addRecentFile: (filePath: string): Promise<string[]> =>
    ipcRenderer.invoke('file:add-recent', filePath),
  removeRecentFile: (filePath: string): Promise<string[]> =>
    ipcRenderer.invoke('file:remove-recent', filePath),
  clearRecentFiles: (): Promise<void> => ipcRenderer.invoke('file:clear-recent'),

  // Workspace directory & file CRUD
  getWorkspaceInfo: (): Promise<{ rootPath: string; label: string; canChangeRoot: boolean }> =>
    ipcRenderer.invoke('workspace:get-info'),
  chooseWorkspaceRoot: (): Promise<string | null> =>
    ipcRenderer.invoke('workspace:choose-root'),
  listWorkspaceEntries: (): Promise<
    Array<{
      path: string;
      relPath: string;
      name: string;
      kind: 'file' | 'directory';
      ext?: string;
      size: number;
      updatedAt: string;
    }>
  > => ipcRenderer.invoke('workspace:list'),
  createWorkspaceFolder: (folderRelPath: string): Promise<boolean> =>
    ipcRenderer.invoke('workspace:create-folder', folderRelPath),
  renameWorkspaceEntry: (
    targetPath: string,
    newName: string
  ): Promise<{ newPath: string; newName: string } | null> =>
    ipcRenderer.invoke('workspace:rename', targetPath, newName),
  duplicateWorkspaceFile: (
    targetPath: string
  ): Promise<{ newPath: string; newName: string } | null> =>
    ipcRenderer.invoke('workspace:duplicate', targetPath),
  deleteWorkspaceEntry: (targetPath: string): Promise<boolean> =>
    ipcRenderer.invoke('workspace:delete', targetPath),
  listTrashEntries: (): Promise<
    Array<{
      id: string;
      originalRelPath: string;
      name: string;
      kind: 'file' | 'directory';
      size: number;
      deletedAt: string;
    }>
  > => ipcRenderer.invoke('workspace:trash-list'),
  restoreTrashEntry: (id: string): Promise<{ restoredPath: string; renamed: boolean } | null> =>
    ipcRenderer.invoke('workspace:trash-restore', id),
  permanentlyDeleteTrashEntry: (id: string): Promise<boolean> =>
    ipcRenderer.invoke('workspace:trash-delete', id),
  emptyTrash: (): Promise<number> => ipcRenderer.invoke('workspace:trash-empty'),
  revealInFileManager: (targetPath: string): Promise<void> =>
    ipcRenderer.invoke('workspace:reveal', targetPath),

  loadCustomMarkers: (): Promise<string | null> => ipcRenderer.invoke('markers:load'),
  saveCustomMarkers: (json: string): Promise<void> => ipcRenderer.invoke('markers:save', json),

  exportToPDF: (
    defaultName: string,
    options?: { landscape?: boolean; svgMarkup?: string }
  ): Promise<string | null> => ipcRenderer.invoke('export:pdf', defaultName, options),

  listLocalPlugins: (): Promise<Array<{ id: string; dir: string; manifestJson: string; entryCode?: string }>> =>
    ipcRenderer.invoke('plugins:list'),
  openPluginsDirectory: (): Promise<string> => ipcRenderer.invoke('plugins:open-dir'),

  focusMainWindow: (): Promise<void> => ipcRenderer.invoke('win:focus-main'),
  cancelClose: (): Promise<void> => ipcRenderer.invoke('app:cancel-close'),
  forceClose: (): Promise<void> => ipcRenderer.invoke('app:force-close'),

  setAppearance: (mode: 'system' | 'light' | 'dark', resolved: 'light' | 'dark'): Promise<void> =>
    ipcRenderer.invoke('app:set-appearance', mode, resolved),
  setLocale: (locale: 'zh-CN' | 'en' | 'zh-TW' | 'ja'): Promise<void> =>
    ipcRenderer.invoke('app:set-locale', locale),

  aiChatStream: (
    requestId: string,
    payload: {
      url: string;
      headers: Record<string, string>;
      body: Record<string, unknown>;
      protocol: 'openai' | 'anthropic';
    }
  ): Promise<void> => ipcRenderer.invoke('ai:chat-stream', requestId, payload),
  aiChatAbort: (requestId: string): Promise<void> => ipcRenderer.invoke('ai:chat-abort', requestId),
  aiTestConnection: (payload: {
    url: string;
    headers: Record<string, string>;
    body: Record<string, unknown>;
    protocol: 'openai' | 'anthropic';
  }): Promise<{ ok: boolean; latencyMs: number; error?: string }> =>
    ipcRenderer.invoke('ai:test-connection', payload),
  aiListModels: (payload: {
    url: string;
    headers: Record<string, string>;
    fallbackUrl?: string;
  }): Promise<{ ok: boolean; models: string[]; error?: string }> =>
    ipcRenderer.invoke('ai:list-models', payload),
  onAiStreamEvent: (
    cb: (ev: {
      requestId: string;
      type: 'delta' | 'done' | 'error';
      chunk?: string;
      fullText?: string;
      error?: string;
    }) => void
  ): (() => void) => {
    const listener = (
      _evt: Electron.IpcRendererEvent,
      ev: {
        requestId: string;
        type: 'delta' | 'done' | 'error';
        chunk?: string;
        fullText?: string;
        error?: string;
      }
    ) => cb(ev);
    ipcRenderer.on('ai:stream-event', listener);
    return () => ipcRenderer.removeListener('ai:stream-event', listener);
  },

  onMenuAction: (cb: (action: string) => void): (() => void) => {
    const listener = (_evt: Electron.IpcRendererEvent, action: string) => cb(action);
    ipcRenderer.on('menu:action', listener);
    return () => ipcRenderer.removeListener('menu:action', listener);
  },
  onOpenFile: (cb: (filePath: string) => void): (() => void) => {
    const listener = (_evt: Electron.IpcRendererEvent, filePath: string) => cb(filePath);
    ipcRenderer.on('app:open-file', listener);
    return () => ipcRenderer.removeListener('app:open-file', listener);
  },
  onBeforeClose: (cb: () => void): (() => void) => {
    const listener = () => cb();
    ipcRenderer.on('app:before-close', listener);
    return () => ipcRenderer.removeListener('app:before-close', listener);
  },
  onMaximizedChanged: (cb: (maximized: boolean) => void): (() => void) => {
    const listener = (_evt: Electron.IpcRendererEvent, maximized: boolean) => cb(maximized);
    ipcRenderer.on('win:maximized-changed', listener);
    return () => ipcRenderer.removeListener('win:maximized-changed', listener);
  },
  onFullScreenChanged: (cb: (fullScreen: boolean) => void): (() => void) => {
    const listener = (_evt: Electron.IpcRendererEvent, fullScreen: boolean) => cb(fullScreen);
    ipcRenderer.on('win:fullscreen-changed', listener);
    return () => ipcRenderer.removeListener('win:fullscreen-changed', listener);
  },

  // Independent Modal Windows & Cross-Window State Sync
  openModalWindow: (
    modalKind: string,
    params?: Record<string, string | undefined>
  ): Promise<void> => ipcRenderer.invoke('modal-win:open', modalKind, params),
  closeModalWindow: (modalKind: string): Promise<void> =>
    ipcRenderer.invoke('modal-win:close', modalKind),
  listOpenModalWindows: (): Promise<string[]> => ipcRenderer.invoke('modal-win:list'),
  broadcastWindowSync: (message: unknown): Promise<void> =>
    ipcRenderer.invoke('win:broadcast-sync', message),
  dispatchMainAction: (action: unknown): Promise<void> =>
    ipcRenderer.invoke('win:dispatch-main-action', action),
  onWindowSync: (cb: (message: unknown) => void): (() => void) => {
    const listener = (_evt: Electron.IpcRendererEvent, message: unknown) => cb(message);
    ipcRenderer.on('win:sync-state', listener);
    return () => ipcRenderer.removeListener('win:sync-state', listener);
  },
  onMainAction: (cb: (action: unknown) => void): (() => void) => {
    const listener = (_evt: Electron.IpcRendererEvent, action: unknown) => cb(action);
    ipcRenderer.on('win:main-action', listener);
    return () => ipcRenderer.removeListener('win:main-action', listener);
  },
  onModalWindowParams: (cb: (params: Record<string, string | undefined>) => void): (() => void) => {
    const listener = (
      _evt: Electron.IpcRendererEvent,
      params: Record<string, string | undefined>
    ) => cb(params);
    ipcRenderer.on('modal-window:params', listener);
    return () => ipcRenderer.removeListener('modal-window:params', listener);
  },
  onOpenModalWindowsChanged: (cb: (modals: string[]) => void): (() => void) => {
    const listener = (_evt: Electron.IpcRendererEvent, modals: string[]) => cb(modals);
    ipcRenderer.on('win:open-modals-changed', listener);
    return () => ipcRenderer.removeListener('win:open-modals-changed', listener);
  },

  // Self-Hosted Remote Server Bridge & User-Chosen Local Asset Storage Policy
  remoteListProfiles: () => ipcRenderer.invoke('remote:profiles-list'),
  remoteSaveProfile: (input: unknown) => ipcRenderer.invoke('remote:profile-save', input),
  remoteSetActiveProfile: (serverId: string | null) =>
    ipcRenderer.invoke('remote:profile-set-active', serverId),
  remoteDeleteProfile: (serverId: string) =>
    ipcRenderer.invoke('remote:profile-delete', serverId),
  remoteProbeServer: (url: string) => ipcRenderer.invoke('remote:probe', url),
  remoteRequest: (payload: unknown) => ipcRenderer.invoke('remote:request', payload),

  storagePolicyGet: () => ipcRenderer.invoke('storage-policy:get'),
  storagePolicyUpdate: (patch: unknown) => ipcRenderer.invoke('storage-policy:update', patch),
  storagePolicyChooseDir: (category: string) =>
    ipcRenderer.invoke('storage-policy:choose-dir', category),
  storagePolicyOpenDir: (category: string) =>
    ipcRenderer.invoke('storage-policy:open-dir', category),
  storagePolicyReadJson: (category: 'markers' | 'themes') =>
    ipcRenderer.invoke('storage-policy:read-json', category),
  storagePolicyWriteJson: (category: 'markers' | 'themes', jsonText: string) =>
    ipcRenderer.invoke('storage-policy:write-json', category, jsonText),
  storagePolicyListTemplates: () => ipcRenderer.invoke('storage-policy:list-templates'),
  storagePolicyReadTemplate: (name: string) =>
    ipcRenderer.invoke('storage-policy:read-template', name),
  storagePolicyWriteTemplate: (name: string, xmlContent: string) =>
    ipcRenderer.invoke('storage-policy:write-template', name, xmlContent),
  storagePolicyDeleteTemplate: (name: string) =>
    ipcRenderer.invoke('storage-policy:delete-template', name),
  storagePolicyListSnapshots: () => ipcRenderer.invoke('storage-policy:list-snapshots'),
  storagePolicySaveSnapshot: (snap: unknown) =>
    ipcRenderer.invoke('storage-policy:save-snapshot', snap),
  storagePolicyDeleteSnapshot: (id: string) =>
    ipcRenderer.invoke('storage-policy:delete-snapshot', id),
  storagePolicyClearSnapshots: () => ipcRenderer.invoke('storage-policy:clear-snapshots'),

  // Phase 2: Server-Managed AI Streaming, Live SSE, 3-Way Bidirectional Sync & Deep Links
  remoteAiChatStream: (requestId: string, payload: unknown) =>
    ipcRenderer.invoke('remote:ai-stream', requestId, payload),
  remoteAiChatAbort: (requestId: string) =>
    ipcRenderer.invoke('remote:ai-abort', requestId),
  remoteEventsStart: (serverId: string, clientId: string, spaceId?: string | null) =>
    ipcRenderer.invoke('remote:events-start', serverId, clientId, spaceId),
  remoteEventsStop: () => ipcRenderer.invoke('remote:events-stop'),
  onRemoteEvent: (cb: (payload: unknown) => void): (() => void) => {
    const listener = (_evt: Electron.IpcRendererEvent, payload: unknown) => cb(payload);
    ipcRenderer.on('remote:event', listener);
    return () => ipcRenderer.removeListener('remote:event', listener);
  },
  syncRunMindmaps: (serverId: string, clientId?: string) =>
    ipcRenderer.invoke('sync:run-mindmaps', serverId, clientId),
  syncGetLastSummary: (serverId: string) =>
    ipcRenderer.invoke('sync:get-last-summary', serverId),

  // WebDAV & Desktop Workspace Git Sync
  webdavTest: (config: unknown) => ipcRenderer.invoke('webdav:test', config),
  webdavSync: (config: unknown) => ipcRenderer.invoke('webdav:sync', config),
  gitStatus: () => ipcRenderer.invoke('git:status'),
  gitInit: () => ipcRenderer.invoke('git:init'),
  gitFetch: (opts?: { remote?: string }) => ipcRenderer.invoke('git:fetch', opts),
  gitPull: (opts?: { remote?: string; branch?: string }) =>
    ipcRenderer.invoke('git:pull', opts),
  gitPush: (opts?: { remote?: string; branch?: string; setUpstream?: boolean }) =>
    ipcRenderer.invoke('git:push', opts),
  gitCommitAndPush: (opts: {
    message: string;
    push?: boolean;
    remote?: string;
    branch?: string;
    files?: string[];
    amend?: boolean;
  }) => ipcRenderer.invoke('git:commitAndPush', opts),
  gitDiscard: (files: string[]) => ipcRenderer.invoke('git:discard', files),
  gitDiff: (opts: {
    filePath?: string;
    commitHash?: string;
    stashRef?: string;
    staged?: boolean;
  }) => ipcRenderer.invoke('git:diff', opts),
  gitLog: (limit?: number, opts?: { search?: string; branch?: string }) =>
    ipcRenderer.invoke('git:log', limit, opts),
  gitCommitDetail: (hash: string) => ipcRenderer.invoke('git:commitDetail', hash),
  gitBranches: () => ipcRenderer.invoke('git:branches'),
  gitCheckout: (opts: {
    branch: string;
    create?: boolean;
    isRemote?: boolean;
    startPoint?: string;
  }) => ipcRenderer.invoke('git:checkout', opts),
  gitDeleteBranch: (opts: { branch: string; force?: boolean }) =>
    ipcRenderer.invoke('git:deleteBranch', opts),
  gitMergeBranch: (opts: { branch: string }) => ipcRenderer.invoke('git:mergeBranch', opts),
  gitSetRemote: (opts: { name?: string; url: string }) =>
    ipcRenderer.invoke('git:setRemote', opts),
  gitStashList: () => ipcRenderer.invoke('git:stashList'),
  gitStashCreate: (message?: string) => ipcRenderer.invoke('git:stashCreate', message),
  gitStashApply: (stashRef: string, pop?: boolean) =>
    ipcRenderer.invoke('git:stashApply', stashRef, pop),
  gitStashDrop: (stashRef: string) => ipcRenderer.invoke('git:stashDrop', stashRef),

  openExternalUrl: (url: string) => ipcRenderer.invoke('app:open-external', url),
  onDeepLink: (cb: (url: string) => void): (() => void) => {
    const listener = (_evt: Electron.IpcRendererEvent, url: string) => cb(url);
    ipcRenderer.on('app:open-deep-link', listener);
    return () => ipcRenderer.removeListener('app:open-deep-link', listener);
  },

  // GitHub Releases Self-Updater
  updateGetState: () => ipcRenderer.invoke('update:get-state'),
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateDownload: () => ipcRenderer.invoke('update:download'),
  updateCancelDownload: () => ipcRenderer.invoke('update:cancel-download'),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  updateRevealDownloaded: () => ipcRenderer.invoke('update:reveal-downloaded'),
  updateOpenReleasePage: () => ipcRenderer.invoke('update:open-release-page'),
  onUpdateStateChanged: (cb: (state: unknown) => void): (() => void) => {
    const listener = (_evt: Electron.IpcRendererEvent, state: unknown) => cb(state);
    ipcRenderer.on('update:state-changed', listener);
    return () => ipcRenderer.removeListener('update:state-changed', listener);
  }
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
