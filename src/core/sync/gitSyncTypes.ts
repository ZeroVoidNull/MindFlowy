export type GitChangeKind =
  | 'modified'
  | 'added'
  | 'deleted'
  | 'renamed'
  | 'copied'
  | 'untracked'
  | 'conflicted';

export interface GitFileChange {
  /** Workspace-relative POSIX path */
  path: string;
  /** Original path before rename/copy when applicable */
  origPath?: string;
  /** Porcelain X column (index/staged status) */
  indexStatus: string;
  /** Porcelain Y column (worktree/unstaged status) */
  worktreeStatus: string;
  /** Unified primary display kind */
  kind: GitChangeKind;
  staged: boolean;
  unstaged: boolean;
}

export interface GitSyncStatus {
  isRepo: boolean;
  gitAvailable: boolean;
  branch: string;
  remoteUrl: string;
  upstream?: string;
  detached?: boolean;
  ahead: number;
  behind: number;
  staged: string[];
  modified: string[];
  untracked: string[];
  changes?: GitFileChange[];
  clean: boolean;
}

export interface GitCommitEntry {
  hash: string;
  shortHash: string;
  author: string;
  date: string;
  message: string;
  refs?: string[];
}

export interface GitCommitFileStat {
  path: string;
  status: 'A' | 'M' | 'D' | 'R' | 'C' | 'T' | 'U';
  origPath?: string;
  additions?: number;
  deletions?: number;
}

export interface GitCommitDetail {
  hash: string;
  shortHash: string;
  author: string;
  email: string;
  date: string;
  message: string;
  body: string;
  refs: string[];
  files: GitCommitFileStat[];
}

export interface GitBranchInfo {
  name: string;
  current: boolean;
  isRemote: boolean;
  upstream?: string;
  lastCommitHash?: string;
  lastCommitSubject?: string;
}

export interface GitStashEntry {
  ref: string;
  index: number;
  branch: string;
  message: string;
  date: string;
}

export interface GitDiffLine {
  type: 'hunk' | 'add' | 'del' | 'context' | 'meta';
  content: string;
  oldLine?: number;
  newLine?: number;
}

export interface GitDiffResult {
  path: string;
  raw: string;
  lines: GitDiffLine[];
  additions: number;
  deletions: number;
  isBinary: boolean;
  truncated: boolean;
}

export interface GitSyncResult {
  ok: boolean;
  message: string;
  status?: GitSyncStatus;
  error?: string;
}

const SAFE_GIT_REF_RE = /^[a-zA-Z0-9._/-]{1,120}$/;
const SAFE_GIT_HASH_RE = /^[0-9a-fA-F]{4,40}$/;
const SAFE_GIT_STASH_REF_RE = /^stash@\{\d+\}$/;
const SAFE_REMOTE_URL_RE =
  /^(?:https?:\/\/[^\s]+|ssh:\/\/[^\s]+|git:\/\/[^\s]+|file:\/\/[^\s]+|[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+:[^\s]+|\/[^\s]+|[A-Za-z]:[\\/][^\s]+)$/;

export function validateGitCommitMessage(rawMessage: string): string {
  const trimmed = (rawMessage || '').trim();
  if (!trimmed) {
    throw new Error('Commit message cannot be empty');
  }
  if (trimmed.includes('\0')) {
    throw new Error('Commit message contains invalid characters');
  }
  return trimmed.slice(0, 2000);
}

export function validateGitRefName(rawRef: string, label: 'remote' | 'branch'): string {
  const trimmed = (rawRef || '').trim();
  if (
    !trimmed ||
    trimmed.startsWith('-') ||
    trimmed.startsWith('/') ||
    trimmed.includes('..') ||
    trimmed.includes('//') ||
    trimmed.includes('@{') ||
    trimmed.endsWith('/') ||
    trimmed.endsWith('.') ||
    trimmed.endsWith('.lock') ||
    !SAFE_GIT_REF_RE.test(trimmed)
  ) {
    throw new Error(`Invalid Git ${label} name: ${rawRef}`);
  }
  return trimmed;
}

export function validateGitCommitHash(rawHash: string): string {
  const trimmed = (rawHash || '').trim();
  if (!SAFE_GIT_HASH_RE.test(trimmed)) {
    throw new Error(`Invalid Git commit hash: ${rawHash}`);
  }
  return trimmed;
}

export function validateGitStashRef(rawRef: string): string {
  const trimmed = (rawRef || '').trim();
  if (!SAFE_GIT_STASH_REF_RE.test(trimmed)) {
    throw new Error(`Invalid Git stash reference: ${rawRef}`);
  }
  return trimmed;
}

export function validateGitRemoteUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (
    !trimmed ||
    trimmed.startsWith('-') ||
    /[\0\r\n]/.test(trimmed) ||
    !SAFE_REMOTE_URL_RE.test(trimmed)
  ) {
    throw new Error(`Invalid Git remote URL: ${rawUrl}`);
  }
  return trimmed;
}

