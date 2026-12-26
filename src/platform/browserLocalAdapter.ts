import type {
  ExternalPluginPackage,
  OpenedFileResult,
  PlatformAdapter,
  TrashEntry,
  WorkspaceEntry
} from './adapter';
import {
  createWebDavClient,
  type WebDavConfig,
  type WebDavTestResult
} from '../core/sync/webdavClient';
import {
  executeWebDavSync,
  type WebDavLocalEntry,
  type WebDavSyncManifest,
  type WebDavSyncResult
} from '../core/sync/webdavSyncEngine';

const VFS_INDEX_KEY = 'mf_vfs_index_v1';
const VFS_CONTENT_PREFIX = 'mf_vfs_data:';
const BROWSER_TRASH_KEY = 'mf_browser_trash_v1';
const BROWSER_WEBDAV_MANIFEST_KEY = 'mf_webdav_manifest_v1';
const IDB_NAME = 'mindflowy_local_fs';
const IDB_STORE = 'files';
const SAFE_TRASH_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

interface StoredBrowserTrashItem {
  entry: WorkspaceEntry;
  content?: string;
}

interface StoredBrowserTrashRecord extends TrashEntry {
  items: StoredBrowserTrashItem[];
}

function sanitizeBrowserRelPath(rawRelPath: string): string | null {
  const normalized = rawRelPath.trim().replace(/\\/g, '/');
  if (!normalized || normalized.includes('\0') || normalized.startsWith('/') || normalized.endsWith('/')) {
    return null;
  }
  const segs = normalized.split('/').map((s) => s.trim());
  if (segs.length === 0) return null;
  for (const seg of segs) {
    if (!seg || seg === '.' || seg === '..' || seg.includes('..') || seg.startsWith('.')) {
      return null;
    }
  }
  return segs.join('/');
}

function formatRestoreTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function readBrowserTrash(): StoredBrowserTrashRecord[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(BROWSER_TRASH_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeBrowserTrash(records: StoredBrowserTrashRecord[]): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(BROWSER_TRASH_KEY, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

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
    const cleanTarget = sanitizeBrowserRelPath(targetPath);
    if (!cleanTarget) return false;
    const entries = readVfsIndex();
    const targetEntry = entries.find(
      (e) => e.relPath === cleanTarget || e.path === cleanTarget
    );
    if (!targetEntry) return false;

    const toRemove = entries.filter(
      (e) => e.relPath === targetEntry.relPath || e.relPath.startsWith(`${targetEntry.relPath}/`)
    );
    const items: StoredBrowserTrashItem[] = [];
    let totalSize = 0;

    for (const item of toRemove) {
      if (item.kind === 'file') {
        const content = await idbRead(item.relPath);
        items.push({ entry: { ...item }, content: content ?? undefined });
        totalSize += item.size || (content ? new Blob([content]).size : 0);
      } else {
        items.push({ entry: { ...item } });
      }
    }

    const record: StoredBrowserTrashRecord = {
      id: `tr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`,
      originalRelPath: targetEntry.relPath,
      name: targetEntry.name,
      kind: targetEntry.kind,
      size: totalSize,
      deletedAt: new Date().toISOString(),
      items
    };
    const trash = readBrowserTrash();
    // Persist trash BEFORE deleting live payloads/index so quota errors never lose user data
    if (!writeBrowserTrash([record, ...trash])) {
      return false;
    }

    for (const item of toRemove) {
      if (item.kind === 'file') {
        await idbDelete(item.relPath);
      }
    }

    const next = entries.filter(
      (e) => e.relPath !== targetEntry.relPath && !e.relPath.startsWith(`${targetEntry.relPath}/`)
    );
    writeVfsIndex(next);

    await this.removeRecentFile(targetEntry.relPath);
    return true;
  }

  async listTrashEntries(): Promise<TrashEntry[]> {
    return readBrowserTrash()
      .map(({ id, originalRelPath, name, kind, size, deletedAt }) => ({
        id,
        originalRelPath,
        name,
        kind,
        size,
        deletedAt
      }))
      .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }

  async restoreTrashEntry(id: string): Promise<{ restoredPath: string; renamed: boolean } | null> {
    if (typeof id !== 'string' || !SAFE_TRASH_ID_RE.test(id)) return null;
    const trash = readBrowserTrash();
    const idx = trash.findIndex((r) => r.id === id);
    if (idx === -1) return null;

    const record = trash[idx];
    const safeOrigRel = sanitizeBrowserRelPath(record.originalRelPath);
    if (!safeOrigRel) return null;

    const entries = readVfsIndex();
    const hasCollision = (candidateRel: string): boolean =>
      entries.some(
        (e) => e.relPath === candidateRel || e.relPath.startsWith(`${candidateRel}/`)
      );
    const hasAncestorFileConflict = (candidateRel: string): boolean => {
      const segs = candidateRel.split('/').slice(0, -1);
      let prefix = '';
      for (const seg of segs) {
        prefix = prefix ? `${prefix}/${seg}` : seg;
        if (entries.some((e) => e.relPath === prefix && e.kind === 'file')) {
          return true;
        }
      }
      return false;
    };

    let finalRelPath = safeOrigRel;
    let renamed = false;
    const ancestorBlocked = hasAncestorFileConflict(finalRelPath);
    if (ancestorBlocked || hasCollision(finalRelPath)) {
      renamed = true;
      const stamp = formatRestoreTimestamp();
      const parts = safeOrigRel.split('/');
      const origBase = parts[parts.length - 1];
      // If an ancestor folder path is now occupied by a file, fall back safely to workspace root
      const parentRel = ancestorBlocked ? '' : parts.slice(0, -1).join('/');
      const dotIdx = record.kind === 'directory' ? -1 : origBase.lastIndexOf('.');
      const ext = dotIdx > 0 ? origBase.slice(dotIdx) : '';
      const stem = dotIdx > 0 ? origBase.slice(0, dotIdx) : origBase;

      let candidateLeaf = `${stem}-restored-${stamp}${ext}`;
      let candidateRel = parentRel ? `${parentRel}/${candidateLeaf}` : candidateLeaf;
      let counter = 2;
      while (hasCollision(candidateRel) || hasAncestorFileConflict(candidateRel)) {
        candidateLeaf = `${stem}-restored-${stamp}-${counter}${ext}`;
        candidateRel = parentRel ? `${parentRel}/${candidateLeaf}` : candidateLeaf;
        counter += 1;
      }
      finalRelPath = candidateRel;
    }

    // Ensure ancestor folder entries exist in VFS index
    const parentSegments = finalRelPath.split('/').slice(0, -1);
    const nowIso = new Date().toISOString();
    let curPrefix = '';
    for (const seg of parentSegments) {
      curPrefix = curPrefix ? `${curPrefix}/${seg}` : seg;
      if (!entries.some((e) => e.relPath === curPrefix)) {
        entries.push({
          path: curPrefix,
          relPath: curPrefix,
          name: seg,
          kind: 'directory',
          size: 0,
          updatedAt: nowIso
        });
      }
    }

    const oldRootRel = record.originalRelPath;
    for (const item of record.items) {
      let mappedRel: string;
      if (item.entry.relPath === oldRootRel) {
        mappedRel = finalRelPath;
      } else if (item.entry.relPath.startsWith(`${oldRootRel}/`)) {
        mappedRel = `${finalRelPath}${item.entry.relPath.slice(oldRootRel.length)}`;
      } else {
        continue;
      }
      const mappedName = mappedRel.split('/').pop() || item.entry.name;
      if (item.entry.kind === 'file' && item.content !== undefined) {
        await idbWrite(mappedRel, item.content);
      }
      entries.push({
        ...item.entry,
        path: mappedRel,
        relPath: mappedRel,
        name: mappedName,
        updatedAt: nowIso
      });
    }

    writeVfsIndex(entries);
    const remaining = trash.filter((r) => r.id !== id);
    writeBrowserTrash(remaining);
    return { restoredPath: finalRelPath, renamed };
  }

  async permanentlyDeleteTrashEntry(id: string): Promise<boolean> {
    if (typeof id !== 'string' || !SAFE_TRASH_ID_RE.test(id)) return false;
    const trash = readBrowserTrash();
    const next = trash.filter((r) => r.id !== id);
    if (next.length === trash.length) return false;
    writeBrowserTrash(next);
    return true;
  }

  async emptyTrash(): Promise<number> {
    const trash = readBrowserTrash();
    const count = trash.length;
    writeBrowserTrash([]);
    return count;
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

  async testWebDavConnection(config: WebDavConfig): Promise<WebDavTestResult> {
    const started = Date.now();
    try {
      const client = createWebDavClient(config);
      return await client.testConnection();
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async syncWebDav(config: WebDavConfig): Promise<WebDavSyncResult> {
    const client = createWebDavClient(config);
    let prevManifest: WebDavSyncManifest | null = null;
    try {
      const raw = localStorage.getItem(BROWSER_WEBDAV_MANIFEST_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as WebDavSyncManifest;
        if (parsed && parsed.version === 1 && parsed.entries) {
          prevManifest = parsed;
        }
      }
    } catch {
      prevManifest = null;
    }

    const hashBytes = async (bytes: Uint8Array): Promise<string> => {
      if (typeof crypto !== 'undefined' && crypto.subtle) {
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
        return Array.from(new Uint8Array(digest))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
      }
      // Fallback deterministic 64-bit FNV-1a hex when WebCrypto is unavailable (e.g. non-secure context)
      let h1 = 0x811c9dc5;
      let h2 = 0x01000193;
      for (let i = 0; i < bytes.length; i++) {
        h1 ^= bytes[i];
        h1 = Math.imul(h1, 0x01000193);
        h2 ^= bytes[i] ^ (i & 0xff);
        h2 = Math.imul(h2, 0x01000193);
      }
      return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
    };

    const result = await executeWebDavSync(
      {
        listLocalFiles: async (): Promise<WebDavLocalEntry[]> => {
          const vfs = readVfsIndex().filter((e) => e.kind === 'file');
          const entries: WebDavLocalEntry[] = [];
          for (const item of vfs) {
            const text = await idbRead(item.relPath);
            if (text === null) continue;
            const bytes = new TextEncoder().encode(text);
            entries.push({
              relPath: item.relPath,
              hash: await hashBytes(bytes),
              size: bytes.byteLength,
              updatedAt: item.updatedAt
            });
          }
          return entries;
        },
        readLocalFile: async (relPath: string): Promise<Uint8Array> => {
          const text = await idbRead(relPath);
          if (text === null) throw new Error(`File not found: ${relPath}`);
          return new TextEncoder().encode(text);
        },
        writeLocalFile: async (relPath: string, content: Uint8Array): Promise<void> => {
          const clean = sanitizeBrowserRelPath(relPath);
          if (!clean) throw new Error(`Unsafe browser path: ${relPath}`);
          const text = new TextDecoder().decode(content);
          await idbWrite(clean, text);
          const vfs = readVfsIndex();
          const now = new Date().toISOString();
          const parts = clean.split('/');
          // Ensure parent directories exist in VFS index
          for (let i = 0; i < parts.length - 1; i++) {
            const dirPath = parts.slice(0, i + 1).join('/');
            if (!vfs.some((e) => e.relPath === dirPath)) {
              vfs.push({
                path: dirPath,
                relPath: dirPath,
                name: parts[i],
                kind: 'directory',
                size: 0,
                updatedAt: now
              });
            }
          }
          const leaf = parts[parts.length - 1];
          const dotIdx = leaf.lastIndexOf('.');
          const ext = dotIdx >= 0 ? leaf.slice(dotIdx).toLowerCase() : '.mm';
          const existing = vfs.find((e) => e.relPath === clean);
          if (existing) {
            existing.size = content.byteLength;
            existing.updatedAt = now;
          } else {
            vfs.push({
              path: clean,
              relPath: clean,
              name: leaf,
              kind: 'file',
              ext,
              size: content.byteLength,
              updatedAt: now
            });
          }
          writeVfsIndex(vfs);
        },
        deleteLocalFile: async (relPath: string): Promise<void> => {
          await idbDelete(relPath);
          const vfs = readVfsIndex().filter((e) => e.relPath !== relPath);
          writeVfsIndex(vfs);
        },
        hashContent: hashBytes
      },
      client,
      prevManifest
    );

    try {
      localStorage.setItem(BROWSER_WEBDAV_MANIFEST_KEY, JSON.stringify(result.nextManifest));
    } catch {
      // ignore quota error
    }

    return result;
  }
}
