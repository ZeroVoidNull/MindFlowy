import { createHash, randomBytes } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface MindmapFileMeta {
  name: string;
  path: string;
  relPath: string;
  kind: 'file' | 'directory';
  ext?: string;
  size: number;
  updatedAt: string;
}

export interface ShareRecordMeta {
  id: string;
  title: string;
  createdAt: string;
  expiresAt?: string;
  hasPassword: boolean;
}

interface StoredShareRecord extends ShareRecordMeta {
  passwordHash?: string;
}

const ALLOWED_EXTS = ['.mm', '.xmind', '.opml', '.md', '.mmap', '.mmd', '.mfenc'];

export class InvalidPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidPathError';
  }
}

export async function ensureDataDirs(dataDir: string): Promise<void> {
  await mkdir(path.join(dataDir, 'mindmaps'), { recursive: true });
  await mkdir(path.join(dataDir, 'markers'), { recursive: true });
  await mkdir(path.join(dataDir, 'plugins'), { recursive: true });
  await mkdir(path.join(dataDir, 'shares'), { recursive: true });
}

export function sanitizeRelativeSegments(rawName: string): string[] {
  const decoded = decodeURIComponent(rawName).trim().replace(/\\/g, '/');
  if (!decoded || decoded.includes('\0') || decoded.startsWith('/') || decoded.endsWith('/')) {
    throw new InvalidPathError('非法文件路径');
  }
  const segments = decoded.split('/').map((s) => s.trim());
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..' || seg.includes('..') || seg.startsWith('.')) {
      throw new InvalidPathError('非法文件名或越权路径');
    }
  }
  return segments;
}

export function resolveSafeMindmapPath(
  dataDir: string,
  rawName: string,
  opts: { allowDirectory?: boolean } = {}
): string {
  const segments = sanitizeRelativeSegments(rawName);
  const leaf = segments[segments.length - 1];
  const lower = leaf.toLowerCase();

  if (!opts.allowDirectory && !ALLOWED_EXTS.some((ext) => lower.endsWith(ext))) {
    throw new InvalidPathError('不支持的文件后缀');
  }

  const baseDir = path.resolve(dataDir, 'mindmaps');
  const resolved = path.resolve(baseDir, ...segments);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new InvalidPathError('路径越权被拒绝');
  }
  return resolved;
}

