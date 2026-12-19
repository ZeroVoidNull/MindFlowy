import type {
  ExternalPluginPackage,
  OpenedFileResult,
  PlatformAdapter,
  WorkspaceEntry
} from './adapter';

const VFS_INDEX_KEY = 'mf_vfs_index_v1';
const VFS_CONTENT_PREFIX = 'mf_vfs_data:';
const IDB_NAME = 'mindflowy_local_fs';
const IDB_STORE = 'files';

export function triggerBrowserDownload(
  filename: string,
  data: Uint8Array | string,
  mimeType = 'application/octet-stream'
): void {
  if (typeof document === 'undefined') return;
  const blobPart: BlobPart = typeof data === 'string' ? data : new Uint8Array(data);
  const blob = new Blob([blobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function triggerBrowserFileOpen(): Promise<OpenedFileResult | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.mm,.xmind,.mmap,.opml,.canvas,.md,.mmd,.mermaid,.mfenc,.xml,.txt';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      const buf = new Uint8Array(await file.arrayBuffer());
      resolve({ fileName: file.name, data: buf });
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbWrite(key: string, value: string): Promise<void> {
  try {
    localStorage.setItem(`${VFS_CONTENT_PREFIX}${key}`, value);
  } catch {
    // ignore quota error if IDB succeeds
  }
  const db = await openIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbRead(key: string): Promise<string | null> {
  const db = await openIdb();
  if (db) {
    const fromIdb = await new Promise<string | null>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (fromIdb !== null) return fromIdb;
  }
  try {
    return localStorage.getItem(`${VFS_CONTENT_PREFIX}${key}`);
  } catch {
    return null;
  }
}

async function idbDelete(key: string): Promise<void> {
  try {
    localStorage.removeItem(`${VFS_CONTENT_PREFIX}${key}`);
  } catch {
    // ignore
  }
  const db = await openIdb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function readVfsIndex(): WorkspaceEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(VFS_INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeVfsIndex(entries: WorkspaceEntry[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(VFS_INDEX_KEY, JSON.stringify(entries));
    }
  } catch {
    // ignore
  }
}

export class BrowserLocalPlatformAdapter implements PlatformAdapter {
  readonly kind = 'browser-local' as const;
  readonly osPlatform = 'web' as const;

  async getWorkspaceInfo(): Promise<{ rootPath: string; label: string; canChangeRoot: boolean }> {
    return {
      rootPath: 'indexeddb://mindflowy',
      label: '浏览器本地工作区 (IndexedDB)',
      canChangeRoot: false
    };
  }

  async listWorkspaceEntries(): Promise<WorkspaceEntry[]> {
    const entries = readVfsIndex();
    return entries.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }

  async readWorkspaceFile(targetPath: string): Promise<OpenedFileResult> {
    const content = await idbRead(targetPath);
    if (content === null) {
      throw new Error(`本地文件不存在: ${targetPath}`);
    }
    const fileName = targetPath.split('/').pop() || targetPath;
    return {
      fileName,
      filePath: targetPath,
      data: new TextEncoder().encode(content)
    };
  }

  async createWorkspaceFolder(folderRelPath: string): Promise<boolean> {
    const clean = folderRelPath.trim().replace(/^\/+|\/+$/g, '');
    if (!clean) return false;
    const entries = readVfsIndex();
    if (entries.some((e) => e.relPath === clean)) return true;
    const name = clean.split('/').pop() || clean;
    entries.push({
      path: clean,
      relPath: clean,
      name,
      kind: 'directory',
      size: 0,
      updatedAt: new Date().toISOString()
    });
    writeVfsIndex(entries);
    return true;
  }

  async renameWorkspaceEntry(
    targetPath: string,
    newName: string
  ): Promise<{ newPath: string; newName: string } | null> {
    const entries = readVfsIndex();
    const target = entries.find((e) => e.relPath === targetPath || e.path === targetPath);
    if (!target) return null;

    const rawInput = newName.trim().replace(/\\/g, '/');
    if (!rawInput) return null;

    let newRelPath = '';
    let finalName = '';
    if (rawInput.includes('/')) {
      const stripped = rawInput.replace(/^\/+/, '');
      const segs = stripped
        .split('/')
        .map((s) => s.trim().replace(/[:*?"<>|]/g, '_'))
        .filter(Boolean);
      if (segs.length === 0 || segs.some((s) => s === '.' || s === '..')) return null;
      const leaf = segs[segs.length - 1];
      finalName =
        target.kind === 'file' && !leaf.includes('.')
          ? `${leaf}${target.ext || '.mm'}`
          : leaf;
      segs[segs.length - 1] = finalName;
      newRelPath = segs.join('/');
    } else {
      const cleanName = rawInput.replace(/[/\\:*?"<>|]/g, '_');
      if (!cleanName || cleanName === '.' || cleanName === '..') return null;
      const parts = target.relPath.split('/');
      const parent = parts.slice(0, -1).join('/');
      finalName =
        target.kind === 'file' && !cleanName.includes('.')
          ? `${cleanName}${target.ext || '.mm'}`
          : cleanName;
      newRelPath = parent ? `${parent}/${finalName}` : finalName;
    }

    if (newRelPath === target.relPath) {
      return { newPath: target.relPath, newName: finalName };
    }
    if (target.kind === 'directory' && newRelPath.startsWith(`${target.relPath}/`)) {
      return null;
    }
    if (entries.some((e) => e !== target && e.relPath === newRelPath)) {
      return null;
    }

    if (target.kind === 'file') {
      const content = await idbRead(target.relPath);
      if (content !== null) {
        await idbWrite(newRelPath, content);
        await idbDelete(target.relPath);
      }
      target.path = newRelPath;
      target.relPath = newRelPath;
      target.name = finalName;
      target.updatedAt = new Date().toISOString();
    } else {
      const oldPrefix = `${target.relPath}/`;
      const newPrefix = `${newRelPath}/`;
      for (const e of entries) {
        if (e.relPath.startsWith(oldPrefix)) {
          const oldChildKey = e.relPath;
          const nextChildRel = `${newPrefix}${e.relPath.slice(oldPrefix.length)}`;
          if (e.kind === 'file') {
            const c = await idbRead(oldChildKey);
            if (c !== null) {
              await idbWrite(nextChildRel, c);
              await idbDelete(oldChildKey);
            }
          }
          e.relPath = nextChildRel;
          e.path = nextChildRel;
        }
      }
      target.path = newRelPath;
      target.relPath = newRelPath;
      target.name = finalName;
      target.updatedAt = new Date().toISOString();
    }

    writeVfsIndex(entries);
    return { newPath: newRelPath, newName: finalName };
  }

  async duplicateWorkspaceFile(
    targetPath: string
  ): Promise<{ newPath: string; newName: string } | null> {
    const entries = readVfsIndex();
    const src = entries.find((e) => e.relPath === targetPath || e.path === targetPath);
    if (!src || src.kind !== 'file') return null;

    const content = await idbRead(src.relPath);
    if (content === null) return null;

    const ext = src.ext || '.mm';
    const baseName = src.name.replace(/\.[^.]+$/, '');
    const parent = src.relPath.split('/').slice(0, -1).join('/');

    let copyName = `${baseName} 副本${ext}`;
    let copyRel = parent ? `${parent}/${copyName}` : copyName;
    let idx = 2;
    while (entries.some((e) => e.relPath === copyRel)) {
      copyName = `${baseName} 副本 ${idx}${ext}`;
      copyRel = parent ? `${parent}/${copyName}` : copyName;
      idx += 1;
    }

    await idbWrite(copyRel, content);
    entries.push({
      path: copyRel,
      relPath: copyRel,
      name: copyName,
      kind: 'file',
      ext,
      size: new Blob([content]).size,
      updatedAt: new Date().toISOString()
    });
    writeVfsIndex(entries);
    return { newPath: copyRel, newName: copyName };
  }

  async deleteWorkspaceEntry(targetPath: string): Promise<boolean> {
    const entries = readVfsIndex();
    const toRemove = entries.filter(
      (e) => e.relPath === targetPath || e.relPath.startsWith(`${targetPath}/`)
    );
    for (const item of toRemove) {
      if (item.kind === 'file') {
        await idbDelete(item.relPath);
      }
    }
    const next = entries.filter(
      (e) => e.relPath !== targetPath && !e.relPath.startsWith(`${targetPath}/`)
    );
    writeVfsIndex(next);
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
      const parts = opts.existingPath.split('/');
      const parent = parts.slice(0, -1).join('/');
      const oldLeaf = parts[parts.length - 1];
      finalRelPath = parent ? `${parent}/${cleanLeaf}` : cleanLeaf;
      if (oldLeaf !== cleanLeaf && opts.existingPath.toLowerCase().endsWith('.mm')) {
        await this.renameWorkspaceEntry(opts.existingPath, cleanLeaf);
      }
    } else if (opts?.targetFolderRelPath) {
      const folder = opts.targetFolderRelPath.replace(/^\/+|\/+$/g, '');
      finalRelPath = folder ? `${folder}/${cleanLeaf}` : cleanLeaf;
    }

    const strContent = typeof data === 'string' ? data : new TextDecoder().decode(data);
    await idbWrite(finalRelPath, strContent);

    const entries = readVfsIndex();
    const size = new Blob([strContent]).size;
    const now = new Date().toISOString();
    const existingEntry = entries.find((e) => e.relPath === finalRelPath);
    if (existingEntry) {
      existingEntry.size = size;
      existingEntry.updatedAt = now;
    } else {
      entries.push({
        path: finalRelPath,
        relPath: finalRelPath,
        name: cleanLeaf,
        kind: 'file',
        ext,
        size,
        updatedAt: now
      });
    }
    writeVfsIndex(entries);

    if (opts?.saveAs) {
      triggerBrowserDownload(cleanLeaf, data, opts?.mimeType || 'application/xml;charset=utf-8');
    }

    await this.addRecentFile(finalRelPath);
    return { savedName: cleanLeaf, filePath: finalRelPath };
  }

  async exportOtherFile(
    suggestedName: string,
    data: Uint8Array | string,
    opts: { ext: string; mimeType: string }
  ): Promise<boolean> {
    const ext = opts.ext.startsWith('.') ? opts.ext : `.${opts.ext}`;
    const fileName = suggestedName.endsWith(ext) ? suggestedName : `${suggestedName}${ext}`;
    triggerBrowserDownload(fileName, data, opts.mimeType);
    return true;
  }

  async exportPDF(): Promise<boolean> {
    window.print();
    return true;
  }

  async loadCustomMarkers(): Promise<string | null> {
    try {
      return localStorage.getItem('mf_custom_markers_v1');
    } catch {
      return null;
    }
  }

  async saveCustomMarkers(json: string): Promise<void> {
    localStorage.setItem('mf_custom_markers_v1', json);
  }

  async getRecentFiles(): Promise<string[]> {
    try {
      const raw = localStorage.getItem('mf_browser_recent');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  async addRecentFile(filePath: string): Promise<string[]> {
    const cur = await this.getRecentFiles();
    const next = [filePath, ...cur.filter((p) => p !== filePath)].slice(0, 16);
    try {
      localStorage.setItem('mf_browser_recent', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
    return next;
  }

  async removeRecentFile(filePath: string): Promise<string[]> {
    const cur = await this.getRecentFiles();
    const next = cur.filter((p) => p !== filePath);
    try {
      localStorage.setItem('mf_browser_recent', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
    return next;
  }

  async clearRecentFiles(): Promise<void> {
    try {
      localStorage.removeItem('mf_browser_recent');
    } catch {
      // ignore storage errors
    }
  }

  async listExternalPlugins(): Promise<ExternalPluginPackage[]> {
    return [];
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
