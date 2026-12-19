import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ALLOWED_EXTS = ['.mm', '.xmind', '.mmap', '.opml', '.canvas', '.md', '.mmd', '.mermaid', '.mfenc'];

export interface ElectronWorkspaceEntry {
  path: string;
  relPath: string;
  name: string;
  kind: 'file' | 'directory';
  ext?: string;
  size: number;
  updatedAt: string;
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
      title: '打开思维导图文件',
      defaultPath,
      properties: ['openFile'],
      filters: [
        { name: '支持的思维导图', extensions: ['mm', 'xmind', 'mmap', 'opml', 'canvas', 'md', 'mmd', 'mermaid', 'mfenc'] },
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
        title: '保存思维导图',
        defaultPath,
        filters: filters || [
          { name: 'FreeMind / MindFlowy 通用导图 (.mm)', extensions: ['mm'] },
          { name: 'XMind (.xmind)', extensions: ['xmind'] },
          { name: '所有文件', extensions: ['*'] }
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
      title: '选择本地工作区文件夹',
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

    let copyPath = path.join(dir, `${baseName} 副本${ext}`);
    let idx = 2;
    while (existsSync(copyPath)) {
      copyPath = path.join(dir, `${baseName} 副本 ${idx}${ext}`);
      idx += 1;
    }
    await copyFile(absPath, copyPath);
    return {
      newPath: copyPath,
      newName: path.basename(copyPath)
    };
  });

  ipcMain.handle('workspace:delete', async (_evt, targetPath: string) => {
    const { absPath } = await resolveTargetInWorkspace(targetPath);
    try {
      await shell.trashItem(absPath);
    } catch {
      await rm(absPath, { recursive: true, force: true });
    }
    const recent = await readRecentFiles();
    if (recent.includes(absPath)) {
      await writeRecentFiles(recent.filter((p) => p !== absPath));
    }
    return true;
  });

  ipcMain.handle('workspace:reveal', async (_evt, targetPath: string) => {
    const { absPath } = await resolveTargetInWorkspace(targetPath);
    if (existsSync(absPath)) {
      shell.showItemInFolder(absPath);
    }
  });
}
