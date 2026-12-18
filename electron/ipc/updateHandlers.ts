import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { chmodSync, createWriteStream, existsSync, mkdirSync, renameSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import {
  GITHUB_RELEASES_API,
  GITHUB_RELEASES_URL,
  isTrustedGitHubDownloadUrl,
  parseGitHubRelease,
  type AppUpdateState
} from '../../src/core/meta/githubUpdater';

let activeDownloadAbort: AbortController | null = null;
let activePartialFile: string | null = null;

function createInitialState(): AppUpdateState {
  return {
    status: 'idle',
    currentVersion: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    canSelfDownload: true,
    latestRelease: null,
    downloadProgress: null,
    downloadedFilePath: null,
    lastCheckedAt: null,
    error: null
  };
}

let updateState: AppUpdateState = createInitialState();

function broadcastState(): void {
  const snapshot: AppUpdateState = { ...updateState };
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send('update:state-changed', snapshot);
    }
  }
}

function setState(patch: Partial<AppUpdateState>): AppUpdateState {
  updateState = { ...updateState, ...patch };
  broadcastState();
  return { ...updateState };
}

function sanitizeFileName(raw: string): string {
  const base = path.basename(raw).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return base || `MindFlowy-update-${Date.now()}`;
}

async function fetchWithTrustedRedirects(
  url: string,
  signal: AbortSignal,
  headers: Record<string, string>,
  maxRedirects = 6
): Promise<Response> {
  let currentUrl = url;
  for (let i = 0; i <= maxRedirects; i++) {
    if (!isTrustedGitHubDownloadUrl(currentUrl)) {
      throw new Error('Blocked redirect to untrusted update host.');
    }
    const resp = await fetch(currentUrl, {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal
    });
    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) {
        throw new Error(`Invalid redirect response (${resp.status}).`);
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    return resp;
  }
  throw new Error('Too many redirects while downloading update.');
}

function cleanupPartialFile(filePath: string | null): void {
  if (!filePath) return;
  try {
    if (existsSync(filePath)) unlinkSync(filePath);
  } catch {
    // ignore cleanup error
  }
}

