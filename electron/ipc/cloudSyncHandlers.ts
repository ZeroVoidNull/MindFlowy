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
  GitBranchInfo,
  GitCommitDetail,
  GitCommitEntry,
  GitDiffResult,
  GitStashEntry,
  GitSyncResult,
  GitSyncStatus
} from '../../src/core/sync/gitSyncTypes';
import { getWorkspaceRoot } from './fileHandlers';
import {
  applyGitStashInDir,
  checkoutGitBranchInDir,
  commitAndPushGitRepoInDir,
  createGitStashInDir,
  createWorkspaceWebDavIO,
  deleteGitBranchInDir,
  discardGitFilesInDir,
  dropGitStashInDir,
  fetchGitRepoInDir,
  getGitCommitDetailInDir,
  getGitDiffInDir,
  getGitLogInDir,
  getGitStatusInDir,
  initGitRepoInDir,
  isAllowedWebDavSyncFile,
  listGitBranchesInDir,
  listGitStashesInDir,
  mergeGitBranchInDir,
  pullGitRepoInDir,
  pushGitRepoInDir,
  readWorkspaceWebDavManifest,
  setGitRemoteInDir,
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
    'git:fetch',
    async (_evt, opts?: { remote?: string }): Promise<GitSyncResult> => {
      const workspaceRoot = await getWorkspaceRoot();
      return fetchGitRepoInDir(workspaceRoot, opts);
    }
  );

  ipcMain.handle(
    'git:pull',
    async (_evt, opts?: { remote?: string; branch?: string }): Promise<GitSyncResult> => {
      const workspaceRoot = await getWorkspaceRoot();
      return pullGitRepoInDir(workspaceRoot, opts);
    }
  );

  ipcMain.handle(
    'git:push',
    async (
      _evt,
      opts?: { remote?: string; branch?: string; setUpstream?: boolean }
    ): Promise<GitSyncResult> => {
      const workspaceRoot = await getWorkspaceRoot();
      return pushGitRepoInDir(workspaceRoot, opts);
    }
  );

  ipcMain.handle(
    'git:commitAndPush',
    async (
      _evt,
      opts: {
        message: string;
        push?: boolean;
        remote?: string;
        branch?: string;
        files?: string[];
        amend?: boolean;
      }
    ): Promise<GitSyncResult> => {
      const workspaceRoot = await getWorkspaceRoot();
      return commitAndPushGitRepoInDir(workspaceRoot, opts);
    }
  );

  ipcMain.handle('git:discard', async (_evt, files: string[]): Promise<GitSyncResult> => {
    const workspaceRoot = await getWorkspaceRoot();
    return discardGitFilesInDir(workspaceRoot, files, {
      trashFile: async (absPath) => {
        await shell.trashItem(absPath);
      }
    });
  });

  ipcMain.handle(
    'git:diff',
    async (
      _evt,
      opts: { filePath?: string; commitHash?: string; stashRef?: string; staged?: boolean }
    ): Promise<GitDiffResult> => {
      const workspaceRoot = await getWorkspaceRoot();
      return getGitDiffInDir(workspaceRoot, opts || {});
    }
  );

  ipcMain.handle(
    'git:log',
    async (
      _evt,
      limit?: number,
      opts?: { search?: string; branch?: string }
    ): Promise<GitCommitEntry[]> => {
      const workspaceRoot = await getWorkspaceRoot();
      return getGitLogInDir(workspaceRoot, limit, opts);
    }
  );

  ipcMain.handle(
    'git:commitDetail',
    async (_evt, hash: string): Promise<GitCommitDetail | null> => {
      const workspaceRoot = await getWorkspaceRoot();
      return getGitCommitDetailInDir(workspaceRoot, hash);
    }
  );

  ipcMain.handle('git:branches', async (): Promise<GitBranchInfo[]> => {
    const workspaceRoot = await getWorkspaceRoot();
    return listGitBranchesInDir(workspaceRoot);
  });

  ipcMain.handle(
    'git:checkout',
    async (
      _evt,
      opts: { branch: string; create?: boolean; isRemote?: boolean; startPoint?: string }
    ): Promise<GitSyncResult> => {
      const workspaceRoot = await getWorkspaceRoot();
      return checkoutGitBranchInDir(workspaceRoot, opts);
    }
  );

  ipcMain.handle(
    'git:deleteBranch',
    async (_evt, opts: { branch: string; force?: boolean }): Promise<GitSyncResult> => {
      const workspaceRoot = await getWorkspaceRoot();
      return deleteGitBranchInDir(workspaceRoot, opts);
    }
  );

  ipcMain.handle(
    'git:mergeBranch',
    async (_evt, opts: { branch: string }): Promise<GitSyncResult> => {
      const workspaceRoot = await getWorkspaceRoot();
      return mergeGitBranchInDir(workspaceRoot, opts);
    }
  );

  ipcMain.handle(
    'git:setRemote',
    async (_evt, opts: { name?: string; url: string }): Promise<GitSyncResult> => {
      const workspaceRoot = await getWorkspaceRoot();
      return setGitRemoteInDir(workspaceRoot, opts);
    }
  );

  ipcMain.handle('git:stashList', async (): Promise<GitStashEntry[]> => {
    const workspaceRoot = await getWorkspaceRoot();
    return listGitStashesInDir(workspaceRoot);
  });

  ipcMain.handle('git:stashCreate', async (_evt, message?: string): Promise<GitSyncResult> => {
    const workspaceRoot = await getWorkspaceRoot();
    return createGitStashInDir(workspaceRoot, message);
  });

  ipcMain.handle(
    'git:stashApply',
    async (_evt, stashRef: string, pop?: boolean): Promise<GitSyncResult> => {
      const workspaceRoot = await getWorkspaceRoot();
      return applyGitStashInDir(workspaceRoot, stashRef, Boolean(pop));
    }
  );

  ipcMain.handle('git:stashDrop', async (_evt, stashRef: string): Promise<GitSyncResult> => {
    const workspaceRoot = await getWorkspaceRoot();
    return dropGitStashInDir(workspaceRoot, stashRef);
  });
}
