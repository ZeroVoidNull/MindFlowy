import { ipcMain, shell } from 'electron';
import {
  createWebDavClient,
  type WebDavConfig,
  type WebDavTestResult
} from '../../src/core/sync/webdavClient';
import {
  createEmptyWebDavManifest,
  executeWebDavSync,
  type WebDavSyncResult
} from '../../src/core/sync/webdavSyncEngine';
import type {
  GitCommitEntry,
  GitSyncResult,
  GitSyncStatus
} from '../../src/core/sync/gitSyncTypes';
import { getWorkspaceRoot } from './fileHandlers';
import {
  commitAndPushGitRepoInDir,
  createWorkspaceWebDavIO,
  getGitLogInDir,
  getGitStatusInDir,
  initGitRepoInDir,
  isAllowedWebDavSyncFile,
  pullGitRepoInDir,
  readWorkspaceWebDavManifest,
  writeWorkspaceWebDavManifest
} from './gitRunner';

let webDavSyncRunning = false;

export function registerCloudSyncHandlers(): void {
  ipcMain.handle(
    'webdav:test',
    async (_evt, config: WebDavConfig): Promise<WebDavTestResult> => {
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
  );

  ipcMain.handle(
    'webdav:sync',
    async (_evt, config: WebDavConfig): Promise<WebDavSyncResult> => {
      const nowIso = new Date().toISOString();
      if (webDavSyncRunning) {
        return {
          ok: false,
          nextManifest: createEmptyWebDavManifest(),
          uploaded: [],
          downloaded: [],
          conflicts: [],
          deleted: { local: [], remote: [] },
          errors: ['WebDAV sync is already in progress'],
          syncedAt: nowIso
        };
      }

      webDavSyncRunning = true;
      try {
        const workspaceRoot = await getWorkspaceRoot();
        const client = createWebDavClient(config);
        const prevManifest = await readWorkspaceWebDavManifest(workspaceRoot);
        const io = createWorkspaceWebDavIO(workspaceRoot, {
          trashFile: async (absPath) => {
            await shell.trashItem(absPath);
          }
        });

        const result = await executeWebDavSync(io, client, prevManifest, {
          filterRelPath: isAllowedWebDavSyncFile
        });

        await writeWorkspaceWebDavManifest(workspaceRoot, result.nextManifest);
        return result;
      } catch (err) {
        return {
          ok: false,
          nextManifest: createEmptyWebDavManifest(),
          uploaded: [],
          downloaded: [],
          conflicts: [],
          deleted: { local: [], remote: [] },
          errors: [err instanceof Error ? err.message : String(err)],
          syncedAt: new Date().toISOString()
        };
      } finally {
        webDavSyncRunning = false;
      }
    }
  );

  ipcMain.handle('git:status', async (): Promise<GitSyncStatus> => {
    const workspaceRoot = await getWorkspaceRoot();
    return getGitStatusInDir(workspaceRoot);
  });

  ipcMain.handle('git:init', async (): Promise<GitSyncResult> => {
    const workspaceRoot = await getWorkspaceRoot();
    return initGitRepoInDir(workspaceRoot);
  });

  ipcMain.handle(
    'git:pull',
    async (_evt, opts?: { remote?: string; branch?: string }): Promise<GitSyncResult> => {
      const workspaceRoot = await getWorkspaceRoot();
      return pullGitRepoInDir(workspaceRoot, opts);
    }
  );

  ipcMain.handle(
    'git:commitAndPush',
    async (
      _evt,
      opts: { message: string; push?: boolean; remote?: string; branch?: string }
    ): Promise<GitSyncResult> => {
      const workspaceRoot = await getWorkspaceRoot();
      return commitAndPushGitRepoInDir(workspaceRoot, opts);
    }
  );

  ipcMain.handle('git:log', async (_evt, limit?: number): Promise<GitCommitEntry[]> => {
    const workspaceRoot = await getWorkspaceRoot();
    return getGitLogInDir(workspaceRoot, limit);
  });
}