export function validateGitRelativeFilePath(rawPath: string): string {
  const clean = (rawPath || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!clean || clean.includes('\0') || /[\r\n]/.test(clean)) {
    throw new Error(`Invalid Git file path: ${rawPath}`);
  }
  const segments = clean.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..' || seg.toLowerCase() === '.git') {
      throw new Error(`Unsafe Git file path: ${rawPath}`);
    }
  }
  return clean;
}

/**
 * Unquotes a C-escaped path emitted by git when `core.quotepath` is enabled.
 */
export function unquoteGitPath(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    const inner = trimmed.slice(1, -1);
    const bytes: number[] = [];
    for (let i = 0; i < inner.length; i += 1) {
      const ch = inner[i];
      if (ch === '\\' && i + 1 < inner.length) {
        const next = inner[i + 1];
        if (next >= '0' && next <= '7') {
          const oct = inner.slice(i + 1, i + 4);
          if (/^[0-7]{3}$/.test(oct)) {
            bytes.push(parseInt(oct, 8));
            i += 3;
            continue;
          }
        }
        const escMap: Record<string, number> = {
          '\\': 0x5c,
          '"': 0x22,
          n: 0x0a,
          r: 0x0d,
          t: 0x09,
          b: 0x08,
          f: 0x0c
        };
        if (escMap[next] !== undefined) {
          bytes.push(escMap[next]);
          i += 1;
          continue;
        }
      }
      const encoded = new TextEncoder().encode(ch);
      for (const b of encoded) bytes.push(b);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
  }
  return trimmed;
}

function classifyChangeKind(x: string, y: string): GitChangeKind {
  if (x === '?' && y === '?') return 'untracked';
  if (
    x === 'U' ||
    y === 'U' ||
    (x === 'A' && y === 'A') ||
    (x === 'D' && y === 'D')
  ) {
    return 'conflicted';
  }
  if (x === 'R' || y === 'R') return 'renamed';
  if (x === 'C' || y === 'C') return 'copied';
  if (x === 'D' || y === 'D') return 'deleted';
  if (x === 'A' || y === 'A') return 'added';
  return 'modified';
}

/**
 * Parses `git status --porcelain=v1 -b` output into structured branch, ahead/behind, and file lists.
 */
export function parseGitPorcelainStatus(stdout: string): Omit<
  GitSyncStatus,
  'isRepo' | 'gitAvailable' | 'remoteUrl'