export async function listWorkspaceEntries(dataDir: string): Promise<MindmapFileMeta[]> {
  await ensureDataDirs(dataDir);
  const baseDir = path.resolve(dataDir, 'mindmaps');
  const results: MindmapFileMeta[] = [];

  async function walk(curDir: string, relPrefix: string): Promise<void> {
    const entries = await readdir(curDir, { withFileTypes: true });
    for (const ent of entries) {
      if (ent.name.startsWith('.')) continue;
      const absPath = path.join(curDir, ent.name);
      const relPath = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;

      if (ent.isDirectory()) {
        const st = await stat(absPath);
        results.push({
          name: ent.name,
          path: relPath,
          relPath,
          kind: 'directory',
          size: 0,
          updatedAt: st.mtime.toISOString()
        });
        await walk(absPath, relPath);
      } else if (ent.isFile()) {
        const lower = ent.name.toLowerCase();
        const ext = ALLOWED_EXTS.find((e) => lower.endsWith(e));
        if (!ext) continue;
        const st = await stat(absPath);
        results.push({
          name: relPath,
          path: relPath,
          relPath,
          kind: 'file',
          ext,
          size: st.size,
          updatedAt: st.mtime.toISOString()
        });
      }
    }
  }

  await walk(baseDir, '');
  return results.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export async function listMindmapFiles(dataDir: string): Promise<MindmapFileMeta[]> {
  const all = await listWorkspaceEntries(dataDir);
  return all.filter((e) => e.kind === 'file');
}

export async function readMindmapFile(dataDir: string, name: string): Promise<Buffer> {
  const target = resolveSafeMindmapPath(dataDir, name);
  return readFile(target);
}

export async function writeMindmapFile(dataDir: string, name: string, data: Buffer): Promise<void> {
  await ensureDataDirs(dataDir);
  const target = resolveSafeMindmapPath(dataDir, name);
  await mkdir(path.dirname(target), { recursive: true });
  const tmp = `${target}.${Date.now()}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, target);
}

export async function createMindmapFolder(dataDir: string, folderRelPath: string): Promise<void> {
  await ensureDataDirs(dataDir);
  const target = resolveSafeMindmapPath(dataDir, folderRelPath, { allowDirectory: true });
  await mkdir(target, { recursive: true });
}

export async function renameMindmapEntry(
  dataDir: string,
  oldRelPath: string,
  newNameOrRelPath: string
): Promise<{ newPath: string; newName: string }> {
  await ensureDataDirs(dataDir);
  const oldTarget = resolveSafeMindmapPath(dataDir, oldRelPath, { allowDirectory: true });
  const st = await stat(oldTarget);
  const isDir = st.isDirectory();

  const oldSegments = sanitizeRelativeSegments(oldRelPath);
  const parentRel = oldSegments.slice(0, -1).join('/');
  let candidateRel = newNameOrRelPath.trim().replace(/\\/g, '/');
  if (!candidateRel.includes('/') && parentRel) {
    candidateRel = `${parentRel}/${candidateRel}`;
  }
  if (!isDir) {
    const oldExt = path.extname(oldTarget);
    const hasAllowedExt = ALLOWED_EXTS.some((e) => candidateRel.toLowerCase().endsWith(e));
    if (!hasAllowedExt && oldExt) {
      candidateRel = `${candidateRel}${oldExt}`;
    }
  }

  const newTarget = resolveSafeMindmapPath(dataDir, candidateRel, { allowDirectory: isDir });
  await mkdir(path.dirname(newTarget), { recursive: true });
  await rename(oldTarget, newTarget);
  const baseDir = path.resolve(dataDir, 'mindmaps');
  const newRel = path.relative(baseDir, newTarget).replace(/\\/g, '/');
  return {
    newPath: newRel,
    newName: path.basename(newTarget)
  };
}

export async function duplicateMindmapFile(
  dataDir: string,
  srcRelPath: string
): Promise<{ newPath: string; newName: string }> {
  await ensureDataDirs(dataDir);
  const srcTarget = resolveSafeMindmapPath(dataDir, srcRelPath);
  const ext = path.extname(srcTarget);
  const baseName = path.basename(srcTarget, ext);
  const dir = path.dirname(srcTarget);

  let copyTarget = path.join(dir, `${baseName} 副本${ext}`);
  let idx = 2;
  while (true) {
    try {
      await stat(copyTarget);
      copyTarget = path.join(dir, `${baseName} 副本 ${idx}${ext}`);
      idx += 1;
    } catch {
      break;
    }
  }

  await copyFile(srcTarget, copyTarget);
  const baseDir = path.resolve(dataDir, 'mindmaps');
  const newRel = path.relative(baseDir, copyTarget).replace(/\\/g, '/');
  return {
    newPath: newRel,
    newName: path.basename(copyTarget)
  };
}

export async function deleteMindmapFile(dataDir: string, name: string): Promise<void> {
  const target = resolveSafeMindmapPath(dataDir, name, { allowDirectory: true });
  await stat(target); // Ensure exists so ENOENT is thrown if missing
  await rm(target, { recursive: true, force: false });
}

export async function readMarkersLibrary(dataDir: string): Promise<string | null> {
  try {
    return await readFile(path.join(dataDir, 'markers', 'library.json'), 'utf8');
  } catch {
    return null;
  }
}

export async function writeMarkersLibrary(dataDir: string, jsonText: string): Promise<void> {
  await ensureDataDirs(dataDir);
  const target = path.join(dataDir, 'markers', 'library.json');
  const tmp = `${target}.tmp`;
  await writeFile(tmp, jsonText, 'utf8');
  await rename(tmp, target);
}

export async function listServerPlugins(
  dataDir: string
): Promise<Array<{ id: string; manifestJson: string; entryCode?: string }>> {
  await ensureDataDirs(dataDir);
  const dir = path.join(dataDir, 'plugins');
  const out: Array<{ id: string; manifestJson: string; entryCode?: string }> = [];

  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const pDir = path.join(dir, ent.name);
      try {
        const manifestJson = await readFile(path.join(pDir, 'manifest.json'), 'utf8');
        const parsed = JSON.parse(manifestJson) as { id?: string; entry?: string };
        let entryCode: string | undefined;
        if (parsed.entry) {
          const entryPath = path.resolve(pDir, parsed.entry);
          if (entryPath.startsWith(pDir + path.sep)) {
            entryCode = await readFile(entryPath, 'utf8');
          }
        }
        out.push({ id: parsed.id || ent.name, manifestJson, entryCode });
      } catch {
        // Ignore broken plugin directory
      }
    }
  } catch {
    // ignore
  }

  return out;
}

function hashSharePassword(password: string): string {
  return createHash('sha256').update(`mf-share:${password}`).digest('hex');
}

function isSafeShareId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{6,32}$/.test(id);
}

async function readSharesIndex(dataDir: string): Promise<StoredShareRecord[]> {
  await ensureDataDirs(dataDir);
  try {
    const raw = await readFile(path.join(dataDir, 'shares', 'index.json'), 'utf8');
    const arr = JSON.parse(raw) as StoredShareRecord[];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

async function writeSharesIndex(dataDir: string, records: StoredShareRecord[]): Promise<void> {
  await ensureDataDirs(dataDir);
  const target = path.join(dataDir, 'shares', 'index.json');
  const tmp = `${target}.tmp`;
  await writeFile(tmp, JSON.stringify(records, null, 2), 'utf8');
  await rename(tmp, target);
}

export async function createShareRecord(
  dataDir: string,
  payload: { title: string; htmlContent: string; password?: string; expiresInDays?: number }
): Promise<ShareRecordMeta> {
  await ensureDataDirs(dataDir);
  const id = randomBytes(6).toString('base64url');
  const now = new Date();
  const expiresAt =
    payload.expiresInDays && payload.expiresInDays > 0
      ? new Date(now.getTime() + payload.expiresInDays * 86_400_000).toISOString()
      : undefined;
  const cleanPwd = payload.password?.trim();
  const record: StoredShareRecord = {
    id,
    title: payload.title.trim() || 'MindFlowy Share',
    createdAt: now.toISOString(),
    ...(expiresAt ? { expiresAt } : {}),
    hasPassword: Boolean(cleanPwd),
    ...(cleanPwd ? { passwordHash: hashSharePassword(cleanPwd) } : {})
  };

  await writeFile(path.join(dataDir, 'shares', `${id}.html`), payload.htmlContent, 'utf8');
  const existing = await readSharesIndex(dataDir);
  existing.unshift(record);
  await writeSharesIndex(dataDir, existing);

  return {
    id: record.id,
    title: record.title,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    hasPassword: record.hasPassword
  };
}

export async function listShareRecords(dataDir: string): Promise<ShareRecordMeta[]> {
  const all = await readSharesIndex(dataDir);
  return all.map(({ id, title, createdAt, expiresAt, hasPassword }) => ({
    id,
    title,
    createdAt,
    expiresAt,
    hasPassword
  }));
}

export async function resolvePublicShare(
  dataDir: string,
  id: string,
  providedPassword?: string
): Promise<
  | { status: 'ok'; html: string; meta: ShareRecordMeta }
  | { status: 'not_found' }
  | { status: 'expired' }
  | { status: 'password_required'; title: string }
> {
  if (!isSafeShareId(id)) return { status: 'not_found' };
  const all = await readSharesIndex(dataDir);
  const rec = all.find((r) => r.id === id);
  if (!rec) return { status: 'not_found' };
  if (rec.expiresAt && new Date(rec.expiresAt).getTime() < Date.now()) {
    return { status: 'expired' };
  }
  if (rec.hasPassword && rec.passwordHash) {
    if (!providedPassword || hashSharePassword(providedPassword.trim()) !== rec.passwordHash) {
      return { status: 'password_required', title: rec.title };
    }
  }
  try {
    const html = await readFile(path.join(dataDir, 'shares', `${id}.html`), 'utf8');
    return {
      status: 'ok',
      html,
      meta: {
        id: rec.id,
        title: rec.title,
        createdAt: rec.createdAt,
        expiresAt: rec.expiresAt,
        hasPassword: rec.hasPassword
      }
    };
  } catch {
    return { status: 'not_found' };
  }
}

export async function deleteShareRecord(dataDir: string, id: string): Promise<boolean> {
  if (!isSafeShareId(id)) return false;
  const all = await readSharesIndex(dataDir);
  const next = all.filter((r) => r.id !== id);
  if (next.length === all.length) return false;
  await writeSharesIndex(dataDir, next);
  try {
    await rm(path.join(dataDir, 'shares', `${id}.html`), { force: true });
  } catch {
    // ignore
  }
  return true;
}
