import { ipcMain } from 'electron';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveAssetDirectory } from './remoteServerHandlers';

async function getMarkersPath(): Promise<string> {
  const dir = await resolveAssetDirectory('markers');
  return path.join(dir, 'library.json');
}

export function registerMarkerHandlers(): void {
  ipcMain.handle('markers:load', async () => {
    try {
      return await readFile(await getMarkersPath(), 'utf8');
    } catch {
      return null;
    }
  });

  ipcMain.handle('markers:save', async (_evt, json: string) => {
    const target = await getMarkersPath();
    await mkdir(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp`;
    await writeFile(tmp, json, 'utf8');
    await rename(tmp, target);
  });
}
