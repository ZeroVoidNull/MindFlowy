import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  parseGitBranchesOutput,
  parseGitCommitDetail,
  parseGitLogOutput,
  parseGitPorcelainStatus,
  parseGitStashListOutput,
  parseUnifiedDiff,
  validateGitCommitHash,
  validateGitCommitMessage,
  validateGitRefName,
  validateGitRelativeFilePath,
  validateGitRemoteUrl,
  validateGitStashRef,
  type GitBranchInfo,
  type GitCommitDetail,
  type GitCommitEntry,
  type GitDiffResult,
  type GitStashEntry,
  type GitSyncResult,
  type GitSyncStatus
} from '../../src/core/sync/gitSyncTypes';
import type {
  WebDavLocalEntry,
  WebDavLocalIO,
  WebDavSyncManifest
} from '../../src/core/sync/webdavSyncEngine';

const execFileAsync = promisify(execFile);

export const WEBDAV_MANIFEST_FILENAME = '.mindflowy-webdav-manifest.json';

export const ALLOWED_WEBDAV_EXTS = [
  '.mm',
  '.xmind',
  '.mmap',
  '.opml',
  '.canvas',
  '.md',
  '.mmd',
  '.mermaid',
  '.mfenc'
];

const RESERVED_WORKSPACE_SEGMENTS = new Set([
  '.git',
  '.trash',
  '.ds_store',
  'thumbs.db',
  WEBDAV_MANIFEST_FILENAME.toLowerCase()
]);

const DEFAULT_GITIGNORE = `# MindFlowy workspace sync & local system files
${WEBDAV_MANIFEST_FILENAME}
.trash/
.DS_Store
Thumbs.db
`;

export function sha256Hex(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

export function resolveSafeWorkspacePath(rootDir: string, relPath: string): string {
  const clean = relPath.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!clean || clean.includes('\0')) {
    throw new Error(`Invalid workspace relative path: ${relPath}`);
  }
  const segments = clean.split('/');
  for (const seg of segments) {
    if (
      !seg ||
      seg === '.' ||
      seg === '..' ||
      seg.includes('\0') ||
      RESERVED_WORKSPACE_SEGMENTS.has(seg.toLowerCase())
    ) {
      throw new Error(`Unsafe workspace path segment: ${relPath}`);
    }
  }
  const base = path.resolve(rootDir);
  const resolved = path.resolve(base, ...segments);
  if (!resolved.startsWith(base + path.sep)) {
    throw new Error(`Workspace path escapes root directory: ${relPath}`);
  }
  return resolved;
}

