import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  parseGitLogOutput,
  parseGitPorcelainStatus,
  validateGitCommitMessage,
  validateGitRefName,
  type GitCommitEntry,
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
  const { stdout, stderr } = await execFileAsync('git', args, {
    cwd,
    timeout: 30_000,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0'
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

async function resolveRemoteUrl(cwd: string): Promise<string> {
  try {
    const { stdout } = await runGit(cwd, ['remote', 'get-url', 'origin']);
    if (stdout.trim()) return stdout.trim();
  } catch {
    // origin might not exist; try first configured remote
  }
  try {
    const { stdout } = await runGit(cwd, ['remote']);
    const first = stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean);
    if (!first) return '';
    const safeRemote = validateGitRefName(first, 'remote');
    const res = await runGit(cwd, ['remote', 'get-url', safeRemote]);
    return res.stdout.trim();
  } catch {
    return '';
  }
}

export async function getGitStatusInDir(workspaceRoot: string): Promise<GitSyncStatus> {
  await mkdir(workspaceRoot, { recursive: true });
  const gitAvailable = await isGitAvailable(workspaceRoot);
  if (!gitAvailable) {
    return {
      isRepo: false,
      gitAvailable: false,
      branch: '',
      remoteUrl: '',
      ahead: 0,
      behind: 0,
      staged: [],
      modified: [],
      untracked: [],
      clean: true
    };
  }

  let isRepo = false;
  try {
    const { stdout } = await runGit(workspaceRoot, ['rev-parse', '--is-inside-work-tree']);
    isRepo = stdout.trim() === 'true';
  } catch {
    isRepo = false;
  }

  if (!isRepo) {
    return {
      isRepo: false,
      gitAvailable: true,
      branch: '',
      remoteUrl: '',
      ahead: 0,
      behind: 0,
      staged: [],
      modified: [],
      untracked: [],
      clean: true
    };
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
      args.push('origin', validateGitRefName(opts.branch, 'branch'));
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

export async function commitAndPushGitRepoInDir(
  workspaceRoot: string,
  opts: { message: string; push?: boolean; remote?: string; branch?: string }
): Promise<GitSyncResult> {
  let cleanMessage: string;
  let cleanRemote: string | undefined;
  let cleanBranch: string | undefined;
  try {
    cleanMessage = validateGitCommitMessage(opts?.message ?? '');
    if (opts?.remote) {
      cleanRemote = validateGitRefName(opts.remote, 'remote');
    }
    if (opts?.branch) {
      cleanBranch = validateGitRefName(opts.branch, 'branch');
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

  let committed = false;
  try {
    await runGit(workspaceRoot, ['add', '--all', '--', '.']);
    const { stdout: stagedFiles } = await runGit(workspaceRoot, [
      'diff',
      '--cached',
      '--name-only',
      '--'
    ]);

    if (stagedFiles.trim().length > 0) {
      await runGit(workspaceRoot, ['commit', '-m', cleanMessage, '--']);
      committed = true;
    }

    const shouldPush = opts.push !== false;
    const hasRemote = Boolean(cleanRemote || preStatus.remoteUrl);

    if (shouldPush && hasRemote) {
      const pushArgs = ['push'];
      if (cleanRemote) {
        pushArgs.push(cleanRemote);
        if (cleanBranch) pushArgs.push(cleanBranch);
      } else if (cleanBranch) {
        pushArgs.push('origin', cleanBranch);
      }
      await runGit(workspaceRoot, pushArgs);
      const status = await getGitStatusInDir(workspaceRoot);
      return {
        ok: true,
        message: committed ? 'Committed and pushed changes' : 'Pushed existing commits',
        status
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

export async function getGitLogInDir(
  workspaceRoot: string,
  limit = 10
): Promise<GitCommitEntry[]> {
  const clampedLimit = Math.max(1, Math.min(50, Math.floor(Number(limit) || 10)));
  const status = await getGitStatusInDir(workspaceRoot);
  if (!status.gitAvailable || !status.isRepo) {
    return [];
  }
  try {
    const { stdout } = await runGit(workspaceRoot, [
      'log',
      '-n',
      String(clampedLimit),
      '--format=%H%x1f%h%x1f%an%x1f%aI%x1f%s%x1e',
      '--'
    ]);
    return parseGitLogOutput(stdout);
  } catch {
    // Unborn branch (no commits yet) returns non-zero exit code
    return [];
  }
}