> {
  let branch = '';
  let upstream: string | undefined;
  let detached = false;
  let ahead = 0;
  let behind = 0;
  const staged: string[] = [];
  const modified: string[] = [];
  const untracked: string[] = [];
  const changes: GitFileChange[] = [];

  const lines = stdout.split(/\r?\n/);
  for (const line of lines) {
    if (!line) continue;
    if (line.startsWith('## ')) {
      const header = line.slice(3).trim();
      const noCommitsMatch = header.match(/^No commits yet on (.+)$/);
      if (noCommitsMatch) {
        branch = noCommitsMatch[1].trim();
        continue;
      }
      const initialMatch = header.match(/^Initial commit on (.+)$/);
      if (initialMatch) {
        branch = initialMatch[1].trim();
        continue;
      }
      if (header.startsWith('HEAD (no branch)')) {
        branch = 'HEAD';
        detached = true;
        continue;
      }

      const bracketMatch = header.match(/\[(.+?)\]\s*$/);
      if (bracketMatch) {
        const info = bracketMatch[1];
        const aheadMatch = info.match(/ahead\s+(\d+)/);
        const behindMatch = info.match(/behind\s+(\d+)/);
        if (aheadMatch) ahead = Number(aheadMatch[1]) || 0;
        if (behindMatch) behind = Number(behindMatch[1]) || 0;
      }

      const withoutBracket = header.replace(/\s*\[.+?\]\s*$/, '');
      const dotsIdx = withoutBracket.indexOf('...');
      if (dotsIdx >= 0) {
        branch = withoutBracket.slice(0, dotsIdx).trim();
        upstream = withoutBracket.slice(dotsIdx + 3).trim() || undefined;
      } else {
        branch = withoutBracket.trim();
      }
      continue;
    }

    if (line.length < 3) continue;
    const x = line[0];
    const y = line[1];
    const rawPathPart = line.slice(3).trim();
    if (!rawPathPart) continue;

    let filePath = unquoteGitPath(rawPathPart);
    let origPath: string | undefined;
    const renameIdx = rawPathPart.indexOf(' -> ');
    if ((x === 'R' || y === 'R' || x === 'C' || y === 'C') && renameIdx >= 0) {
      origPath = unquoteGitPath(rawPathPart.slice(0, renameIdx));
      filePath = unquoteGitPath(rawPathPart.slice(renameIdx + 4));
    }

    const kind = classifyChangeKind(x, y);
    const isUntracked = x === '?' && y === '?';
    const isStaged = !isUntracked && x !== ' ' && x !== '?';
    const isUnstaged = !isUntracked && y !== ' ' && y !== '?';

    changes.push({
      path: filePath,
      origPath,
      indexStatus: x,
      worktreeStatus: y,
      kind,
      staged: isStaged,
      unstaged: isUnstaged || isUntracked
    });

    if (isUntracked) {
      untracked.push(filePath);
      continue;
    }
    if (isStaged) {
      staged.push(filePath);
    }
    if (isUnstaged) {
      modified.push(filePath);
    }
  }

  return {
    branch: branch || 'HEAD',
    upstream,
    detached,
    ahead,
    behind,
    staged,
    modified,
    untracked,
    changes,
    clean: staged.length === 0 && modified.length === 0 && untracked.length === 0
  };
}

