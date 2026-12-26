export interface GitSyncStatus {
  isRepo: boolean;
  gitAvailable: boolean;
  branch: string;
  remoteUrl: string;
  ahead: number;
  behind: number;
  staged: string[];
  modified: string[];
  untracked: string[];
  clean: boolean;
}

export interface GitCommitEntry {
  hash: string;
  shortHash: string;
  author: string;
  date: string;
  message: string;
}

export interface GitSyncResult {
  ok: boolean;
  message: string;
  status?: GitSyncStatus;
  error?: string;
}

const SAFE_GIT_REF_RE = /^[a-zA-Z0-9._/-]{1,120}$/;

export function validateGitCommitMessage(rawMessage: string): string {
  const trimmed = (rawMessage || '').trim();
  if (!trimmed) {
    throw new Error('Commit message cannot be empty');
  }
  if (trimmed.includes('\0')) {
    throw new Error('Commit message contains invalid characters');
  }
  return trimmed.slice(0, 500);
}

export function validateGitRefName(rawRef: string, label: 'remote' | 'branch'): string {
  const trimmed = (rawRef || '').trim();
  if (
    !trimmed ||
    trimmed.startsWith('-') ||
    trimmed.includes('..') ||
    trimmed.includes('//') ||
    trimmed.endsWith('/') ||
    trimmed.endsWith('.lock') ||
    !SAFE_GIT_REF_RE.test(trimmed)
  ) {
    throw new Error(`Invalid Git ${label} name: ${rawRef}`);
  }
  return trimmed;
}

/**
 * Parses `git status --porcelain=v1 -b` output into structured branch, ahead/behind, and file lists.
 */
export function parseGitPorcelainStatus(stdout: string): Omit<
  GitSyncStatus,
  'isRepo' | 'gitAvailable' | 'remoteUrl'
> {
  let branch = '';
  let ahead = 0;
  let behind = 0;
  const staged: string[] = [];
  const modified: string[] = [];
  const untracked: string[] = [];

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
      branch = (dotsIdx >= 0 ? withoutBracket.slice(0, dotsIdx) : withoutBracket).trim();
      continue;
    }

    if (line.length < 3) continue;
    const x = line[0];
    const y = line[1];
    const filePath = line.slice(3).trim();
    if (!filePath) continue;

    if (x === '?' && y === '?') {
      untracked.push(filePath);
      continue;
    }
    if (x !== ' ' && x !== '?') {
      staged.push(filePath);
    }
    if (y !== ' ' && y !== '?') {
      modified.push(filePath);
    }
  }

  return {
    branch: branch || 'HEAD',
    ahead,
    behind,
    staged,
    modified,
    untracked,
    clean: staged.length === 0 && modified.length === 0 && untracked.length === 0
  };
}

/**
 * Parses `git log --format=%H%x1f%h%x1f%an%x1f%aI%x1f%s%x1e` output into structured commit entries.
 */
export function parseGitLogOutput(stdout: string): GitCommitEntry[] {
  if (!stdout || !stdout.trim()) return [];
  const records = stdout.split('\x1e');
  const commits: GitCommitEntry[] = [];
  for (const raw of records) {
    const cleaned = raw.replace(/^[\r\n]+|[\r\n]+$/g, '');
    if (!cleaned) continue;
    const [hash = '', shortHash = '', author = '', date = '', ...msgParts] = cleaned.split('\x1f');
    if (!hash) continue;
    commits.push({
      hash: hash.trim(),
      shortHash: shortHash.trim() || hash.trim().slice(0, 7),
      author: author.trim(),
      date: date.trim(),
      message: msgParts.join('\x1f').trim()
    });
  }
  return commits;
}