export function registerUpdateHandlers(): void {
  updateState = createInitialState();

  ipcMain.handle('update:get-state', (): AppUpdateState => ({ ...updateState }));

  ipcMain.handle('update:check', async (): Promise<AppUpdateState> => {
    if (updateState.status === 'downloading') {
      return { ...updateState };
    }

    const currentVersion = app.getVersion();
    setState({
      status: 'checking',
      currentVersion,
      error: null
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);

    try {
      const resp = await fetch(GITHUB_RELEASES_API, {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `MindFlowy/${currentVersion}`
        },
        signal: controller.signal
      });

      const nowIso = new Date().toISOString();

      if (resp.status === 404) {
        return setState({
          status: 'up-to-date',
          latestRelease: null,
          lastCheckedAt: nowIso,
          error: null
        });
      }

      if (!resp.ok) {
        const msg =
          resp.status === 403
            ? 'GitHub API rate limit exceeded. Please try again later.'
            : `GitHub API returned HTTP ${resp.status}`;
        return setState({
          status: 'error',
          lastCheckedAt: nowIso,
          error: msg
        });
      }

      const data: unknown = await resp.json();
      const parsed = parseGitHubRelease(data, currentVersion, process.platform, process.arch);
      if (!parsed) {
        return setState({
          status: 'error',
          lastCheckedAt: nowIso,
          error: 'Invalid GitHub release payload.'
        });
      }

      // Preserve already-downloaded path if it matches the same version and still exists
      const keepDownloaded =
        parsed.hasUpdate &&
        updateState.downloadedFilePath &&
        updateState.latestRelease?.version === parsed.version &&
        existsSync(updateState.downloadedFilePath);

      return setState({
        status: keepDownloaded ? 'downloaded' : parsed.hasUpdate ? 'available' : 'up-to-date',
        latestRelease: parsed,
        downloadedFilePath: keepDownloaded ? updateState.downloadedFilePath : null,
        downloadProgress: keepDownloaded ? updateState.downloadProgress : null,
        lastCheckedAt: nowIso,
        error: null
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.name === 'AbortError'
            ? 'Request timed out while contacting GitHub.'
            : err.message
          : String(err);
      return setState({
        status: 'error',
        lastCheckedAt: new Date().toISOString(),
        error: message
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  ipcMain.handle('update:download', async (): Promise<AppUpdateState> => {
    const release = updateState.latestRelease;
    if (!release || !release.hasUpdate || !release.asset) {
      return setState({
        status: 'error',
        error: 'No downloadable release asset found for this platform.'
      });
    }
    if (updateState.status === 'downloading') {
      return { ...updateState };
    }

    const asset = release.asset;
    if (!isTrustedGitHubDownloadUrl(asset.browserDownloadUrl)) {
      return setState({
        status: 'error',
        error: 'Untrusted download URL.'
      });
    }

    const updatesDir = path.join(app.getPath('downloads'), 'MindFlowy-Updates');
    mkdirSync(updatesDir, { recursive: true });
    const finalPath = path.join(updatesDir, sanitizeFileName(asset.name));
    const partPath = `${finalPath}.part`;

    if (existsSync(finalPath) && asset.size > 0) {
      // Remove stale previous download of same filename before fresh download
      try {
        unlinkSync(finalPath);
      } catch {
        // ignore
      }
    }
    cleanupPartialFile(partPath);

    const controller = new AbortController();
    activeDownloadAbort = controller;
    activePartialFile = partPath;

    setState({
      status: 'downloading',
      error: null,
      downloadedFilePath: null,
      downloadProgress: {
        percent: 0,
        transferred: 0,
        total: asset.size || 0,
        bytesPerSecond: 0
      }
    });

    try {
      const resp = await fetchWithTrustedRedirects(asset.browserDownloadUrl, controller.signal, {
        Accept: 'application/octet-stream',
        'User-Agent': `MindFlowy/${app.getVersion()}`
      });

      if (!resp.ok || !resp.body) {
        throw new Error(`Download failed with HTTP ${resp.status}`);
      }

      const headerLen = Number.parseInt(resp.headers.get('content-length') || '0', 10);
      const total = headerLen > 0 ? headerLen : asset.size || 0;
      const writer = createWriteStream(partPath);
      const reader = resp.body.getReader();

      let transferred = 0;
      const startedAt = Date.now();
      let lastEmitAt = 0;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            transferred += value.byteLength;
            const canContinue = writer.write(Buffer.from(value));
            if (!canContinue) {
              await new Promise<void>((resolve) => writer.once('drain', resolve));
            }
            const now = Date.now();
            if (now - lastEmitAt >= 120) {
              lastEmitAt = now;
              const elapsedSec = Math.max(0.1, (now - startedAt) / 1000);
              setState({
                downloadProgress: {
                  percent: total > 0 ? Math.min(99, Math.round((transferred / total) * 100)) : 0,
                  transferred,
                  total,
                  bytesPerSecond: Math.round(transferred / elapsedSec)
                }
              });
            }
          }
        }
        await new Promise<void>((resolve, reject) => {
          writer.once('error', reject);
          writer.end(() => resolve());
        });
      } catch (streamErr) {
        writer.destroy();
        throw streamErr;
      }

      renameSync(partPath, finalPath);
      activePartialFile = null;
      activeDownloadAbort = null;

      return setState({
        status: 'downloaded',
        downloadedFilePath: finalPath,
        downloadProgress: {
          percent: 100,
          transferred,
          total: total || transferred,
          bytesPerSecond: 0
        },
        error: null
      });
    } catch (err) {
      cleanupPartialFile(partPath);
      const aborted = controller.signal.aborted;
      activePartialFile = null;
      activeDownloadAbort = null;

      if (aborted) {
        return setState({
          status: updateState.latestRelease?.hasUpdate ? 'available' : 'idle',
          downloadProgress: null,
          error: null
        });
      }

      return setState({
        status: 'error',
        downloadProgress: null,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  });

  ipcMain.handle('update:cancel-download', (): AppUpdateState => {
    if (activeDownloadAbort) {
      activeDownloadAbort.abort();
      activeDownloadAbort = null;
    }
    cleanupPartialFile(activePartialFile);
    activePartialFile = null;
    return setState({
      status: updateState.latestRelease?.hasUpdate ? 'available' : 'idle',
      downloadProgress: null,
      error: null
    });
  });

  ipcMain.handle(
    'update:install',
    async (): Promise<{ ok: boolean; error?: string; launchedPath?: string }> => {
      const filePath = updateState.downloadedFilePath;
      if (!filePath || !existsSync(filePath)) {
        return { ok: false, error: 'Downloaded installer file not found.' };
      }

      try {
        if (process.platform === 'linux' && filePath.toLowerCase().endsWith('.appimage')) {
          chmodSync(filePath, 0o755);
        }
        const openErr = await shell.openPath(filePath);
        if (openErr) {
          shell.showItemInFolder(filePath);
          return { ok: false, error: openErr };
        }
        return { ok: true, launchedPath: filePath };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  ipcMain.handle('update:reveal-downloaded', (): boolean => {
    const filePath = updateState.downloadedFilePath;
    if (!filePath || !existsSync(filePath)) return false;
    shell.showItemInFolder(filePath);
    return true;
  });

  ipcMain.handle('update:open-release-page', async (): Promise<boolean> => {
    const targetUrl = updateState.latestRelease?.htmlUrl || GITHUB_RELEASES_URL;
    if (!isTrustedGitHubDownloadUrl(targetUrl)) return false;
    await shell.openExternal(targetUrl);
    return true;
  });
}
