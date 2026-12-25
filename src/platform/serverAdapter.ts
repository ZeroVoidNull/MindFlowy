import type {
  ExternalPluginPackage,
  OpenedFileResult,
  PlatformAdapter,
  ServerFileInfo,
  TrashEntry,
  WorkspaceEntry
} from './adapter';
import { triggerBrowserDownload, triggerBrowserFileOpen } from './browserLocalAdapter';
import {
  createBrowserFetchTransport,
  type RemoteAuthMode,
  type RemoteHealthInfo,
  RemoteServerClient,
  RemoteUnauthorizedError
} from './remoteServerClient';

const TOKEN_STORAGE_KEY = 'mf_selfhost_token';

export class ServerPlatformAdapter implements PlatformAdapter {
  readonly kind = 'server' as const;
  readonly osPlatform = 'web' as const;

  private authMode: RemoteAuthMode;
  private authRequiredFlag: boolean;
  private setupRequiredFlag: boolean;
  private registrationEnabledFlag: boolean;
  private token: string;
  private readonly client: RemoteServerClient;

  constructor(
    authRequiredOrHealth: boolean | Partial<RemoteHealthInfo>
  ) {
    if (typeof authRequiredOrHealth === 'boolean') {
      this.authMode = authRequiredOrHealth ? 'token' : 'none';
      this.authRequiredFlag = authRequiredOrHealth;
      this.setupRequiredFlag = false;
      this.registrationEnabledFlag = false;
    } else {
      this.authMode =
        authRequiredOrHealth.authMode ??
        (authRequiredOrHealth.authRequired ? 'token' : 'none');
      this.authRequiredFlag = Boolean(
        authRequiredOrHealth.authRequired ?? this.authMode !== 'none'
      );
      this.setupRequiredFlag = Boolean(authRequiredOrHealth.setupRequired);
      this.registrationEnabledFlag = Boolean(authRequiredOrHealth.registrationEnabled);
    }

    this.token =
      (typeof localStorage !== 'undefined' && localStorage.getItem(TOKEN_STORAGE_KEY)) || '';

    this.client = new RemoteServerClient({
      baseUrl: '',
      transport: createBrowserFetchTransport({
        baseUrl: '',
        getToken: () => this.token
      })
    });
  }

  getRemoteClient(): RemoteServerClient {
    return this.client;
  }

  getAuthMode(): RemoteAuthMode {
    return this.authMode;
  }

  isAuthRequired(): boolean {
    return this.authRequiredFlag;
  }

  setAuthRequired(required: boolean): void {
    this.authRequiredFlag = required;
  }

  isSetupRequired(): boolean {
    return this.setupRequiredFlag;
  }

  isRegistrationEnabled(): boolean {
    return this.registrationEnabledFlag;
  }

  updateHealthInfo(info: {
    authMode: RemoteAuthMode;
    authRequired: boolean;
    setupRequired: boolean;
    registrationEnabled: boolean;
  }): void {
    this.authMode = info.authMode;
    this.authRequiredFlag = info.authRequired;
    this.setupRequiredFlag = info.setupRequired;
    this.registrationEnabledFlag = info.registrationEnabled;
  }

