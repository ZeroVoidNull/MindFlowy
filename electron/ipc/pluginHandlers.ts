import { app, ipcMain, shell } from 'electron';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

function getPluginsDir(): string {
  return path.join(app.getPath('userData'), 'plugins');
}

export function registerPluginHandlers(): void {
  ipcMain.handle('plugins:list', async () => {
    const dir = getPluginsDir();
    await mkdir(dir, { recursive: true });
    const results: Array<{ id: string; dir: string; manifestJson: string; entryCode?: string }> = [];

    try {
      const entries = await readdir(dir, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const pDir = path.join(dir, ent.name);
        try {
          const manifestJson = await readFile(path.join(pDir, 'manifest.json'), 'utf8');
          const parsed = JSON.parse(manifestJson) as { id?: string; entry?: string };
          let entryCode: string | undefined;
          if (parsed.entry) {
            const resolvedEntry = path.resolve(pDir, parsed.entry);
            if (resolvedEntry.startsWith(pDir)) {
              entryCode = await readFile(resolvedEntry, 'utf8');
            }
          }
          results.push({
            id: parsed.id || ent.name,
            dir: pDir,
            manifestJson,
            entryCode
          });
        } catch {
          // Skip invalid plugin directories
        }
      }
    } catch {
      // Ignore read errors
    }

    return results;
  });

  ipcMain.handle('plugins:open-dir', async () => {
    const dir = getPluginsDir();
    await mkdir(dir, { recursive: true });
    await shell.openPath(dir);
    return dir;
  });
}