export function parseGitDecorations(rawRefs: string): string[] {
  if (!rawRefs || !rawRefs.trim()) return [];
  return rawRefs
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Parses `git log` output delimited by `\x1f` (fields) and `\x1e` (records).
 * Supports both 5-field (`%H%x1f%h%x1f%an%x1f%aI%x1f%s%x1e`) and
 * 6-field (`%H%x1f%h%x1f%an%x1f%aI%x1f%D%x1f%s%x1e`) formats.
 */
export function parseGitLogOutput(stdout: string): GitCommitEntry[] {
  if (!stdout || !stdout.trim()) return [];
  const records = stdout.split('\x1e');
  const commits: GitCommitEntry[] = [];
  for (const raw of records) {
    const cleaned = raw.replace(/^[\r\n]+|[\r\n]+$/g, '');
    if (!cleaned) continue;
    const parts = cleaned.split('\x1f');
    const hash = (parts[0] || '').trim();
    if (!hash) continue;
    const shortHash = (parts[1] || '').trim() || hash.slice(0, 7);
    const author = (parts[2] || '').trim();
    const date = (parts[3] || '').trim();
    if (parts.length >= 6) {
      const refs = parseGitDecorations(parts[4] || '');
      const message = parts.slice(5).join('\x1f').trim();
      commits.push({
        hash,
        shortHash,
        author,
        date,
        message,
        ...(refs.length > 0 ? { refs } : {})
      });
    } else {
      const message = parts.slice(4).join('\x1f').trim();
      commits.push({
        hash,
        shortHash,
        author,
        date,
        message
      });
    }
  }
  return commits;
}

/**
 * Parses `git for-each-ref --format=%(HEAD)%x1f%(refname)%x1f%(refname:short)%x1f%(upstream:short)%x1f%(objectname:short)%x1f%(subject)` output.
 */
export function parseGitBranchesOutput(stdout: string): GitBranchInfo[] {
  if (!stdout || !stdout.trim()) return [];
  const branches: GitBranchInfo[] = [];
  const lines = stdout.split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim()) continue;
    const [headMark = '', fullRef = '', shortName = '', upstream = '', shortHash = '', ...subjParts] =
      line.split('\x1f');
    const name = shortName.trim();
    if (!name) continue;
    // Skip symbolic remote HEAD pointers like origin/HEAD
    if (fullRef.startsWith('refs/remotes/') && name.endsWith('/HEAD')) {
      continue;
    }
    const isRemote = fullRef.startsWith('refs/remotes/');
    branches.push({
      name,
      current: headMark.trim() === '*',
      isRemote,
      upstream: upstream.trim() || undefined,
      lastCommitHash: shortHash.trim() || undefined,
      lastCommitSubject: subjParts.join('\x1f').trim() || undefined
    });
  }
  return branches.sort((a, b) => {
    if (a.current !== b.current) return a.current ? -1 : 1;
    if (a.isRemote !== b.isRemote) return a.isRemote ? 1 : -1;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Parses `git stash list --format=%gd%x1f%aI%x1f%gs%x1e` output.
 */
export function parseGitStashListOutput(stdout: string): GitStashEntry[] {
  if (!stdout || !stdout.trim()) return [];
  const entries: GitStashEntry[] = [];
  const records = stdout.split('\x1e');
  for (const raw of records) {
    const cleaned = raw.replace(/^[\r\n]+|[\r\n]+$/g, '');
    if (!cleaned) continue;
    const [refRaw = '', dateRaw = '', ...subjectParts] = cleaned.split('\x1f');
    const ref = refRaw.trim();
    if (!ref) continue;
    const idxMatch = ref.match(/stash@\{(\d+)\}/);
    const index = idxMatch ? Number(idxMatch[1]) : entries.length;
    const fullSubject = subjectParts.join('\x1f').trim();

    let branch = '';
    let message = fullSubject;
    const onMatch = fullSubject.match(/^(?:WIP on|On)\s+([^:]+):\s*(.*)$/);
    if (onMatch) {
      branch = onMatch[1].trim();
      message = onMatch[2].trim() || fullSubject;
    }

    entries.push({
      ref,
      index,
      branch,
      message,
      date: dateRaw.trim()
    });
  }
  return entries;
}

/**
 * Parses combined commit metadata + `--name-status` + `--numstat` output.
 */
export function parseGitCommitDetail(
  headerStdout: string,
  nameStatusStdout: string,
  numstatStdout: string
): GitCommitDetail | null {
  const cleaned = headerStdout.replace(/^[\r\n]+|[\r\n]+$/g, '');
  if (!cleaned) return null;
  const [
    hash = '',
    shortHash = '',
    author = '',
    email = '',
    date = '',
    refsRaw = '',
    subject = '',
    ...bodyParts
  ] = cleaned.split('\x1f');
  if (!hash.trim()) return null;

  const numstatMap = new Map<string, { additions?: number; deletions?: number }>();
  for (const line of numstatStdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const tabParts = line.split('\t');
    if (tabParts.length < 3) continue;
    const addRaw = tabParts[0].trim();
    const delRaw = tabParts[1].trim();
    const pathPart = tabParts.slice(2).join('\t').trim();
    const additions = addRaw === '-' ? undefined : Number(addRaw);
    const deletions = delRaw === '-' ? undefined : Number(delRaw);
    // For rename numstat like "old => new" or "{a => b}/c.mm", store under normalized end path too
    numstatMap.set(unquoteGitPath(pathPart), {
      additions: Number.isFinite(additions) ? additions : undefined,
      deletions: Number.isFinite(deletions) ? deletions : undefined
    });
  }

  const files: GitCommitFileStat[] = [];
  for (const line of nameStatusStdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cols = line.split('\t');
    if (cols.length < 2) continue;
    const rawCode = cols[0].trim();
    const codeChar = (rawCode[0] || 'M').toUpperCase();
    const status: GitCommitFileStat['status'] =
      codeChar === 'A' ||
      codeChar === 'M' ||
      codeChar === 'D' ||
      codeChar === 'R' ||
      codeChar === 'C' ||
      codeChar === 'T' ||
      codeChar === 'U'
        ? codeChar
        : 'M';

    let filePath: string;
    let origPath: string | undefined;
    if ((status === 'R' || status === 'C') && cols.length >= 3) {
      origPath = unquoteGitPath(cols[1]);
      filePath = unquoteGitPath(cols[2]);
    } else {
      filePath = unquoteGitPath(cols[1]);
    }

    const stat = numstatMap.get(filePath);
    files.push({
      path: filePath,
      status,
      ...(origPath ? { origPath } : {}),
      ...(stat?.additions !== undefined ? { additions: stat.additions } : {}),
      ...(stat?.deletions !== undefined ? { deletions: stat.deletions } : {})
    });
  }

  return {
    hash: hash.trim(),
    shortHash: shortHash.trim() || hash.trim().slice(0, 7),
    author: author.trim(),
    email: email.trim(),
    date: date.trim(),
    message: subject.trim(),
    body: bodyParts.join('\x1f').trim(),
    refs: parseGitDecorations(refsRaw),
    files
  };
}

/**
 * Parses unified diff output into structured lines with old/new line numbers.
 */
export function parseUnifiedDiff(
  filePath: string,
  rawDiff: string,
  maxLines = 1500
): GitDiffResult {
  const normalized = rawDiff || '';
  const rawLines = normalized.split(/\r?\n/);
  const lines: GitDiffLine[] = [];
  let additions = 0;
  let deletions = 0;
  let isBinary = false;
  let truncated = false;

  let oldLine = 0;
  let newLine = 0;
  let inHunk = false;

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i];
    if (i === rawLines.length - 1 && line === '') continue;

    if (/^Binary files .+ differ$/.test(line) || line === 'GIT binary patch') {
      isBinary = true;
    }

    if (lines.length >= maxLines) {
      truncated = true;
      break;
    }

    if (line.startsWith('@@ ')) {
      const match = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (match) {
        oldLine = Number(match[1]) || 0;
        newLine = Number(match[2]) || 0;
        inHunk = true;
      }
      lines.push({ type: 'hunk', content: line });
      continue;
    }

    if (
      !inHunk &&
      (line.startsWith('diff --git ') ||
        line.startsWith('index ') ||
        line.startsWith('--- ') ||
        line.startsWith('+++ ') ||
        line.startsWith('new file mode ') ||
        line.startsWith('deleted file mode ') ||
        line.startsWith('rename from ') ||
        line.startsWith('rename to ') ||
        line.startsWith('similarity index ') ||
        line.startsWith('Binary files '))
    ) {
      lines.push({ type: 'meta', content: line });
      continue;
    }

    if (inHunk && line.startsWith('+') && !line.startsWith('+++ ')) {
      additions += 1;
      lines.push({ type: 'add', content: line.slice(1), newLine });
      newLine += 1;
      continue;
    }

    if (inHunk && line.startsWith('-') && !line.startsWith('--- ')) {
      deletions += 1;
      lines.push({ type: 'del', content: line.slice(1), oldLine });
      oldLine += 1;
      continue;
    }

    if (inHunk && line.startsWith('\\ No newline at end of file')) {
      lines.push({ type: 'meta', content: line });
      continue;
    }

    if (inHunk) {
      const content = line.startsWith(' ') ? line.slice(1) : line;
      lines.push({ type: 'context', content, oldLine, newLine });
      oldLine += 1;
      newLine += 1;
      continue;
    }

    lines.push({ type: 'meta', content: line });
  }

  return {
    path: filePath,
    raw: normalized,
    lines,
    additions,
    deletions,
    isBinary,
    truncated
  };
}
