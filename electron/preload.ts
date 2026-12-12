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

  confirmClose: (isDirty: boolean): Promise<'save' | 'discard' | 'cancel'> =>
    ipcRenderer.invoke('app:confirm-close', isDirty),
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
  }
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
