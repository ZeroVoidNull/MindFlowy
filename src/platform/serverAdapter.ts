import type {
  ExternalPluginPackage,
  OpenedFileResult,
  PlatformAdapter,
  ServerFileInfo,
  WorkspaceEntry
} from './adapter';
import { triggerBrowserDownload, triggerBrowserFileOpen } from './browserLocalAdapter';

const TOKEN_STORAGE_KEY = 'mf_selfhost_token';

export class ServerPlatformAdapter implements PlatformAdapter {
  readonly kind = 'server' as const;
  readonly osPlatform = 'web' as const;

  private authRequiredFlag: boolean;
  private token: string;

  constructor(authRequired: boolean) {
    this.authRequiredFlag = authRequired;
    this.token = (typeof localStorage !== 'undefined' && localStorage.getItem(TOKEN_STORAGE_KEY)) || '';
  }

  isAuthRequired(): boolean {
    return this.authRequiredFlag;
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

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return this.token
      ? { ...extra, Authorization: `Bearer ${this.token}` }
      : extra;
  }

  async verifyServerAuth(token: string): Promise<boolean> {
    const res = await fetch('/api/auth/verify', {
      headers: { Authorization: `Bearer ${token}` }
    });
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
      label: '自部署服务端 (/data/mindmaps)',
      canChangeRoot: false
    };
  }

  async listWorkspaceEntries(): Promise<WorkspaceEntry[]> {
    const res = await fetch('/api/files', { headers: this.headers() });
    if (res.status === 401) {
      this.authRequiredFlag = true;
      throw new Error('需要验证服务器访问口令');
    }
    if (!res.ok) throw new Error('获取服务端文件列表失败');
    const json = (await res.json()) as {
      files?: ServerFileInfo[];
      entries?: WorkspaceEntry[];
    };
    if (Array.isArray(json.entries)) {
      return json.entries.map((e) => ({
        path: e.path || e.name,
        relPath: e.relPath || e.path || e.name,
        name: (e.path || e.name).split('/').pop() || e.name,
        kind: e.kind || 'file',
        ext: e.ext || (e.kind === 'directory' ? undefined : '.mm'),
        size: e.size || 0,
        updatedAt: e.updatedAt
      }));
    }
    return (json.files || []).map((f) => ({
      path: f.path || f.name,
      relPath: f.path || f.name,
      name: (f.path || f.name).split('/').pop() || f.name,
      kind: f.kind || 'file',
      ext: '.mm',
      size: f.size,
      updatedAt: f.updatedAt
    }));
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
        updatedAt: e.updatedAt
      }));
  }

  async readServerFile(name: string): Promise<Uint8Array> {
    const res = await fetch(`/api/files/${encodeURIComponent(name)}`, { headers: this.headers() });
    if (!res.ok) throw new Error(`读取文件失败: ${name}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  async readWorkspaceFile(targetPath: string): Promise<OpenedFileResult> {
    const data = await this.readServerFile(targetPath);
    const fileName = targetPath.split('/').pop() || targetPath;
    return {
      fileName,
      filePath: targetPath,
      data
    };
  }

  async createWorkspaceFolder(folderRelPath: string): Promise<boolean> {
    const res = await fetch('/api/folders', {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ path: folderRelPath })
    });
    return res.ok;
  }

  async renameWorkspaceEntry(
    targetPath: string,
    newName: string
  ): Promise<{ newPath: string; newName: string } | null> {
    const res = await fetch('/api/files-ops/rename', {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ oldPath: targetPath, newName })
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { newPath: string; newName: string };
    return { newPath: json.newPath, newName: json.newName };
  }

  async duplicateWorkspaceFile(
    targetPath: string
  ): Promise<{ newPath: string; newName: string } | null> {
    const res = await fetch('/api/files-ops/duplicate', {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ path: targetPath })
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { newPath: string; newName: string };
    return { newPath: json.newPath, newName: json.newName };
  }

  async deleteServerFile(name: string): Promise<void> {
    const res = await fetch(`/api/files/${encodeURIComponent(name)}`, {
      method: 'DELETE',
      headers: this.headers()
    });
    if (!res.ok) throw new Error(`删除文件失败: ${name}`);
  }

  async deleteWorkspaceEntry(targetPath: string): Promise<boolean> {
    await this.deleteServerFile(targetPath);
    await this.removeRecentFile(targetPath);
    return true;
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
    }
  ): Promise<{ savedName: string; filePath?: string } | null> {
    const ext = opts?.ext || '.mm';
    const cleanBase = suggestedName.replace(/\.[^./\\]+$/, '').trim() || '未命名导图';
    const cleanLeaf = `${cleanBase}${ext}`;

    let finalRelPath = cleanLeaf;
    if (opts?.existingPath && !opts.saveAs) {
      const existingIsMm = opts.existingPath.toLowerCase().endsWith('.mm');
      const parts = opts.existingPath.split('/');
      const parentDir = parts.slice(0, -1).join('/');
      const oldLeaf = parts[parts.length - 1];
      finalRelPath = parentDir ? `${parentDir}/${cleanLeaf}` : cleanLeaf;

      if (existingIsMm && oldLeaf !== cleanLeaf) {
        try {
          const renamed = await this.renameWorkspaceEntry(opts.existingPath, cleanLeaf);
          if (renamed) finalRelPath = renamed.newPath;
        } catch {
          // fallback to writing new path
        }
      }
    } else if (opts?.targetFolderRelPath) {
      const cleanFolder = opts.targetFolderRelPath.replace(/^\/+|\/+$/g, '');
      finalRelPath = cleanFolder ? `${cleanFolder}/${cleanLeaf}` : cleanLeaf;
    }

    const body = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    const res = await fetch(`/api/files/${encodeURIComponent(finalRelPath)}`, {
      method: 'PUT',
      headers: this.headers({ 'Content-Type': 'application/octet-stream' }),
      body: new Blob([body as unknown as BlobPart])
    });
    if (!res.ok) {
      if (res.status === 401) this.authRequiredFlag = true;
      throw new Error('保存到自部署服务器失败');
    }
    await this.addRecentFile(finalRelPath);
    return {
      savedName: finalRelPath.split('/').pop() || cleanLeaf,
      filePath: finalRelPath
    };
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
      const res = await fetch('/api/markers', { headers: this.headers() });
      if (!res.ok) return null;
      return await res.text();
    } catch {
      return null;
    }
  }

  async saveCustomMarkers(json: string): Promise<void> {
    try {
      await fetch('/api/markers', {
        method: 'PUT',
        headers: this.headers({ 'Content-Type': 'application/json' }),
        body: json
      });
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
      const res = await fetch('/api/plugins', { headers: this.headers() });
      if (!res.ok) return [];
      const json = (await res.json()) as { plugins: ExternalPluginPackage[] };
      return json.plugins || [];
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