async function atomicWriteFile(targetPath: string, data: Uint8Array | string): Promise<void> {
  await mkdir(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`;
  if (typeof data === 'string') {
    await writeFile(tmpPath, data, 'utf8');
  } else {
    await writeFile(tmpPath, Buffer.from(data));
  }
  await rename(tmpPath, targetPath);
}

export async function readWorkspaceWebDavManifest(
  workspaceRoot: string
): Promise<WebDavSyncManifest | null> {
  const manifestPath = path.join(workspaceRoot, WEBDAV_MANIFEST_FILENAME);
  try {
    const raw = await readFile(manifestPath, 'utf8');
    const parsed = JSON.parse(raw) as WebDavSyncManifest;
    if (parsed && parsed.version === 1 && parsed.entries && typeof parsed.entries === 'object') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function writeWorkspaceWebDavManifest(
  workspaceRoot: string,
  manifest: WebDavSyncManifest
): Promise<void> {
  const manifestPath = path.join(workspaceRoot, WEBDAV_MANIFEST_FILENAME);
  await atomicWriteFile(manifestPath, JSON.stringify(manifest, null, 2));
}

export function isAllowedWebDavSyncFile(relPath: string): boolean {
  const lower = relPath.toLowerCase();
  return ALLOWED_WEBDAV_EXTS.some((ext) => lower.endsWith(ext));
}

export function createWorkspaceWebDavIO(
  workspaceRoot: string,
  opts?: { trashFile?: (absPath: string) => Promise<void> }
): WebDavLocalIO {
  return {
    async listLocalFiles(): Promise<WebDavLocalEntry[]> {
      const items: WebDavLocalEntry[] = [];

      async function walk(curDir: string, prefix: string, depth: number): Promise<void> {
        if (depth > 6) return;
        let entries;
        try {
          entries = await readdir(curDir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const ent of entries) {
          if (ent.name.startsWith('.') || ent.name === 'node_modules') continue;
          const abs = path.join(curDir, ent.name);
          const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
          try {
            if (ent.isDirectory()) {
              await walk(abs, rel, depth + 1);
            } else if (ent.isFile() && isAllowedWebDavSyncFile(ent.name)) {
              const [st, buf] = await Promise.all([stat(abs), readFile(abs)]);
              items.push({
                relPath: rel,
                hash: sha256Hex(buf),
                size: st.size,
                updatedAt: st.mtime.toISOString()
              });
            }
          } catch {
            // Skip unreadable entry
          }
        }
      }

      await mkdir(workspaceRoot, { recursive: true });
      await walk(workspaceRoot, '', 0);
      return items.sort((a, b) => a.relPath.localeCompare(b.relPath));
    },

    async readLocalFile(relPath: string): Promise<Uint8Array> {
      const absPath = resolveSafeWorkspacePath(workspaceRoot, relPath);
      const buf = await readFile(absPath);
      return new Uint8Array(buf);
    },

    async writeLocalFile(relPath: string, content: Uint8Array): Promise<void> {
      const absPath = resolveSafeWorkspacePath(workspaceRoot, relPath);
      await atomicWriteFile(absPath, content);
    },

    async deleteLocalFile(relPath: string): Promise<void> {
      const absPath = resolveSafeWorkspacePath(workspaceRoot, relPath);
      if (opts?.trashFile) {
        try {
          await opts.trashFile(absPath);
          return;
        } catch {
          // Fallback to rm if OS trash fails
        }
      }
      await rm(absPath, { force: true });
    },

    hashContent(content: Uint8Array): string {
      return sha256Hex(content);
    }
  };
}

interface GitExecOutput {
  stdout: string;
  stderr: string;
}

async function runGit(cwd: string, args: string[]): Promise<GitExecOutput> {
  const { stdout, stderr } = await execFileAsync('git', ['-c', 'core.quotepath=false', ...args], {
    cwd,
    timeout: 30_000,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      LC_ALL: 'C.UTF-8'
    }
  });
  return {
    stdout: typeof stdout === 'string' ? stdout : String(stdout),
    stderr: typeof stderr === 'string' ? stderr : String(stderr)
  };
}

function formatGitError(err: unknown): string {
  if (err && typeof err === 'object') {
    const rec = err as { stderr?: unknown; stdout?: unknown; message?: unknown };
    const stderr = typeof rec.stderr === 'string' ? rec.stderr.trim() : '';
    if (stderr) return stderr;
    const stdout = typeof rec.stdout === 'string' ? rec.stdout.trim() : '';
    if (stdout) return stdout;
    if (typeof rec.message === 'string' && rec.message.trim()) return rec.message.trim();
  }
  return String(err);
}

async function isGitAvailable(cwd: string): Promise<boolean> {
  try {
    await runGit(cwd, ['--version']);
    return true;
  } catch {
    return false;
  }
}

async function hasGitHeadCommit(cwd: string): Promise<boolean> {
  try {
    await runGit(cwd, ['rev-parse', '--verify', 'HEAD']);
    return true;
  } catch {
    return false;
  }
}

async function resolveDefaultRemoteName(cwd: string): Promise<string> {
  try {
    const { stdout } = await runGit(cwd, ['remote']);
    const remotes = stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (remotes.includes('origin')) return 'origin';
    return remotes[0] || '';
  } catch {
    return '';
  }
}

async function resolveRemoteUrl(cwd: string): Promise<string> {
  try {
    const { stdout } = await runGit(cwd, ['remote', 'get-url', 'origin']);
    if (stdout.trim()) return stdout.trim();
  } catch {
    // origin might not exist; try first configured remote
  }
  try {
    const first = await resolveDefaultRemoteName(cwd);
    if (!first) return '';
    const safeRemote = validateGitRefName(first, 'remote');
    const res = await runGit(cwd, ['remote', 'get-url', safeRemote]);
    return res.stdout.trim();
  } catch {
    return '';
  }
}

function emptyGitStatus(gitAvailable: boolean): GitSyncStatus {
  return {
    isRepo: false,
    gitAvailable,
    branch: '',
    remoteUrl: '',
    ahead: 0,
    behind: 0,
    staged: [],
    modified: [],
    untracked: [],
    changes: [],
    clean: true
  };
}

export async function getGitStatusInDir(workspaceRoot: string): Promise<GitSyncStatus> {
  await mkdir(workspaceRoot, { recursive: true });
  const gitAvailable = await isGitAvailable(workspaceRoot);
  if (!gitAvailable) {
    return emptyGitStatus(false);
  }

  let isRepo = false;
  try {
    const { stdout } = await runGit(workspaceRoot, ['rev-parse', '--is-inside-work-tree']);
    isRepo = stdout.trim() === 'true';
  } catch {
    isRepo = false;
  }

  if (!isRepo) {
    return emptyGitStatus(true);
  }

  const [{ stdout: statusOut }, remoteUrl] = await Promise.all([
    runGit(workspaceRoot, ['status', '--porcelain=v1', '-b']),
    resolveRemoteUrl(workspaceRoot)
  ]);

  const parsed = parseGitPorcelainStatus(statusOut);
  return {
    isRepo: true,
    gitAvailable: true,
    remoteUrl,
    ...parsed
  };
}

export async function initGitRepoInDir(workspaceRoot: string): Promise<GitSyncResult> {
  await mkdir(workspaceRoot, { recursive: true });
  const gitAvailable = await isGitAvailable(workspaceRoot);
  if (!gitAvailable) {
    return {
      ok: false,
      message: '',
      error: 'Git CLI is not available on this system'
    };
  }

  try {
    await runGit(workspaceRoot, ['init']);
    const gitignorePath = path.join(workspaceRoot, '.gitignore');
    if (!existsSync(gitignorePath)) {
      await writeFile(gitignorePath, DEFAULT_GITIGNORE, 'utf8');
    }
    const status = await getGitStatusInDir(workspaceRoot);
    return {
      ok: true,
      message: 'Initialized Git repository',
      status
    };
  } catch (err) {
    return {
      ok: false,
      message: '',
      error: formatGitError(err)
    };
  }
}

export async function fetchGitRepoInDir(
  workspaceRoot: string,
  opts?: { remote?: string }
): Promise<GitSyncResult> {
  const preStatus = await getGitStatusInDir(workspaceRoot);
  if (!preStatus.gitAvailable) {
    return { ok: false, message: '', error: 'Git CLI is not available on this system' };
  }
  if (!preStatus.isRepo) {
    return { ok: false, message: '', error: 'Workspace is not a Git repository' };
  }
  if (!preStatus.remoteUrl && !opts?.remote) {
    return { ok: false, message: '', status: preStatus, error: 'No Git remote configured' };
  }

  try {
    const args = opts?.remote
      ? ['fetch', '--prune', validateGitRefName(opts.remote, 'remote')]
      : ['fetch', '--all', '--prune'];
    const { stdout, stderr } = await runGit(workspaceRoot, args);
    const status = await getGitStatusInDir(workspaceRoot);
    return {
      ok: true,
      message: stdout.trim() || stderr.trim() || 'Fetched remote updates',
      status
    };
  } catch (err) {
    const status = await getGitStatusInDir(workspaceRoot).catch(() => preStatus);
    return {
      ok: false,
      message: '',
      status,
      error: formatGitError(err)
    };
  }
}

export async function pullGitRepoInDir(
  workspaceRoot: string,
  opts?: { remote?: string; branch?: string }
): Promise<GitSyncResult> {
  const preStatus = await getGitStatusInDir(workspaceRoot);
  if (!preStatus.gitAvailable) {
    return { ok: false, message: '', error: 'Git CLI is not available on this system' };
  }
  if (!preStatus.isRepo) {
    return { ok: false, message: '', error: 'Workspace is not a Git repository' };
  }

  try {
    const args = ['pull', '--no-edit'];
    if (opts?.remote) {
      args.push(validateGitRefName(opts.remote, 'remote'));
      if (opts?.branch) {
        args.push(validateGitRefName(opts.branch, 'branch'));
      }
    } else if (opts?.branch) {
      const remoteName = (await resolveDefaultRemoteName(workspaceRoot)) || 'origin';
      args.push(validateGitRefName(remoteName, 'remote'), validateGitRefName(opts.branch, 'branch'));
    }

    const { stdout, stderr } = await runGit(workspaceRoot, args);
    const status = await getGitStatusInDir(workspaceRoot);
    return {
      ok: true,
      message: stdout.trim() || stderr.trim() || 'Pulled latest changes',
      status
    };
  } catch (err) {
    const status = await getGitStatusInDir(workspaceRoot).catch(() => preStatus);
    return {
      ok: false,
      message: '',
      status,
      error: formatGitError(err)
    };
  }
}

export async function pushGitRepoInDir(
  workspaceRoot: string,
  opts?: { remote?: string; branch?: string; setUpstream?: boolean }
): Promise<GitSyncResult> {
  const preStatus = await getGitStatusInDir(workspaceRoot);
  if (!preStatus.gitAvailable) {
    return { ok: false, message: '', error: 'Git CLI is not available on this system' };
  }
  if (!preStatus.isRepo) {
    return { ok: false, message: '', error: 'Workspace is not a Git repository' };
  }
  if (!preStatus.remoteUrl && !opts?.remote) {
    return { ok: false, message: '', status: preStatus, error: 'No Git remote configured' };
  }

  try {
    const cleanRemote = opts?.remote
      ? validateGitRefName(opts.remote, 'remote')
      : (await resolveDefaultRemoteName(workspaceRoot)) || 'origin';
    const cleanBranch = opts?.branch ? validateGitRefName(opts.branch, 'branch') : undefined;

    const pushArgs = ['push'];
    const needUpstream =
      opts?.setUpstream ||
      (!preStatus.upstream && !preStatus.detached && Boolean(preStatus.branch && preStatus.branch !== 'HEAD'));
    if (needUpstream) {
      const targetBranch = cleanBranch || validateGitRefName(preStatus.branch, 'branch');
      pushArgs.push('-u', cleanRemote, targetBranch);
    } else if (opts?.remote || cleanBranch) {
      pushArgs.push(cleanRemote);
      if (cleanBranch) pushArgs.push(cleanBranch);
    }

    const { stdout, stderr } = await runGit(workspaceRoot, pushArgs);
    const status = await getGitStatusInDir(workspaceRoot);
    return {
      ok: true,
      message: stdout.trim() || stderr.trim() || 'Pushed commits to remote',
      status
    };
  } catch (err) {
    const status = await getGitStatusInDir(workspaceRoot).catch(() => preStatus);
    return {
      ok: false,
      message: '',
      status,
      error: formatGitError(err)
    };
  }
}

export async function commitAndPushGitRepoInDir(
  workspaceRoot: string,
  opts: {
    message: string;
    push?: boolean;
    remote?: string;
    branch?: string;
    files?: string[];
    amend?: boolean;
  }
): Promise<GitSyncResult> {
  let cleanMessage: string;
  let cleanRemote: string | undefined;
  let cleanBranch: string | undefined;
  let cleanFiles: string[] | undefined;
  try {
    cleanMessage = validateGitCommitMessage(opts?.message ?? '');
    if (opts?.remote) {
      cleanRemote = validateGitRefName(opts.remote, 'remote');
    }
    if (opts?.branch) {
      cleanBranch = validateGitRefName(opts.branch, 'branch');
    }
    if (Array.isArray(opts?.files)) {
      cleanFiles = Array.from(new Set(opts.files.map((f) => validateGitRelativeFilePath(f))));
    }
  } catch (err) {
    return {
      ok: false,
      message: '',
      error: err instanceof Error ? err.message : String(err)
    };
  }

  const preStatus = await getGitStatusInDir(workspaceRoot);
  if (!preStatus.gitAvailable) {
    return { ok: false, message: '', error: 'Git CLI is not available on this system' };
  }
  if (!preStatus.isRepo) {
    return { ok: false, message: '', error: 'Workspace is not a Git repository' };
  }

  const hasHead = await hasGitHeadCommit(workspaceRoot);
  if (opts.amend && !hasHead) {
    return {
      ok: false,
      message: '',
      status: preStatus,
      error: 'Cannot amend because there is no previous commit yet'
    };
  }

  let committed = false;
  try {
    if (cleanFiles !== undefined) {
      if (cleanFiles.length === 0) {
        if (opts.amend) {
          await runGit(workspaceRoot, ['commit', '--amend', '--only', '-m', cleanMessage]);
          committed = true;
        } else {
          return {
            ok: false,
            message: '',
            status: preStatus,
            error: 'No files selected for commit'
          };
        }
      } else if (hasHead) {
        await runGit(workspaceRoot, ['add', '-A', '--', ...cleanFiles]);
        const commitArgs = ['commit'];
        if (opts.amend) commitArgs.push('--amend');
        commitArgs.push('--only', '-m', cleanMessage, '--', ...cleanFiles);
        await runGit(workspaceRoot, commitArgs);
        committed = true;
      } else {
        // Unborn branch: reset index first so only the chosen files are committed
        try {
          await runGit(workspaceRoot, ['rm', '--cached', '-r', '--quiet', '--', '.']);
        } catch {
          // Index may already be empty
        }
        await runGit(workspaceRoot, ['add', '-A', '--', ...cleanFiles]);
        await runGit(workspaceRoot, ['commit', '-m', cleanMessage]);
        committed = true;
      }
    } else {
      await runGit(workspaceRoot, ['add', '--all', '--', '.']);
      const { stdout: stagedFiles } = await runGit(workspaceRoot, [
        'diff',
        '--cached',
        '--name-only',
        '--'
      ]);

      if (stagedFiles.trim().length > 0 || opts.amend) {
        const commitArgs = ['commit'];
        if (opts.amend) commitArgs.push('--amend');
        commitArgs.push('-m', cleanMessage, '--');
        await runGit(workspaceRoot, commitArgs);
        committed = true;
      }
    }

    const shouldPush = opts.push !== false;
    const hasRemote = Boolean(cleanRemote || preStatus.remoteUrl);

    if (shouldPush && hasRemote) {
      const pushRes = await pushGitRepoInDir(workspaceRoot, {
        remote: cleanRemote,
        branch: cleanBranch
      });
      if (!pushRes.ok) {
        return {
          ok: false,
          message: committed ? 'Committed locally, push failed' : '',
          status: pushRes.status,
          error: pushRes.error
        };
      }
      return {
        ok: true,
        message: committed ? 'Committed and pushed changes' : 'Pushed existing commits',
        status: pushRes.status
      };
    }

    const status = await getGitStatusInDir(workspaceRoot);
    return {
      ok: true,
      message: committed
        ? hasRemote
          ? 'Committed locally'
          : 'Committed locally (no remote configured)'
        : 'Nothing to commit',
      status
    };
  } catch (err) {
    const status = await getGitStatusInDir(workspaceRoot).catch(() => preStatus);
    return {
      ok: false,
      message: committed ? 'Committed locally, push failed' : '',
      status,
      error: formatGitError(err)
    };
  }
}

export async function discardGitFilesInDir(
  workspaceRoot: string,
  files: string[],
  opts?: { trashFile?: (absPath: string) => Promise<void> }
): Promise<GitSyncResult> {
  if (!Array.isArray(files) || files.length === 0) {
    return { ok: false, message: '', error: 'No files specified to rollback' };
  }

  let cleanFiles: string[];
  try {
    cleanFiles = Array.from(new Set(files.map((f) => validateGitRelativeFilePath(f))));
  } catch (err) {
    return { ok: false, message: '', error: err instanceof Error ? err.message : String(err) };
  }

  const preStatus = await getGitStatusInDir(workspaceRoot);
  if (!preStatus.gitAvailable) {
    return { ok: false, message: '', error: 'Git CLI is not available on this system' };
  }
  if (!preStatus.isRepo) {
    return { ok: false, message: '', error: 'Workspace is not a Git repository' };
  }

  const hasHead = await hasGitHeadCommit(workspaceRoot);
  const changeMap = new Map((preStatus.changes || []).map((c) => [c.path, c]));

  try {
    for (const relPath of cleanFiles) {
      const change = changeMap.get(relPath);
      const isUntracked =
        change?.kind === 'untracked' || preStatus.untracked.includes(relPath);
      const isAddedOnly =
        change?.indexStatus === 'A' &&
        (change.worktreeStatus === ' ' || change.worktreeStatus === 'M' || change.worktreeStatus === 'D');

      if (isUntracked) {
        const absPath = resolveSafeWorkspacePath(workspaceRoot, relPath);
        if (opts?.trashFile) {
          try {
            await opts.trashFile(absPath);
            continue;
          } catch {
            // Fall through to rm
          }
        }
        await rm(absPath, { recursive: true, force: true });
        continue;
      }

      if (isAddedOnly || !hasHead) {
        try {
          await runGit(workspaceRoot, ['rm', '--cached', '-f', '--', relPath]);
        } catch {
          // ignore if not in index
        }
        const absPath = resolveSafeWorkspacePath(workspaceRoot, relPath);
        if (existsSync(absPath)) {
          if (opts?.trashFile) {
            try {
              await opts.trashFile(absPath);
              continue;
            } catch {
              // Fall through to rm
            }
          }
          await rm(absPath, { recursive: true, force: true });
        }
        continue;
      }

      // Tracked file with HEAD commit: unstage & restore from HEAD
      if (change?.origPath) {
        try {
          await runGit(workspaceRoot, ['reset', 'HEAD', '--', change.origPath, relPath]);
          await runGit(workspaceRoot, ['checkout', 'HEAD', '--', change.origPath]);
        } catch {
          // best effort on rename rollback
        }
        const newAbs = resolveSafeWorkspacePath(workspaceRoot, relPath);
        if (existsSync(newAbs)) {
          await rm(newAbs, { recursive: true, force: true });
        }
        continue;
      }

      try {
        await runGit(workspaceRoot, ['reset', 'HEAD', '--', relPath]);
      } catch {
        // file may not be staged
      }
      await runGit(workspaceRoot, ['checkout', 'HEAD', '--', relPath]);
    }

    const status = await getGitStatusInDir(workspaceRoot);
    return {
      ok: true,
      message: `Rolled back ${cleanFiles.length} file(s)`,
      status
    };
  } catch (err) {
    const status = await getGitStatusInDir(workspaceRoot).catch(() => preStatus);
    return {
      ok: false,
      message: '',
      status,
      error: formatGitError(err)
    };
  }
}

async function synthesizeUntrackedFileDiff(
  workspaceRoot: string,
  relPath: string
): Promise<GitDiffResult> {
  const absPath = resolveSafeWorkspacePath(workspaceRoot, relPath);
  const buf = await readFile(absPath);
  const probeLen = Math.min(buf.length, 8192);
  for (let i = 0; i < probeLen; i += 1) {
    if (buf[i] === 0) {
      return {
        path: relPath,
        raw: `Binary files /dev/null and b/${relPath} differ`,
        lines: [{ type: 'meta', content: `Binary files /dev/null and b/${relPath} differ` }],
        additions: 0,
        deletions: 0,
        isBinary: true,
        truncated: false
      };
    }
  }
  const maxBytes = 256 * 1024;
  const slice = buf.length > maxBytes ? buf.subarray(0, maxBytes) : buf;
  const text = slice.toString('utf8');
  const fileLines = text.length > 0 ? text.replace(/\r\n/g, '\n').split('\n') : [];
  if (fileLines.length > 0 && fileLines[fileLines.length - 1] === '') {
    fileLines.pop();
  }
  const raw = [
    `diff --git a/${relPath} b/${relPath}`,
    'new file mode 100644',
    '--- /dev/null',
    `+++ b/${relPath}`,
    `@@ -0,0 +1,${fileLines.length} @@`,
    ...fileLines.map((l) => `+${l}`)
  ].join('\n');
  const parsed = parseUnifiedDiff(relPath, raw);
  if (buf.length > maxBytes) {
    parsed.truncated = true;
  }
  return parsed;
}

export async function getGitDiffInDir(
  workspaceRoot: string,
  opts: { filePath?: string; commitHash?: string; stashRef?: string; staged?: boolean }
): Promise<GitDiffResult> {
  const status = await getGitStatusInDir(workspaceRoot);
  if (!status.gitAvailable || !status.isRepo) {
    return {
      path: opts.filePath || opts.stashRef || opts.commitHash || '',
      raw: '',
      lines: [],
      additions: 0,
      deletions: 0,
      isBinary: false,
      truncated: false
    };
  }

  const cleanFilePath = opts.filePath ? validateGitRelativeFilePath(opts.filePath) : undefined;

  if (opts.stashRef) {
    const cleanStash = validateGitStashRef(opts.stashRef);
    try {
      const { stdout } = await runGit(workspaceRoot, [
        'stash',
        'show',
        '-p',
        '--include-untracked',
        cleanStash
      ]);
      return parseUnifiedDiff(cleanStash, stdout);
    } catch {
      const { stdout } = await runGit(workspaceRoot, ['stash', 'show', '-p', cleanStash]);
      return parseUnifiedDiff(cleanStash, stdout);
    }
  }

  if (opts.commitHash) {
    const cleanHash = validateGitCommitHash(opts.commitHash);
    const args = ['show', '--format=', cleanHash];
    if (cleanFilePath) {
      args.push('--', cleanFilePath);
    }
    const { stdout } = await runGit(workspaceRoot, args);
    return parseUnifiedDiff(cleanFilePath || cleanHash, stdout);
  }

  if (!cleanFilePath) {
    const hasHead = await hasGitHeadCommit(workspaceRoot);
    const args = hasHead ? ['diff', 'HEAD'] : ['diff', '--cached'];
    const { stdout } = await runGit(workspaceRoot, args);
    return parseUnifiedDiff('', stdout);
  }

  // Check if file is untracked
  if (status.untracked.includes(cleanFilePath)) {
    try {
      return await synthesizeUntrackedFileDiff(workspaceRoot, cleanFilePath);
    } catch {
      return parseUnifiedDiff(cleanFilePath, '');
    }
  }

  const hasHead = await hasGitHeadCommit(workspaceRoot);
  if (opts.staged || !hasHead) {
    const { stdout } = await runGit(workspaceRoot, ['diff', '--cached', '--', cleanFilePath]);
    return parseUnifiedDiff(cleanFilePath, stdout);
  }

  const { stdout } = await runGit(workspaceRoot, ['diff', 'HEAD', '--', cleanFilePath]);
  return parseUnifiedDiff(cleanFilePath, stdout);
}

export async function getGitLogInDir(
  workspaceRoot: string,
  limit = 20,
  opts?: { search?: string; branch?: string }
): Promise<GitCommitEntry[]> {
  const clampedLimit = Math.max(1, Math.min(100, Math.floor(Number(limit) || 20)));
  const status = await getGitStatusInDir(workspaceRoot);
  if (!status.gitAvailable || !status.isRepo) {
    return [];
  }
  try {
    const args = [
      'log',
      '-n',
      String(clampedLimit),
      '--format=%H%x1f%h%x1f%an%x1f%aI%x1f%D%x1f%s%x1e'
    ];
    if (opts?.search && opts.search.trim()) {
      const q = opts.search.trim().slice(0, 120);
      args.push('--regexp-ignore-case', '--fixed-strings', `--grep=${q}`);
    }
    if (opts?.branch && opts.branch.trim()) {
      args.push(validateGitRefName(opts.branch, 'branch'));
    }
    args.push('--');
    const { stdout } = await runGit(workspaceRoot, args);
    return parseGitLogOutput(stdout);
  } catch {
    // Unborn branch (no commits yet) returns non-zero exit code
    return [];
  }
}

export async function getGitCommitDetailInDir(
  workspaceRoot: string,
  hash: string
): Promise<GitCommitDetail | null> {
  const cleanHash = validateGitCommitHash(hash);
  const status = await getGitStatusInDir(workspaceRoot);
  if (!status.gitAvailable || !status.isRepo) {
    return null;
  }
  try {
    const [headerRes, nameStatusRes, numstatRes] = await Promise.all([
      runGit(workspaceRoot, [
        'show',
        '-s',
        '--format=%H%x1f%h%x1f%an%x1f%ae%x1f%aI%x1f%D%x1f%s%x1f%b',
        cleanHash
      ]),
      runGit(workspaceRoot, ['diff-tree', '--no-commit-id', '--name-status', '-r', '-M', '--root', cleanHash]),
      runGit(workspaceRoot, ['diff-tree', '--no-commit-id', '--numstat', '-r', '-M', '--root', cleanHash])
    ]);
    return parseGitCommitDetail(headerRes.stdout, nameStatusRes.stdout, numstatRes.stdout);
  } catch {
    return null;
  }
}

export async function listGitBranchesInDir(workspaceRoot: string): Promise<GitBranchInfo[]> {
  const status = await getGitStatusInDir(workspaceRoot);
  if (!status.gitAvailable || !status.isRepo) {
    return [];
  }
  try {
    const { stdout } = await runGit(workspaceRoot, [
      'for-each-ref',
      '--format=%(HEAD)%1f%(refname)%1f%(refname:short)%1f%(upstream:short)%1f%(objectname:short)%1f%(subject)',
      'refs/heads',
      'refs/remotes'
    ]);
    return parseGitBranchesOutput(stdout);
  } catch {
    return [];
  }
}

export async function checkoutGitBranchInDir(
  workspaceRoot: string,
  opts: { branch: string; create?: boolean; isRemote?: boolean; startPoint?: string }
): Promise<GitSyncResult> {
  let cleanBranch: string;
  let cleanStart: string | undefined;
  try {
    cleanBranch = validateGitRefName(opts.branch, 'branch');
    if (opts.startPoint) {
      const trimmed = opts.startPoint.trim();
      cleanStart = /^[0-9a-fA-F]{4,40}$/.test(trimmed)
        ? validateGitCommitHash(trimmed)
        : validateGitRefName(trimmed, 'branch');
    }
  } catch (err) {
    return { ok: false, message: '', error: err instanceof Error ? err.message : String(err) };
  }

  const preStatus = await getGitStatusInDir(workspaceRoot);
  if (!preStatus.gitAvailable) {
    return { ok: false, message: '', error: 'Git CLI is not available on this system' };
  }
  if (!preStatus.isRepo) {
    return { ok: false, message: '', error: 'Workspace is not a Git repository' };
  }

  try {
    if (opts.create) {
      const args = ['checkout', '-b', cleanBranch];
      if (cleanStart) args.push(cleanStart);
      await runGit(workspaceRoot, args);
    } else if (opts.isRemote) {
      // e.g. origin/feat-x -> checkout local feat-x or create tracking branch
      const slashIdx = cleanBranch.indexOf('/');
      const localName = slashIdx > 0 ? cleanBranch.slice(slashIdx + 1) : cleanBranch;
      try {
        await runGit(workspaceRoot, ['checkout', '--track', cleanBranch]);
      } catch {
        await runGit(workspaceRoot, ['checkout', validateGitRefName(localName, 'branch')]);
      }
    } else {
      await runGit(workspaceRoot, ['checkout', cleanBranch]);
    }
    const status = await getGitStatusInDir(workspaceRoot);
    return {
      ok: true,
      message: opts.create ? `Created and switched to ${status.branch}` : `Switched to ${status.branch}`,
      status
    };
  } catch (err) {
    const status = await getGitStatusInDir(workspaceRoot).catch(() => preStatus);
    return {
      ok: false,
      message: '',
      status,
      error: formatGitError(err)
    };
  }
}

export async function deleteGitBranchInDir(
  workspaceRoot: string,
  opts: { branch: string; force?: boolean }
): Promise<GitSyncResult> {
  let cleanBranch: string;
  try {
    cleanBranch = validateGitRefName(opts.branch, 'branch');
  } catch (err) {
    return { ok: false, message: '', error: err instanceof Error ? err.message : String(err) };
  }

  const preStatus = await getGitStatusInDir(workspaceRoot);
  if (!preStatus.gitAvailable || !preStatus.isRepo) {
    return { ok: false, message: '', error: 'Workspace is not a Git repository' };
  }
  if (preStatus.branch === cleanBranch) {
    return { ok: false, message: '', status: preStatus, error: 'Cannot delete the current active branch' };
  }

  try {
    await runGit(workspaceRoot, ['branch', opts.force ? '-D' : '-d', cleanBranch]);
    const status = await getGitStatusInDir(workspaceRoot);
    return {
      ok: true,
      message: `Deleted branch ${cleanBranch}`,
      status
    };
  } catch (err) {
    const status = await getGitStatusInDir(workspaceRoot).catch(() => preStatus);
    return {
      ok: false,
      message: '',
      status,
      error: formatGitError(err)
    };
  }
}

export async function mergeGitBranchInDir(
  workspaceRoot: string,
  opts: { branch: string }
): Promise<GitSyncResult> {
  let cleanBranch: string;
  try {
    cleanBranch = validateGitRefName(opts.branch, 'branch');
  } catch (err) {
    return { ok: false, message: '', error: err instanceof Error ? err.message : String(err) };
  }

  const preStatus = await getGitStatusInDir(workspaceRoot);
  if (!preStatus.gitAvailable || !preStatus.isRepo) {
    return { ok: false, message: '', error: 'Workspace is not a Git repository' };
  }

  try {
    const { stdout, stderr } = await runGit(workspaceRoot, ['merge', '--no-edit', cleanBranch]);
    const status = await getGitStatusInDir(workspaceRoot);
    return {
      ok: true,
      message: stdout.trim() || stderr.trim() || `Merged ${cleanBranch} into ${status.branch}`,
      status
    };
  } catch (err) {
    const status = await getGitStatusInDir(workspaceRoot).catch(() => preStatus);
    return {
      ok: false,
      message: '',
      status,
      error: formatGitError(err)
    };
  }
}

export async function setGitRemoteInDir(
  workspaceRoot: string,
  opts: { name?: string; url: string }
): Promise<GitSyncResult> {
  let cleanName: string;
  let cleanUrl: string;
  try {
    cleanName = validateGitRefName(opts.name || 'origin', 'remote');
    cleanUrl = validateGitRemoteUrl(opts.url);
  } catch (err) {
    return { ok: false, message: '', error: err instanceof Error ? err.message : String(err) };
  }

  const preStatus = await getGitStatusInDir(workspaceRoot);
  if (!preStatus.gitAvailable || !preStatus.isRepo) {
    return { ok: false, message: '', error: 'Workspace is not a Git repository' };
  }

  try {
    let exists = false;
    try {
      await runGit(workspaceRoot, ['remote', 'get-url', cleanName]);
      exists = true;
    } catch {
      exists = false;
    }

    if (exists) {
      await runGit(workspaceRoot, ['remote', 'set-url', cleanName, cleanUrl]);
    } else {
      await runGit(workspaceRoot, ['remote', 'add', cleanName, cleanUrl]);
    }

    const status = await getGitStatusInDir(workspaceRoot);
    return {
      ok: true,
      message: `Configured remote ${cleanName}`,
      status
    };
  } catch (err) {
    const status = await getGitStatusInDir(workspaceRoot).catch(() => preStatus);
    return {
      ok: false,
      message: '',
      status,
      error: formatGitError(err)
    };
  }
}

export async function listGitStashesInDir(workspaceRoot: string): Promise<GitStashEntry[]> {
  const status = await getGitStatusInDir(workspaceRoot);
  if (!status.gitAvailable || !status.isRepo) {
    return [];
  }
  try {
    const { stdout } = await runGit(workspaceRoot, [
      'stash',
      'list',
      '--format=%gd%x1f%aI%x1f%gs%x1e'
    ]);
    return parseGitStashListOutput(stdout);
  } catch {
    return [];
  }
}

export async function createGitStashInDir(
  workspaceRoot: string,
  message?: string
): Promise<GitSyncResult> {
  const preStatus = await getGitStatusInDir(workspaceRoot);
  if (!preStatus.gitAvailable || !preStatus.isRepo) {
    return { ok: false, message: '', error: 'Workspace is not a Git repository' };
  }
  if (preStatus.clean) {
    return { ok: false, message: '', status: preStatus, error: 'No local changes to stash' };
  }
  const hasHead = await hasGitHeadCommit(workspaceRoot);
  if (!hasHead) {
    return {
      ok: false,
      message: '',
      status: preStatus,
      error: 'Create an initial commit before stashing changes'
    };
  }

  try {
    const cleanMsg = (message || '').trim().replace(/\0/g, '').slice(0, 200);
    const args = ['stash', 'push', '-u'];
    if (cleanMsg) {
      args.push('-m', cleanMsg);
    }
    const { stdout } = await runGit(workspaceRoot, args);
    const status = await getGitStatusInDir(workspaceRoot);
    return {
      ok: true,
      message: stdout.trim() || 'Saved changes to stash',
      status
    };
  } catch (err) {
    const status = await getGitStatusInDir(workspaceRoot).catch(() => preStatus);
    return {
      ok: false,
      message: '',
      status,
      error: formatGitError(err)
    };
  }
}

export async function applyGitStashInDir(
  workspaceRoot: string,
  stashRef: string,
  pop = false
): Promise<GitSyncResult> {
  let cleanRef: string;
  try {
    cleanRef = validateGitStashRef(stashRef);
  } catch (err) {
    return { ok: false, message: '', error: err instanceof Error ? err.message : String(err) };
  }

  const preStatus = await getGitStatusInDir(workspaceRoot);
  if (!preStatus.gitAvailable || !preStatus.isRepo) {
    return { ok: false, message: '', error: 'Workspace is not a Git repository' };
  }

  try {
    await runGit(workspaceRoot, ['stash', pop ? 'pop' : 'apply', cleanRef]);
    const status = await getGitStatusInDir(workspaceRoot);
    return {
      ok: true,
      message: pop ? `Popped ${cleanRef}` : `Applied ${cleanRef}`,
      status
    };
  } catch (err) {
    const status = await getGitStatusInDir(workspaceRoot).catch(() => preStatus);
    return {
      ok: false,
      message: '',
      status,
      error: formatGitError(err)
    };
  }
}

export async function dropGitStashInDir(
  workspaceRoot: string,
  stashRef: string
): Promise<GitSyncResult> {
  let cleanRef: string;
  try {
    cleanRef = validateGitStashRef(stashRef);
  } catch (err) {
    return { ok: false, message: '', error: err instanceof Error ? err.message : String(err) };
  }

  const preStatus = await getGitStatusInDir(workspaceRoot);
  if (!preStatus.gitAvailable || !preStatus.isRepo) {
    return { ok: false, message: '', error: 'Workspace is not a Git repository' };
  }

  try {
    await runGit(workspaceRoot, ['stash', 'drop', cleanRef]);
    const status = await getGitStatusInDir(workspaceRoot);
    return {
      ok: true,
      message: `Dropped ${cleanRef}`,
      status
    };
  } catch (err) {
    const status = await getGitStatusInDir(workspaceRoot).catch(() => preStatus);
    return {
      ok: false,
      message: '',
      status,
      error: formatGitError(err)
    };
  }
}
