export const GITHUB_REPO_OWNER = 'ZeroVoidNull';
export const GITHUB_REPO_NAME = 'MindFlowy';
export const GITHUB_REPO_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}`;
export const GITHUB_RELEASES_URL = `${GITHUB_REPO_URL}/releases`;
export const GITHUB_RELEASES_API = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;

export interface GitHubReleaseAsset {
  name: string;
  browserDownloadUrl: string;
  size: number;
  contentType?: string;
}

export interface UpdateReleaseInfo {
  version: string;
  tagName: string;
  name: string;
  notes: string;
  publishedAt: string;
  htmlUrl: string;
  asset: GitHubReleaseAsset | null;
  hasUpdate: boolean;
}

export interface UpdateDownloadProgress {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

export type AppUpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface AppUpdateState {
  status: AppUpdateStatus;
  currentVersion: string;
  platform: string;
  arch: string;
  canSelfDownload: boolean;
  latestRelease: UpdateReleaseInfo | null;
  downloadProgress: UpdateDownloadProgress | null;
  downloadedFilePath: string | null;
  lastCheckedAt: string | null;
  error: string | null;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export function normalizeVersionString(raw: string): string {
  return raw.trim().replace(/^v/i, '');
}

export function parseSemver(raw: string): ParsedSemver | null {
  const clean = normalizeVersionString(raw).split('+')[0];
  const match = clean.match(/^(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/);
  if (!match) return null;
  return {
    major: Number.parseInt(match[1], 10),
    minor: Number.parseInt(match[2], 10),
    patch: match[3] ? Number.parseInt(match[3], 10) : 0,
    prerelease: match[4] ? match[4].split('.') : []
  };
}

/**
 * Returns > 0 if a > b, < 0 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    return normalizeVersionString(a).localeCompare(normalizeVersionString(b), undefined, {
      numeric: true,
      sensitivity: 'base'
    });
  }
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;

  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const maxLen = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < maxLen; i++) {
    const ai = aPre[i];
    const bi = bPre[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);
    if (aNum && bNum) {
      const diff = Number.parseInt(ai, 10) - Number.parseInt(bi, 10);
      if (diff !== 0) return diff;
    } else if (aNum !== bNum) {
      return aNum ? -1 : 1;
    } else if (ai !== bi) {
      return ai < bi ? -1 : 1;
    }
  }
  return 0;
}

export function isTrustedGitHubDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host === 'api.github.com' ||
      host === 'objects.githubusercontent.com' ||
      host === 'release-assets.githubusercontent.com' ||
      host.endsWith('.githubusercontent.com')
    );
  } catch {
    return false;
  }
}

function normalizeArchAliases(arch: string): string[] {
  const lower = arch.toLowerCase();
  if (lower === 'arm64' || lower === 'aarch64') return ['arm64', 'aarch64'];
  if (lower === 'x64' || lower === 'x86_64' || lower === 'amd64') {
    return ['x64', 'x86_64', 'amd64'];
  }
  return [lower];
}

function hasOtherArchToken(nameLower: string, targetAliases: string[]): boolean {
  const allArchTokens = ['arm64', 'aarch64', 'x64', 'x86_64', 'amd64', 'ia32', 'armv7l'];
  const matchesTarget = targetAliases.some((tok) => nameLower.includes(tok));
  if (matchesTarget) return false;
  return allArchTokens.some((tok) => nameLower.includes(tok));
}

export function selectReleaseAsset(
  assets: GitHubReleaseAsset[],
  platform: string,
  arch: string
): GitHubReleaseAsset | null {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  const targetAliases = normalizeArchAliases(arch);

  const scored = assets
    .filter((a) => Boolean(a.name && a.browserDownloadUrl))
    .map((asset) => {
      const lower = asset.name.toLowerCase();
      if (lower.endsWith('.blockmap') || lower.endsWith('.yml') || lower.endsWith('.yaml') || lower.endsWith('.sha256') || lower.endsWith('.sig')) {
        return { asset, score: -1000 };
      }

      let score = 0;

      if (platform === 'darwin') {
        if (lower.endsWith('.dmg')) score += 100;
        else if (lower.endsWith('.zip') && (lower.includes('mac') || lower.includes('darwin') || lower.includes('arm64') || lower.includes('x64'))) score += 70;
        else if (lower.endsWith('.pkg')) score += 60;
        else return { asset, score: -500 };
      } else if (platform === 'win32') {
        if (lower.endsWith('.exe') && lower.includes('setup')) score += 100;
        else if (lower.endsWith('.msi')) score += 90;
        else if (lower.endsWith('.exe') && !lower.includes('portable')) score += 80;
        else if (lower.endsWith('.exe') && lower.includes('portable')) score += 60;
        else return { asset, score: -500 };
      } else if (platform === 'linux') {
        if (lower.endsWith('.appimage')) score += 100;
        else if (lower.endsWith('.deb')) score += 80;
        else if (lower.endsWith('.rpm')) score += 70;
        else return { asset, score: -500 };
      } else {
        return { asset, score: -500 };
      }

      if (targetAliases.some((tok) => lower.includes(tok))) {
        score += 40;
      } else if (lower.includes('universal')) {
        score += 25;
      } else if (hasOtherArchToken(lower, targetAliases)) {
        score -= 200;
      }

      return { asset, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored[0]?.asset ?? null;
}

export function parseGitHubRelease(
  raw: unknown,
  currentVersion: string,
  platform: string,
  arch: string
): UpdateReleaseInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const tagName = typeof obj.tag_name === 'string' ? obj.tag_name.trim() : '';
  if (!tagName) return null;

  const version = normalizeVersionString(tagName);
  const name =
    typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : `MindFlowy v${version}`;
  const notes = typeof obj.body === 'string' ? obj.body.trim() : '';
  const publishedAt =
    typeof obj.published_at === 'string' ? obj.published_at : new Date().toISOString();
  const htmlUrl =
    typeof obj.html_url === 'string' && isTrustedGitHubDownloadUrl(obj.html_url)
      ? obj.html_url
      : `${GITHUB_RELEASES_URL}/tag/${encodeURIComponent(tagName)}`;

  const rawAssets = Array.isArray(obj.assets) ? obj.assets : [];
  const assets: GitHubReleaseAsset[] = rawAssets
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      name: typeof item.name === 'string' ? item.name : '',
      browserDownloadUrl:
        typeof item.browser_download_url === 'string' ? item.browser_download_url : '',
      size: typeof item.size === 'number' && Number.isFinite(item.size) ? item.size : 0,
      contentType: typeof item.content_type === 'string' ? item.content_type : undefined
    }))
    .filter((a) => Boolean(a.name) && isTrustedGitHubDownloadUrl(a.browserDownloadUrl));

  const asset = selectReleaseAsset(assets, platform, arch);
  const hasUpdate = compareSemver(version, currentVersion) > 0;

  return {
    version,
    tagName,
    name,
    notes,
    publishedAt,
    htmlUrl,
    asset,
    hasUpdate
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
