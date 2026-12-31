import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { tMain } from '../i18n';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ALLOWED_EXTS = ['.mm', '.xmind', '.mmap', '.opml', '.canvas', '.md', '.mmd', '.mermaid', '.mfenc'];
const TRASH_DIR_NAME = '.trash';
const SAFE_TRASH_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

export interface ElectronWorkspaceEntry {
  path: string;
  relPath: string;
  name: string;
  kind: 'file' | 'directory';
  ext?: string;
  size: number;
  updatedAt: string;
}

export interface ElectronTrashEntry {
  id: string;
  originalRelPath: string;
  name: string;
  kind: 'file' | 'directory';
  size: number;
  deletedAt: string;
}

function isStrictlyInside(resolvedParent: string, candidate: string): boolean {
  const resolvedCandidate = path.resolve(candidate);
  return resolvedCandidate.startsWith(resolvedParent + path.sep);
}

function formatRestoreTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function sanitizeRelSegmentsForRestore(rawRelPath: string): string[] | null {
  const normalized = rawRelPath.trim().replace(/\\/g, '/');
  if (!normalized || normalized.includes('\0') || normalized.startsWith('/') || normalized.endsWith('/')) {
    return null;
  }
  const segs = normalized.split('/').map((s) => s.trim());
  if (segs.length === 0) return null;
  for (const seg of segs) {
    if (!seg || seg === '.' || seg === '..' || seg.includes('..') || seg.startsWith('.') || seg === TRASH_DIR_NAME) {
      return null;
    }
  }
  return segs;
}

async function computePathSize(absPath: string): Promise<number> {
  try {
    const st = await stat(absPath);
    if (!st.isDirectory()) return st.size;
    let total = 0;
    const entries = await readdir(absPath, { withFileTypes: true });
    for (const ent of entries) {
      total += await computePathSize(path.join(absPath, ent.name));
    }
    return total;
  } catch {
    return 0;
  }
}

async function movePathSafely(src: string, dest: string): Promise<void> {
  await mkdir(path.dirname(dest), { recursive: true });
  try {
    await rename(src, dest);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'EXDEV') {
      throw err;
    }
    await cp(src, dest, { recursive: true });
    await rm(src, { recursive: true, force: true });
  }
}

function getRecentStorePath(): string {
  return path.join(app.getPath('userData'), 'recent-files.json');
}

function getWorkspaceConfigPath(): string {
  return path.join(app.getPath('userData'), 'workspace-config.json');
}

function getDefaultWorkspaceRoot(): string {
  try {
    return path.join(app.getPath('documents'), 'MindFlowy');
  } catch {
    return path.join(app.getPath('userData'), 'MindFlowyWorkspace');
  }
}

export async function getWorkspaceRoot(): Promise<string> {
  let root = getDefaultWorkspaceRoot();
  try {
    const raw = await readFile(getWorkspaceConfigPath(), 'utf8');
    const parsed = JSON.parse(raw) as { rootPath?: string };
    if (parsed.rootPath && typeof parsed.rootPath === 'string') {
      root = parsed.rootPath;
    }
  } catch {
    // use default
  }
  await mkdir(root, { recursive: true });
  return root;
}

export async function setWorkspaceRoot(rootPath: string): Promise<void> {
  const cfgPath = getWorkspaceConfigPath();
  await mkdir(path.dirname(cfgPath), { recursive: true });
  await writeFile(cfgPath, JSON.stringify({ rootPath }, null, 2), 'utf8');
}

async function readRecentFiles(): Promise<string[]> {
  try {
    const raw = await readFile(getRecentStorePath(), 'utf8');
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter((x): x is string => typeof x === 'string' && existsSync(x));
  } catch {
    return [];
  }
}

async function writeRecentFiles(list: string[]): Promise<void> {
  const filePath = getRecentStorePath();
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify(list.slice(0, 16), null, 2), 'utf8');
}

async function resolveTargetInWorkspace(targetPath: string): Promise<{ root: string; absPath: string }> {
  const root = await getWorkspaceRoot();
  const absPath = path.isAbsolute(targetPath)
    ? path.resolve(targetPath)
    : path.resolve(root, targetPath);
  return { root, absPath };
}

