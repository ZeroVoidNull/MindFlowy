import { app, ipcMain } from 'electron';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

function getMarkersPath(): string {
  return path.join(app.getPath('userData'), 'custom-markers', 'library.json');
}

export function registerMarkerHandlers(): void {
  ipcMain.handle('markers:load', async () => {
    try {
      return await readFile(getMarkersPath(), 'utf8');
    } catch {
      return null;
    }
  });

  ipcMain.handle('markers:save', async (_evt, json: string) => {
    const target = getMarkersPath();
    await mkdir(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp`;
    await writeFile(tmp, json, 'utf8');
    await rename(tmp, target);
  });
}