  setAccessToken(token: string): void {
    this.token = token;
    if (typeof localStorage !== 'undefined') {
      if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
      else localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  }

  getAccessToken(): string {
    return this.token;
  }

  async verifyServerAuth(token: string): Promise<boolean> {
    const res = await this.client.verifyToken(token);
    if (res.ok) {
      this.setAccessToken(token);
      this.authRequiredFlag = false;
      return true;
    }
    return false;
  }

  async getWorkspaceInfo(): Promise<{ rootPath: string; label: string; canChangeRoot: boolean }> {
    return {
      rootPath: '/data/mindmaps',
      label:
        this.authMode === 'multi-user'
          ? '自部署个人空间'
          : '自部署服务端 (/data/mindmaps)',
      canChangeRoot: false
    };
  }

  async listWorkspaceEntries(): Promise<WorkspaceEntry[]> {
    try {
      return await this.client.listEntries();
    } catch (err) {
      if (err instanceof RemoteUnauthorizedError) {
        this.authRequiredFlag = true;
      }
      throw err;
    }
  }

  async listServerFiles(): Promise<ServerFileInfo[]> {
    const entries = await this.listWorkspaceEntries();
    return entries
      .filter((e) => e.kind === 'file')
      .map((e) => ({
        name: e.relPath,
        path: e.relPath,
        kind: 'file',
        size: e.size,
        updatedAt: e.updatedAt,
        etag: e.etag
      }));
  }

  async readServerFile(name: string): Promise<Uint8Array> {
    const { data } = await this.client.readFileWithMeta(name);
    return data;
  }

  async readWorkspaceFile(targetPath: string): Promise<OpenedFileResult> {
    try {
      const activeSpaceId = this.client.getActiveSpaceId();
      const { data, etag, canWrite } = await this.client.readFileWithMeta(targetPath, activeSpaceId);
      const fileName = targetPath.split('/').pop() || targetPath;
      return {
        fileName,
        filePath: targetPath,
        data,
        etag,
        sourceScope: 'remote',
        spaceId: activeSpaceId,
        canWrite: canWrite ?? true
      };
    } catch (err) {
      if (err instanceof RemoteUnauthorizedError) {
        this.authRequiredFlag = true;
      }
      throw err;
    }
  }

  async createWorkspaceFolder(folderRelPath: string): Promise<boolean> {
    try {
      return await this.client.createFolder(folderRelPath);
    } catch {
      return false;
    }
  }

  async renameWorkspaceEntry(
    targetPath: string,
    newName: string
  ): Promise<{ newPath: string; newName: string } | null> {
    try {
      return await this.client.renameEntry(targetPath, newName);
    } catch {
      return null;
    }
  }

  async duplicateWorkspaceFile(
    targetPath: string
  ): Promise<{ newPath: string; newName: string } | null> {
    try {
      return await this.client.duplicateFile(targetPath);
    } catch {
      return null;
    }
  }

  async deleteServerFile(name: string): Promise<void> {
    await this.client.deleteEntry(name);
  }

  async deleteWorkspaceEntry(targetPath: string): Promise<boolean> {
    await this.deleteServerFile(targetPath);
    await this.removeRecentFile(targetPath);
    return true;
  }

  async listTrashEntries(): Promise<TrashEntry[]> {
    try {
      return await this.client.listTrash();
    } catch (err) {
      if (err instanceof RemoteUnauthorizedError) {
        this.authRequiredFlag = true;
      }
      throw err;
    }
  }

  async restoreTrashEntry(id: string): Promise<{ restoredPath: string; renamed?: boolean } | null> {
    try {
      return await this.client.restoreTrash(id);
    } catch (err) {
      if (err instanceof RemoteUnauthorizedError) {
        this.authRequiredFlag = true;
      }
      throw err;
    }
  }

  async permanentlyDeleteTrashEntry(id: string): Promise<boolean> {
    try {
      return await this.client.permanentlyDeleteTrash(id);
    } catch (err) {
      if (err instanceof RemoteUnauthorizedError) {
        this.authRequiredFlag = true;
      }
      throw err;
    }
  }

  async emptyTrash(): Promise<number> {
    try {
      return await this.client.emptyTrash();
    } catch (err) {
      if (err instanceof RemoteUnauthorizedError) {
        this.authRequiredFlag = true;
      }
      throw err;
    }
  }

  async openFile(): Promise<OpenedFileResult | null> {
    return triggerBrowserFileOpen();
  }

  async saveFile(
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
  ): Promise<{ savedName: string; filePath?: string; etag?: string } | null> {
    const ext = opts?.ext || '.mm';
    const cleanBase = suggestedName.replace(/\.[^./\\]+$/, '').trim() || '未命名导图';
    const cleanLeaf = `${cleanBase}${ext}`;
    const targetSpaceId = opts?.spaceId !== undefined ? opts.spaceId : this.client.getActiveSpaceId();

    let finalRelPath = cleanLeaf;
    if (opts?.existingPath && !opts.saveAs) {
      const existingIsMm = opts.existingPath.toLowerCase().endsWith('.mm');
      const parts = opts.existingPath.split('/');
      const parentDir = parts.slice(0, -1).join('/');
      const oldLeaf = parts[parts.length - 1];
      finalRelPath = parentDir ? `${parentDir}/${cleanLeaf}` : cleanLeaf;

      if (existingIsMm && oldLeaf !== cleanLeaf) {
        try {
          const renamed = await this.client.renameEntry(opts.existingPath, cleanLeaf, targetSpaceId);
          if (renamed) finalRelPath = renamed.newPath;
        } catch {
          // fallback to writing new path
        }
      }
    } else if (opts?.targetFolderRelPath) {
      const cleanFolder = opts.targetFolderRelPath.replace(/^\/+|\/+$/g, '');
      finalRelPath = cleanFolder ? `${cleanFolder}/${cleanLeaf}` : cleanLeaf;
    }

    try {
      const saved = await this.client.writeFile(finalRelPath, data, {
        expectedEtag: opts?.saveAs ? undefined : opts?.expectedEtag,
        spaceId: targetSpaceId
      });
      await this.addRecentFile(finalRelPath);
      return {
        savedName: finalRelPath.split('/').pop() || cleanLeaf,
        filePath: finalRelPath,
        etag: saved.etag
      };
    } catch (err) {
      if (err instanceof RemoteUnauthorizedError) {
        this.authRequiredFlag = true;
      }
      throw err;
    }
  }

  async exportOtherFile(
    suggestedName: string,
    data: Uint8Array | string,
    opts: { ext: string; mimeType: string }
  ): Promise<boolean> {
    const ext = opts.ext.startsWith('.') ? opts.ext : `.${opts.ext}`;
    const finalName = suggestedName.endsWith(ext) ? suggestedName : `${suggestedName}${ext}`;
    triggerBrowserDownload(finalName, data, opts.mimeType);
    return true;
  }

  async exportPDF(): Promise<boolean> {
    window.print();
    return true;
  }

  async loadCustomMarkers(): Promise<string | null> {
    try {
      return await this.client.getMarkers();
    } catch {
      return null;
    }
  }

  async saveCustomMarkers(json: string): Promise<void> {
    try {
      await this.client.putMarkers(json);
    } catch {
      // ignore if unauthorized before unlock
    }
  }

  async getRecentFiles(): Promise<string[]> {
    try {
      const raw = localStorage.getItem('mf_server_recent');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  async addRecentFile(filePath: string): Promise<string[]> {
    const cur = await this.getRecentFiles();
    const next = [filePath, ...cur.filter((p) => p !== filePath)].slice(0, 16);
    localStorage.setItem('mf_server_recent', JSON.stringify(next));
    return next;
  }

  async removeRecentFile(filePath: string): Promise<string[]> {
    const cur = await this.getRecentFiles();
    const next = cur.filter((p) => p !== filePath);
    localStorage.setItem('mf_server_recent', JSON.stringify(next));
    return next;
  }

  async clearRecentFiles(): Promise<void> {
    localStorage.removeItem('mf_server_recent');
  }

  async listExternalPlugins(): Promise<ExternalPluginPackage[]> {
    try {
      return await this.client.listPlugins();
    } catch {
      return [];
    }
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
}