export function registerFileHandlers(getWin: () => BrowserWindow | null): void {
  ipcMain.handle('file:open-dialog', async (evt) => {
    const win = BrowserWindow.fromWebContents(evt.sender) ?? getWin();
    const defaultPath = await getWorkspaceRoot();
    const opts: Electron.OpenDialogOptions = {
      title: tMain('dialog.openMapTitle'),
      defaultPath,
      properties: ['openFile'],
      filters: [
        { name: tMain('dialog.filterSupportedMaps'), extensions: ['mm', 'xmind', 'mmap', 'opml', 'canvas', 'md', 'mmd', 'mermaid', 'mfenc'] },
        { name: 'FreeMind / MindFlowy (.mm, .mfenc)', extensions: ['mm', 'mfenc'] },
        { name: 'XMind / MindManager (.xmind, .mmap)', extensions: ['xmind', 'mmap'] },
        { name: 'Obsidian JSON Canvas (.canvas)', extensions: ['canvas'] },
        { name: 'OPML / Markdown / Mermaid', extensions: ['opml', 'md', 'mmd', 'mermaid'] }
      ]
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;
    const filePath = res.filePaths[0];
    const buf = await readFile(filePath);
    return { filePath, data: new Uint8Array(buf) };
  });

  ipcMain.handle('file:read', async (_evt, filePath: string) => {
    const { absPath } = await resolveTargetInWorkspace(filePath);
    const buf = await readFile(absPath);
    return { filePath: absPath, data: new Uint8Array(buf) };
  });

  ipcMain.handle('file:save', async (_evt, filePath: string, data: Uint8Array | string) => {
    const { absPath } = await resolveTargetInWorkspace(filePath);
    await mkdir(path.dirname(absPath), { recursive: true });
    if (typeof data === 'string') {
      await writeFile(absPath, data, 'utf8');
    } else {
      await writeFile(absPath, Buffer.from(data));
    }
    return { filePath: absPath };
  });

  ipcMain.handle(
    'file:save-as-dialog',
    async (
      evt,
      defaultName: string,
      filters?: Array<{ name: string; extensions: string[] }>
    ) => {
      const win = BrowserWindow.fromWebContents(evt.sender) ?? getWin();
      const wsRoot = await getWorkspaceRoot();
      const fileNameWithExt = defaultName.includes('.') ? defaultName : `${defaultName}.mm`;
      const defaultPath = path.isAbsolute(fileNameWithExt)
        ? fileNameWithExt
        : path.join(wsRoot, fileNameWithExt);

      const opts: Electron.SaveDialogOptions = {
        title: tMain('dialog.saveMapTitle'),
        defaultPath,
        filters: filters || [
          { name: tMain('dialog.filterFreeMind'), extensions: ['mm'] },
          { name: 'XMind (.xmind)', extensions: ['xmind'] },
          { name: tMain('dialog.filterAllFiles'), extensions: ['*'] }
        ]
      };
      const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
      return res.canceled ? null : res.filePath || null;
    }
  );

  ipcMain.handle('file:get-recent', async () => readRecentFiles());

  ipcMain.handle('file:add-recent', async (_evt, filePath: string) => {
    const cur = await readRecentFiles();
    const next = [filePath, ...cur.filter((p) => p !== filePath)].slice(0, 16);
    await writeRecentFiles(next);
    return next;
  });

  ipcMain.handle('file:remove-recent', async (_evt, filePath: string) => {
    const cur = await readRecentFiles();
    const next = cur.filter((p) => p !== filePath);
    await writeRecentFiles(next);
    return next;
  });

  ipcMain.handle('file:clear-recent', async () => {
    await writeRecentFiles([]);
  });

  // Workspace Directory Management
  ipcMain.handle('workspace:get-info', async () => {
    const rootPath = await getWorkspaceRoot();
    return {
      rootPath,
      label: rootPath,
      canChangeRoot: true
    };
  });

  ipcMain.handle('workspace:choose-root', async (evt) => {
    const win = BrowserWindow.fromWebContents(evt.sender) ?? getWin();
    const currentRoot = await getWorkspaceRoot();
    const opts: Electron.OpenDialogOptions = {
      title: tMain('dialog.chooseWorkspaceTitle'),
      defaultPath: currentRoot,
      properties: ['openDirectory', 'createDirectory']
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;
    const chosen = res.filePaths[0];
    await mkdir(chosen, { recursive: true });
    await setWorkspaceRoot(chosen);
    return chosen;
  });

  ipcMain.handle('workspace:list', async () => {
    const root = await getWorkspaceRoot();
    const results: ElectronWorkspaceEntry[] = [];

    async function walk(curDir: string, relPrefix: string, depth: number): Promise<void> {
      if (depth > 4) return;
      let entries;
      try {
        entries = await readdir(curDir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (ent.name.startsWith('.') || ent.name === 'node_modules') continue;
        const absPath = path.join(curDir, ent.name);
        const relPath = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;

        try {
          if (ent.isDirectory()) {
            const st = await stat(absPath);
            results.push({
              path: absPath,
              relPath,
              name: ent.name,
              kind: 'directory',
              size: 0,
              updatedAt: st.mtime.toISOString()
            });
            await walk(absPath, relPath, depth + 1);
          } else if (ent.isFile()) {
            const lower = ent.name.toLowerCase();
            const ext = ALLOWED_EXTS.find((e) => lower.endsWith(e));
            if (!ext) continue;
            const st = await stat(absPath);
            results.push({
              path: absPath,
              relPath,
              name: ent.name,
              kind: 'file',
              ext,
              size: st.size,
              updatedAt: st.mtime.toISOString()
            });
          }
        } catch {
          // ignore unreadable entries
        }
      }
    }

    await walk(root, '', 0);
    return results.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  });

  ipcMain.handle('workspace:create-folder', async (_evt, folderRelPath: string) => {
    const root = await getWorkspaceRoot();
    const clean = folderRelPath.trim().replace(/^[/\\]+/, '');
    if (!clean || clean.includes('..')) return false;
    const target = path.resolve(root, clean);
    if (!target.startsWith(path.resolve(root))) return false;
    await mkdir(target, { recursive: true });
    return true;
  });

  ipcMain.handle('workspace:rename', async (_evt, targetPath: string, newName: string) => {
    const { root, absPath } = await resolveTargetInWorkspace(targetPath);
    const st = await stat(absPath);
    const isDir = st.isDirectory();
    const rawInput = newName.trim().replace(/\\/g, '/');
    if (!rawInput) return null;

    let finalName = '';
    let newAbsPath = '';
    const resolvedRoot = path.resolve(root);

    if (rawInput.includes('/')) {
      const stripped = rawInput.replace(/^\/+/, '');
      const segs = stripped
        .split('/')
        .map((s) => s.trim().replace(/[:*?"<>|]/g, '_'))
        .filter(Boolean);
      if (segs.length === 0 || segs.some((s) => s === '.' || s === '..')) return null;

      finalName = segs[segs.length - 1];
      if (!isDir) {
        const oldExt = path.extname(absPath);
        const hasAllowedExt = ALLOWED_EXTS.some((e) => finalName.toLowerCase().endsWith(e));
        if (!hasAllowedExt && oldExt) {
          finalName = `${finalName}${oldExt}`;
        }
      }
      segs[segs.length - 1] = finalName;
      newAbsPath = path.resolve(resolvedRoot, ...segs);
    } else {
      const cleanName = rawInput.replace(/[/\\:*?"<>|]/g, '_');
      if (!cleanName || cleanName === '.' || cleanName === '..') return null;

      finalName = cleanName;
      if (!isDir) {
        const oldExt = path.extname(absPath);
        const hasAllowedExt = ALLOWED_EXTS.some((e) => finalName.toLowerCase().endsWith(e));
        if (!hasAllowedExt && oldExt) {
          finalName = `${finalName}${oldExt}`;
        }
      }
      newAbsPath = path.resolve(path.dirname(absPath), finalName);
    }

    if (!newAbsPath.startsWith(resolvedRoot + path.sep)) return null;
    if (isDir && newAbsPath.startsWith(absPath + path.sep)) {
      return null;
    }
    if (newAbsPath !== absPath && existsSync(newAbsPath)) {
      return null;
    }

    if (newAbsPath !== absPath) {
      await mkdir(path.dirname(newAbsPath), { recursive: true });
      await rename(absPath, newAbsPath);
    }

    // Update recent files if needed
    const recent = await readRecentFiles();
    const idx = recent.indexOf(absPath);
    if (idx !== -1) {
      recent[idx] = newAbsPath;
      await writeRecentFiles(recent);
    }

    return {
      newPath: newAbsPath,
      newName: finalName
    };
  });

  ipcMain.handle('workspace:duplicate', async (_evt, targetPath: string) => {
    const { absPath } = await resolveTargetInWorkspace(targetPath);
    const ext = path.extname(absPath);
    const baseName = path.basename(absPath, ext);
    const dir = path.dirname(absPath);

    const copySuffix = tMain('file.copySuffix');
    let copyPath = path.join(dir, `${baseName} ${copySuffix}${ext}`);
    let idx = 2;
    while (existsSync(copyPath)) {
      copyPath = path.join(dir, `${baseName} ${copySuffix} ${idx}${ext}`);
      idx += 1;
    }
    await copyFile(absPath, copyPath);
    return {
      newPath: copyPath,
      newName: path.basename(copyPath)
    };
  });

  ipcMain.handle('workspace:delete', async (_evt, targetPath: string) => {
    const { root, absPath } = await resolveTargetInWorkspace(targetPath);
    const resolvedRoot = path.resolve(root);
    const resolvedTrashRoot = path.resolve(resolvedRoot, TRASH_DIR_NAME);

    if (!isStrictlyInside(resolvedRoot, absPath)) return false;
    if (absPath === resolvedTrashRoot || isStrictlyInside(resolvedTrashRoot, absPath)) return false;
    if (!existsSync(absPath)) return false;

    const originalRelPath = path.relative(resolvedRoot, absPath).replace(/\\/g, '/');
    const safeSegs = sanitizeRelSegmentsForRestore(originalRelPath);
    if (!safeSegs) return false;

    const st = await stat(absPath);
    const kind: 'file' | 'directory' = st.isDirectory() ? 'directory' : 'file';
    const size = await computePathSize(absPath);
    const id = `tr_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;
    const trashItemDir = path.resolve(resolvedTrashRoot, id);
    if (!isStrictlyInside(resolvedTrashRoot, trashItemDir)) return false;

    const payloadPath = path.join(trashItemDir, 'payload');
    const metaPath = path.join(trashItemDir, 'meta.json');
    const meta: ElectronTrashEntry = {
      id,
      originalRelPath: safeSegs.join('/'),
      name: path.basename(absPath),
      kind,
      size,
      deletedAt: new Date().toISOString()
    };

    await mkdir(trashItemDir, { recursive: true });
    await movePathSafely(absPath, payloadPath);
    await writeFile(metaPath, JSON.stringify(meta, null, 2), 'utf8');

    const recent = await readRecentFiles();
    const filteredRecent = recent.filter(
      (p) => p !== absPath && !p.startsWith(absPath + path.sep)
    );
    if (filteredRecent.length !== recent.length) {
      await writeRecentFiles(filteredRecent);
    }
    return true;
  });

  ipcMain.handle('workspace:trash-list', async (): Promise<ElectronTrashEntry[]> => {
    const root = await getWorkspaceRoot();
    const resolvedTrashRoot = path.resolve(root, TRASH_DIR_NAME);
    if (!existsSync(resolvedTrashRoot)) return [];

    let dirs;
    try {
      dirs = await readdir(resolvedTrashRoot, { withFileTypes: true });
    } catch {
      return [];
    }

    const items: ElectronTrashEntry[] = [];
    for (const ent of dirs) {
      if (!ent.isDirectory() || !SAFE_TRASH_ID_RE.test(ent.name)) continue;
      const itemDir = path.resolve(resolvedTrashRoot, ent.name);
      if (!isStrictlyInside(resolvedTrashRoot, itemDir)) continue;
      const metaPath = path.join(itemDir, 'meta.json');
      const payloadPath = path.join(itemDir, 'payload');
      if (!existsSync(metaPath) || !existsSync(payloadPath)) continue;
      try {
        const raw = await readFile(metaPath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<ElectronTrashEntry>;
        if (!parsed.originalRelPath || !parsed.name) continue;
        items.push({
          id: ent.name,
          originalRelPath: parsed.originalRelPath,
          name: parsed.name,
          kind: parsed.kind === 'directory' ? 'directory' : 'file',
          size: typeof parsed.size === 'number' && Number.isFinite(parsed.size) ? parsed.size : 0,
          deletedAt: typeof parsed.deletedAt === 'string' ? parsed.deletedAt : new Date(0).toISOString()
        });
      } catch {
        // skip corrupted trash entry
      }
    }

    return items.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  });

  ipcMain.handle(
    'workspace:trash-restore',
    async (_evt, id: string): Promise<{ restoredPath: string; renamed: boolean } | null> => {
      if (typeof id !== 'string' || !SAFE_TRASH_ID_RE.test(id)) return null;
      const root = await getWorkspaceRoot();
      const resolvedRoot = path.resolve(root);
      const resolvedTrashRoot = path.resolve(resolvedRoot, TRASH_DIR_NAME);
      const itemDir = path.resolve(resolvedTrashRoot, id);
      if (!isStrictlyInside(resolvedTrashRoot, itemDir)) return null;

      const metaPath = path.join(itemDir, 'meta.json');
      const payloadPath = path.join(itemDir, 'payload');
      if (!existsSync(metaPath) || !existsSync(payloadPath)) return null;

      const raw = await readFile(metaPath, 'utf8');
      const meta = JSON.parse(raw) as Partial<ElectronTrashEntry>;
      if (!meta.originalRelPath) return null;

      const safeSegs = sanitizeRelSegmentsForRestore(meta.originalRelPath);
      if (!safeSegs) return null;

      let destAbs = path.resolve(resolvedRoot, ...safeSegs);
      if (!isStrictlyInside(resolvedRoot, destAbs) || isStrictlyInside(resolvedTrashRoot, destAbs)) {
        return null;
      }

      let renamed = false;
      if (existsSync(destAbs)) {
        renamed = true;
        const stamp = formatRestoreTimestamp();
        const isDir = meta.kind === 'directory';
        const parentDir = path.dirname(destAbs);
        const origBase = path.basename(destAbs);
        const ext = isDir ? '' : path.extname(origBase);
        const stem = ext ? origBase.slice(0, -ext.length) : origBase;

        let candidate = path.resolve(parentDir, `${stem}-restored-${stamp}${ext}`);
        let counter = 2;
        while (existsSync(candidate)) {
          candidate = path.resolve(parentDir, `${stem}-restored-${stamp}-${counter}${ext}`);
          counter += 1;
        }
        if (!isStrictlyInside(resolvedRoot, candidate) || isStrictlyInside(resolvedTrashRoot, candidate)) {
          return null;
        }
        destAbs = candidate;
      }

      await movePathSafely(payloadPath, destAbs);
      await rm(itemDir, { recursive: true, force: true });
      return { restoredPath: destAbs, renamed };
    }
  );

  ipcMain.handle('workspace:trash-delete', async (_evt, id: string): Promise<boolean> => {
    if (typeof id !== 'string' || !SAFE_TRASH_ID_RE.test(id)) return false;
    const root = await getWorkspaceRoot();
    const resolvedTrashRoot = path.resolve(root, TRASH_DIR_NAME);
    const itemDir = path.resolve(resolvedTrashRoot, id);
    if (!isStrictlyInside(resolvedTrashRoot, itemDir)) return false;
    if (!existsSync(itemDir)) return false;
    await rm(itemDir, { recursive: true, force: true });
    return true;
  });

  ipcMain.handle('workspace:trash-empty', async (): Promise<number> => {
    const root = await getWorkspaceRoot();
    const resolvedTrashRoot = path.resolve(root, TRASH_DIR_NAME);
    if (!existsSync(resolvedTrashRoot)) return 0;
    let dirs;
    try {
      dirs = await readdir(resolvedTrashRoot, { withFileTypes: true });
    } catch {
      return 0;
    }
    let deletedCount = 0;
    for (const ent of dirs) {
      if (!SAFE_TRASH_ID_RE.test(ent.name)) continue;
      const itemDir = path.resolve(resolvedTrashRoot, ent.name);
      if (!isStrictlyInside(resolvedTrashRoot, itemDir)) continue;
      await rm(itemDir, { recursive: true, force: true });
      deletedCount += 1;
    }
    return deletedCount;
  });

  ipcMain.handle('workspace:reveal', async (_evt, targetPath: string) => {
    const { absPath } = await resolveTargetInWorkspace(targetPath);
    if (existsSync(absPath)) {
      shell.showItemInFolder(absPath);
    }
  });
}
