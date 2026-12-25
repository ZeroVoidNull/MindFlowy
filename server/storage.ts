import { createHash, randomBytes } from 'node:crypto';
import { copyFile, cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface MindmapFileMeta {
  name: string;
  path: string;
  relPath: string;
  kind: 'file' | 'directory';
  ext?: string;
  size: number;
  updatedAt: string;
  etag?: string;
}

export interface ShareRecordMeta {
  id: string;
  title: string;
  createdAt: string;
  updatedAt?: string;
  expiresAt?: string;
  hasPassword: boolean;
  ownerUserId?: string;
  sourcePath?: string;
  sourceSpaceId?: string;
}

interface StoredShareRecord extends ShareRecordMeta {
  passwordHash?: string;
}

export interface UserTemplateMeta {
  name: string;
  title: string;
  size: number;
  updatedAt: string;
  etag: string;
}

export interface StoredServerSnapshotMeta {
  id: string;
  filePath: string;
  docTitle: string;
  createdAt: string;
  topicCount: number;
  size: number;
  source?: 'manual' | 'auto';
}

export interface ServerTrashEntryMeta {
  id: string;
  originalRelPath: string;
  name: string;
  kind: 'file' | 'directory';
  size: number;
  deletedAt: string;
}

const ALLOWED_EXTS = ['.mm', '.xmind', '.opml', '.canvas', '.md', '.mmap', '.mmd', '.mfenc'];
const SAFE_SPACE_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
const SAFE_SNAPSHOT_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
const SAFE_TRASH_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
const TRASH_DIR_NAME = '.trash';
const MAX_SNAPSHOTS_PER_SPACE = 100;

export class InvalidPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidPathError';
  }
}

export class ConflictError extends Error {
  readonly code = 'ETAG_CONFLICT';
  readonly serverEtag: string;
  readonly serverUpdatedAt: string;

  constructor(message: string, serverEtag: string, serverUpdatedAt: string) {
    super(message);
    this.name = 'ConflictError';
    this.serverEtag = serverEtag;
    this.serverUpdatedAt = serverUpdatedAt;
  }
}

export class QuotaExceededError extends Error {
  readonly status = 413;
  readonly code = 'QUOTA_EXCEEDED';
  readonly quotaBytes: number;
  readonly usedBytes: number;

  constructor(message: string, quotaBytes: number, usedBytes: number) {
    super(message);
    this.name = 'QuotaExceededError';
    this.quotaBytes = quotaBytes;
    this.usedBytes = usedBytes;
  }
}

export function computeBufferEtag(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

export function normalizeIfMatchEtag(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  let clean = raw.trim();
  if (!clean) return undefined;
  if (clean.startsWith('W/') || clean.startsWith('w/')) {
    clean = clean.slice(2).trim();
  }
  if (clean.startsWith('"') && clean.endsWith('"') && clean.length >= 2) {
    clean = clean.slice(1, -1).trim();
  }
  return clean || undefined;
}

export function resolveSpaceRoot(dataDir: string, spaceId?: string): string {
  const base = path.resolve(dataDir);
  if (!spaceId) return base;
  if (!SAFE_SPACE_ID_RE.test(spaceId)) {
    throw new InvalidPathError('非法的用户空间标识');
  }
  const spacesRoot = path.resolve(base, 'spaces');
  const resolved = path.resolve(spacesRoot, spaceId);
  if (!resolved.startsWith(spacesRoot + path.sep)) {
    throw new InvalidPathError('空间路径越权被拒绝');
  }
  return resolved;
}

async function atomicWriteBuffer(target: string, data: Buffer | string): Promise<void> {
  await mkdir(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`;
  if (typeof data === 'string') {
    await writeFile(tmp, data, 'utf8');
  } else {
    await writeFile(tmp, data);
  }
  await rename(tmp, target);
}

export async function ensureDataDirs(dataDir: string, spaceId?: string): Promise<void> {
  await mkdir(path.join(dataDir, 'plugins'), { recursive: true });
  await mkdir(path.join(dataDir, 'shares'), { recursive: true });
  await mkdir(path.join(dataDir, 'auth'), { recursive: true });

  const spaceRoot = resolveSpaceRoot(dataDir, spaceId);
  await mkdir(path.join(spaceRoot, 'mindmaps'), { recursive: true });
  await mkdir(path.join(spaceRoot, 'markers'), { recursive: true });
  await mkdir(path.join(spaceRoot, 'themes'), { recursive: true });
  await mkdir(path.join(spaceRoot, 'templates'), { recursive: true });
  await mkdir(path.join(spaceRoot, 'history'), { recursive: true });
  await mkdir(path.join(spaceRoot, TRASH_DIR_NAME), { recursive: true });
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
  opts: { allowDirectory?: boolean; spaceId?: string } = {}
): string {
  const segments = sanitizeRelativeSegments(rawName);
  const leaf = segments[segments.length - 1];
  const lower = leaf.toLowerCase();

  if (!opts.allowDirectory && !ALLOWED_EXTS.some((ext) => lower.endsWith(ext))) {
    throw new InvalidPathError('不支持的文件后缀');
  }

  const spaceRoot = resolveSpaceRoot(dataDir, opts.spaceId);
  const baseDir = path.resolve(spaceRoot, 'mindmaps');
  const resolved = path.resolve(baseDir, ...segments);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new InvalidPathError('路径越权被拒绝');
  }
  return resolved;
}

export async function listWorkspaceEntries(
  dataDir: string,
  spaceId?: string
): Promise<MindmapFileMeta[]> {
  await ensureDataDirs(dataDir, spaceId);
  const baseDir = path.resolve(resolveSpaceRoot(dataDir, spaceId), 'mindmaps');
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
        const [st, buf] = await Promise.all([stat(absPath), readFile(absPath)]);
        results.push({
          name: relPath,
          path: relPath,
          relPath,
          kind: 'file',
          ext,
          size: st.size,
          updatedAt: st.mtime.toISOString(),
          etag: computeBufferEtag(buf)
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

export async function listMindmapFiles(
  dataDir: string,
  spaceId?: string
): Promise<MindmapFileMeta[]> {
  const all = await listWorkspaceEntries(dataDir, spaceId);
  return all.filter((e) => e.kind === 'file');
}

export async function readMindmapFile(
  dataDir: string,
  name: string,
  spaceId?: string
): Promise<Buffer> {
  const target = resolveSafeMindmapPath(dataDir, name, { spaceId });
  return readFile(target);
}

export async function readMindmapFileWithMeta(
  dataDir: string,
  name: string,
  spaceId?: string
): Promise<{ data: Buffer; etag: string; updatedAt: string; size: number }> {
  const target = resolveSafeMindmapPath(dataDir, name, { spaceId });
  const [data, st] = await Promise.all([readFile(target), stat(target)]);
  return {
    data,
    etag: computeBufferEtag(data),
    updatedAt: st.mtime.toISOString(),
    size: st.size
  };
}

export async function writeMindmapFile(
  dataDir: string,
  name: string,
  data: Buffer,
  opts: { spaceId?: string; expectedEtag?: string; ifNoneMatchStar?: boolean } = {}
): Promise<{ etag: string; updatedAt: string; size: number }> {
  await ensureDataDirs(dataDir, opts.spaceId);
  const target = resolveSafeMindmapPath(dataDir, name, { spaceId: opts.spaceId });

  const normalizedExpected = normalizeIfMatchEtag(opts.expectedEtag);
  if (opts.ifNoneMatchStar || (normalizedExpected && normalizedExpected !== '*')) {
    let existingBuf: Buffer | null = null;
    let existingUpdatedAt = '';
    try {
      const [buf, st] = await Promise.all([readFile(target), stat(target)]);
      existingBuf = buf;
      existingUpdatedAt = st.mtime.toISOString();
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw err;
      }
    }

    if (existingBuf) {
      const curEtag = computeBufferEtag(existingBuf);
      if (opts.ifNoneMatchStar || (normalizedExpected && curEtag !== normalizedExpected)) {
        throw new ConflictError(
          '文件已被其他设备或会话修改，请刷新或解决冲突',
          curEtag,
          existingUpdatedAt
        );
      }
    }
  }

  await atomicWriteBuffer(target, data);
  const st = await stat(target);
  return {
    etag: computeBufferEtag(data),
    updatedAt: st.mtime.toISOString(),
    size: st.size
  };
}

export async function createMindmapFolder(
  dataDir: string,
  folderRelPath: string,
  spaceId?: string
): Promise<void> {
  await ensureDataDirs(dataDir, spaceId);
  const target = resolveSafeMindmapPath(dataDir, folderRelPath, {
    allowDirectory: true,
    spaceId
  });
  await mkdir(target, { recursive: true });
}

export async function renameMindmapEntry(
  dataDir: string,
  oldRelPath: string,
  newNameOrRelPath: string,
  spaceId?: string
): Promise<{ newPath: string; newName: string }> {
  await ensureDataDirs(dataDir, spaceId);
  const oldTarget = resolveSafeMindmapPath(dataDir, oldRelPath, {
    allowDirectory: true,
    spaceId
  });
  const st = await stat(oldTarget);
  const isDir = st.isDirectory();

  const oldSegments = sanitizeRelativeSegments(oldRelPath);
  const parentRel = oldSegments.slice(0, -1).join('/');
  let candidateRel = newNameOrRelPath.trim().replace(/\\/g, '/');
  if (candidateRel.startsWith('/')) {
    candidateRel = candidateRel.replace(/^\/+/, '');
  } else if (!candidateRel.includes('/') && parentRel) {
    candidateRel = `${parentRel}/${candidateRel}`;
  }
  if (!isDir) {
    const oldExt = path.extname(oldTarget);
    const hasAllowedExt = ALLOWED_EXTS.some((e) => candidateRel.toLowerCase().endsWith(e));
    if (!hasAllowedExt && oldExt) {
      candidateRel = `${candidateRel}${oldExt}`;
    }
  }

  const newTarget = resolveSafeMindmapPath(dataDir, candidateRel, {
    allowDirectory: isDir,
    spaceId
  });
  if (isDir && newTarget.startsWith(oldTarget + path.sep)) {
    throw new InvalidPathError('不能将文件夹移动到自身子目录');
  }
  if (newTarget !== oldTarget) {
    try {
      await stat(newTarget);
      throw new InvalidPathError('目标路径已存在同名文件或目录');
    } catch (err) {
      if (err instanceof InvalidPathError) throw err;
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err;
    }
    await mkdir(path.dirname(newTarget), { recursive: true });
    await rename(oldTarget, newTarget);
  }
  const baseDir = path.resolve(resolveSpaceRoot(dataDir, spaceId), 'mindmaps');
  const newRel = path.relative(baseDir, newTarget).replace(/\\/g, '/');
  return {
    newPath: newRel,
    newName: path.basename(newTarget)
  };
}

export async function duplicateMindmapFile(
  dataDir: string,
  srcRelPath: string,
  spaceId?: string
): Promise<{ newPath: string; newName: string }> {
  await ensureDataDirs(dataDir, spaceId);
  const srcTarget = resolveSafeMindmapPath(dataDir, srcRelPath, { spaceId });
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
  const baseDir = path.resolve(resolveSpaceRoot(dataDir, spaceId), 'mindmaps');
  const newRel = path.relative(baseDir, copyTarget).replace(/\\/g, '/');
  return {
    newPath: newRel,
    newName: path.basename(copyTarget)
  };
}

async function computeEntrySize(absPath: string): Promise<number> {
  try {
    const st = await stat(absPath);
    if (!st.isDirectory()) return st.size;
    let total = 0;
    const entries = await readdir(absPath, { withFileTypes: true });
    for (const ent of entries) {
      total += await computeEntrySize(path.join(absPath, ent.name));
    }
    return total;
  } catch {
    return 0;
  }
}

async function moveEntrySafely(src: string, dest: string): Promise<void> {
  await mkdir(path.dirname(dest), { recursive: true });
  try {
    await rename(src, dest);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'EXDEV') throw err;
    await cp(src, dest, { recursive: true });
    await rm(src, { recursive: true, force: true });
  }
}

function formatRestoreTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function resolveSafeTrashItemDir(dataDir: string, rawId: string, spaceId?: string): string {
  let id: string;
  try {
    id = decodeURIComponent(rawId).trim();
  } catch {
    throw new InvalidPathError('非法的回收站条目标识');
  }
  if (!id || !SAFE_TRASH_ID_RE.test(id)) {
    throw new InvalidPathError('非法的回收站条目标识');
  }
  const spaceRoot = resolveSpaceRoot(dataDir, spaceId);
  const trashRoot = path.resolve(spaceRoot, TRASH_DIR_NAME);
  const resolved = path.resolve(trashRoot, id);
  if (!resolved.startsWith(trashRoot + path.sep)) {
    throw new InvalidPathError('回收站路径越权被拒绝');
  }
  return resolved;
}

export async function deleteMindmapEntry(
  dataDir: string,
  name: string,
  spaceId?: string
): Promise<ServerTrashEntryMeta> {
  await ensureDataDirs(dataDir, spaceId);
  const target = resolveSafeMindmapPath(dataDir, name, { allowDirectory: true, spaceId });
  const st = await stat(target); // Ensure exists so ENOENT is thrown if missing

  const spaceRoot = resolveSpaceRoot(dataDir, spaceId);
  const baseDir = path.resolve(spaceRoot, 'mindmaps');
  const originalRelPath = path.relative(baseDir, target).replace(/\\/g, '/');
  sanitizeRelativeSegments(originalRelPath);

  const kind: 'file' | 'directory' = st.isDirectory() ? 'directory' : 'file';
  const size = await computeEntrySize(target);
  const id = `tr_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;
  const itemDir = resolveSafeTrashItemDir(dataDir, id, spaceId);
  const payloadPath = path.join(itemDir, 'payload');
  const metaPath = path.join(itemDir, 'meta.json');

  const meta: ServerTrashEntryMeta = {
    id,
    originalRelPath,
    name: path.basename(target),
    kind,
    size,
    deletedAt: new Date().toISOString()
  };

  await mkdir(itemDir, { recursive: true });
  await moveEntrySafely(target, payloadPath);
  await atomicWriteBuffer(metaPath, JSON.stringify(meta, null, 2));
  return meta;
}

export async function deleteMindmapFile(
  dataDir: string,
  name: string,
  spaceId?: string
): Promise<void> {
  await deleteMindmapEntry(dataDir, name, spaceId);
}

export async function listTrashEntries(
  dataDir: string,
  spaceId?: string
): Promise<ServerTrashEntryMeta[]> {
  await ensureDataDirs(dataDir, spaceId);
  const trashRoot = path.resolve(resolveSpaceRoot(dataDir, spaceId), TRASH_DIR_NAME);
  let entries;
  try {
    entries = await readdir(trashRoot, { withFileTypes: true });
  } catch {
    return [];
  }

  const results: ServerTrashEntryMeta[] = [];
  for (const ent of entries) {
    if (!ent.isDirectory() || !SAFE_TRASH_ID_RE.test(ent.name)) continue;
    const itemDir = path.resolve(trashRoot, ent.name);
    if (!itemDir.startsWith(trashRoot + path.sep)) continue;
    try {
      const [metaRaw] = await Promise.all([
        readFile(path.join(itemDir, 'meta.json'), 'utf8'),
        stat(path.join(itemDir, 'payload'))
      ]);
      const parsed = JSON.parse(metaRaw) as Partial<ServerTrashEntryMeta>;
      if (!parsed.originalRelPath || !parsed.name) continue;
      results.push({
        id: ent.name,
        originalRelPath: parsed.originalRelPath,
        name: parsed.name,
        kind: parsed.kind === 'directory' ? 'directory' : 'file',
        size: typeof parsed.size === 'number' && Number.isFinite(parsed.size) ? parsed.size : 0,
        deletedAt: typeof parsed.deletedAt === 'string' ? parsed.deletedAt : new Date(0).toISOString()
      });
    } catch {
      // skip incomplete or malformed trash entry
    }
  }

  return results.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

export async function readTrashEntryMeta(
  dataDir: string,
  id: string,
  spaceId?: string
): Promise<ServerTrashEntryMeta | null> {
  const itemDir = resolveSafeTrashItemDir(dataDir, id, spaceId);
  try {
    const [metaRaw] = await Promise.all([
      readFile(path.join(itemDir, 'meta.json'), 'utf8'),
      stat(path.join(itemDir, 'payload'))
    ]);
    const parsed = JSON.parse(metaRaw) as Partial<ServerTrashEntryMeta>;
    if (!parsed.originalRelPath || !parsed.name) return null;
    return {
      id: path.basename(itemDir),
      originalRelPath: parsed.originalRelPath,
      name: parsed.name,
      kind: parsed.kind === 'directory' ? 'directory' : 'file',
      size: typeof parsed.size === 'number' && Number.isFinite(parsed.size) ? parsed.size : 0,
      deletedAt: typeof parsed.deletedAt === 'string' ? parsed.deletedAt : new Date(0).toISOString()
    };
  } catch {
    return null;
  }
}

export async function restoreTrashEntry(
  dataDir: string,
  id: string,
  spaceId?: string
): Promise<{ restoredPath: string; renamed: boolean; entry: ServerTrashEntryMeta }> {
  await ensureDataDirs(dataDir, spaceId);
  const itemDir = resolveSafeTrashItemDir(dataDir, id, spaceId);
  const metaPath = path.join(itemDir, 'meta.json');
  const payloadPath = path.join(itemDir, 'payload');

  const [metaRaw] = await Promise.all([readFile(metaPath, 'utf8'), stat(payloadPath)]);
  const parsed = JSON.parse(metaRaw) as Partial<ServerTrashEntryMeta>;
  if (!parsed.originalRelPath || !parsed.name) {
    throw new InvalidPathError('回收站元数据已损坏');
  }

  const kind: 'file' | 'directory' = parsed.kind === 'directory' ? 'directory' : 'file';
  let destAbs = resolveSafeMindmapPath(dataDir, parsed.originalRelPath, {
    allowDirectory: kind === 'directory',
    spaceId
  });

  let renamed = false;
  const pathExists = async (p: string): Promise<boolean> => {
    try {
      await stat(p);
      return true;
    } catch {
      return false;
    }
  };

  if (await pathExists(destAbs)) {
    renamed = true;
    const stamp = formatRestoreTimestamp();
    const baseDir = path.resolve(resolveSpaceRoot(dataDir, spaceId), 'mindmaps');
    const relDir = path.relative(baseDir, path.dirname(destAbs)).replace(/\\/g, '/');
    const origBase = path.basename(destAbs);
    const ext = kind === 'directory' ? '' : path.extname(origBase);
    const stem = ext ? origBase.slice(0, -ext.length) : origBase;

    let candidateName = `${stem}-restored-${stamp}${ext}`;
    let candidateRel = relDir ? `${relDir}/${candidateName}` : candidateName;
    let candidateAbs = resolveSafeMindmapPath(dataDir, candidateRel, {
      allowDirectory: kind === 'directory',
      spaceId
    });
    let counter = 2;
    while (await pathExists(candidateAbs)) {
      candidateName = `${stem}-restored-${stamp}-${counter}${ext}`;
      candidateRel = relDir ? `${relDir}/${candidateName}` : candidateName;
      candidateAbs = resolveSafeMindmapPath(dataDir, candidateRel, {
        allowDirectory: kind === 'directory',
        spaceId
      });
      counter += 1;
    }
    destAbs = candidateAbs;
  }

  await moveEntrySafely(payloadPath, destAbs);
  await rm(itemDir, { recursive: true, force: true });

  const baseDir = path.resolve(resolveSpaceRoot(dataDir, spaceId), 'mindmaps');
  const restoredPath = path.relative(baseDir, destAbs).replace(/\\/g, '/');
  return {
    restoredPath,
    renamed,
    entry: {
      id: path.basename(itemDir),
      originalRelPath: parsed.originalRelPath,
      name: parsed.name,
      kind,
      size: typeof parsed.size === 'number' && Number.isFinite(parsed.size) ? parsed.size : 0,
      deletedAt: typeof parsed.deletedAt === 'string' ? parsed.deletedAt : new Date(0).toISOString()
    }
  };
}

export async function permanentlyDeleteTrashEntry(
  dataDir: string,
  id: string,
  spaceId?: string
): Promise<{ deleted: boolean; entry?: ServerTrashEntryMeta }> {
  await ensureDataDirs(dataDir, spaceId);
  const itemDir = resolveSafeTrashItemDir(dataDir, id, spaceId);
  let meta: ServerTrashEntryMeta | undefined;
  try {
    await stat(itemDir);
    meta = (await readTrashEntryMeta(dataDir, id, spaceId)) || undefined;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return { deleted: false };
    }
    throw err;
  }
  await rm(itemDir, { recursive: true, force: true });
  return { deleted: true, entry: meta };
}

export async function emptyTrash(dataDir: string, spaceId?: string): Promise<number> {
  await ensureDataDirs(dataDir, spaceId);
  const trashRoot = path.resolve(resolveSpaceRoot(dataDir, spaceId), TRASH_DIR_NAME);
  let entries;
  try {
    entries = await readdir(trashRoot, { withFileTypes: true });
  } catch {
    return 0;
  }
  let deletedCount = 0;
  for (const ent of entries) {
    if (!SAFE_TRASH_ID_RE.test(ent.name)) continue;
    const itemDir = path.resolve(trashRoot, ent.name);
    if (!itemDir.startsWith(trashRoot + path.sep)) continue;
    await rm(itemDir, { recursive: true, force: true });
    deletedCount += 1;
  }
  return deletedCount;
}

export async function readMarkersLibrary(
  dataDir: string,
  spaceId?: string
): Promise<string | null> {
  try {
    const spaceRoot = resolveSpaceRoot(dataDir, spaceId);
    return await readFile(path.join(spaceRoot, 'markers', 'library.json'), 'utf8');
  } catch {
    return null;
  }
}

export async function writeMarkersLibrary(
  dataDir: string,
  jsonText: string,
  spaceId?: string
): Promise<{ etag: string; updatedAt: string }> {
  await ensureDataDirs(dataDir, spaceId);
  const spaceRoot = resolveSpaceRoot(dataDir, spaceId);
  const target = path.join(spaceRoot, 'markers', 'library.json');
  await atomicWriteBuffer(target, jsonText);
  const st = await stat(target);
  return { etag: computeBufferEtag(jsonText), updatedAt: st.mtime.toISOString() };
}

export async function readThemesLibrary(
  dataDir: string,
  spaceId?: string
): Promise<string | null> {
  try {
    const spaceRoot = resolveSpaceRoot(dataDir, spaceId);
    return await readFile(path.join(spaceRoot, 'themes', 'themes.json'), 'utf8');
  } catch {
    return null;
  }
}

export async function writeThemesLibrary(
  dataDir: string,
  jsonText: string,
  spaceId?: string
): Promise<{ etag: string; updatedAt: string }> {
  await ensureDataDirs(dataDir, spaceId);
  const spaceRoot = resolveSpaceRoot(dataDir, spaceId);
  const target = path.join(spaceRoot, 'themes', 'themes.json');
  await atomicWriteBuffer(target, jsonText);
  const st = await stat(target);
  return { etag: computeBufferEtag(jsonText), updatedAt: st.mtime.toISOString() };
}

function resolveSafeTemplatePath(dataDir: string, rawName: string, spaceId?: string): string {
  const segments = sanitizeRelativeSegments(rawName);
  if (segments.length !== 1) {
    throw new InvalidPathError('模板名称不能包含子路径');
  }
  const leaf = segments[0].toLowerCase().endsWith('.mm') ? segments[0] : `${segments[0]}.mm`;
  const spaceRoot = resolveSpaceRoot(dataDir, spaceId);
  const baseDir = path.resolve(spaceRoot, 'templates');
  const resolved = path.resolve(baseDir, leaf);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new InvalidPathError('模板路径越权被拒绝');
  }
  return resolved;
}

export async function listUserTemplates(
  dataDir: string,
  spaceId?: string
): Promise<UserTemplateMeta[]> {
  await ensureDataDirs(dataDir, spaceId);
  const dir = path.resolve(resolveSpaceRoot(dataDir, spaceId), 'templates');
  const out: UserTemplateMeta[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const ent of entries) {
    if (!ent.isFile() || ent.name.startsWith('.') || !ent.name.toLowerCase().endsWith('.mm')) {
      continue;
    }
    const absPath = path.join(dir, ent.name);
    const [st, buf] = await Promise.all([stat(absPath), readFile(absPath)]);
    out.push({
      name: ent.name,
      title: ent.name.replace(/\.mm$/i, ''),
      size: st.size,
      updatedAt: st.mtime.toISOString(),
      etag: computeBufferEtag(buf)
    });
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function readUserTemplate(
  dataDir: string,
  name: string,
  spaceId?: string
): Promise<{ data: Buffer; etag: string; updatedAt: string }> {
  const target = resolveSafeTemplatePath(dataDir, name, spaceId);
  const [data, st] = await Promise.all([readFile(target), stat(target)]);
  return { data, etag: computeBufferEtag(data), updatedAt: st.mtime.toISOString() };
}

export async function writeUserTemplate(
  dataDir: string,
  name: string,
  data: Buffer,
  spaceId?: string
): Promise<UserTemplateMeta> {
  await ensureDataDirs(dataDir, spaceId);
  const target = resolveSafeTemplatePath(dataDir, name, spaceId);
  await atomicWriteBuffer(target, data);
  const st = await stat(target);
  const base = path.basename(target);
  return {
    name: base,
    title: base.replace(/\.mm$/i, ''),
    size: st.size,
    updatedAt: st.mtime.toISOString(),
    etag: computeBufferEtag(data)
  };
}

export async function deleteUserTemplate(
  dataDir: string,
  name: string,
  spaceId?: string
): Promise<void> {
  const target = resolveSafeTemplatePath(dataDir, name, spaceId);
  await stat(target);
  await rm(target, { force: false });
}

async function readSnapshotsIndex(
  dataDir: string,
  spaceId?: string
): Promise<StoredServerSnapshotMeta[]> {
  await ensureDataDirs(dataDir, spaceId);
  try {
    const spaceRoot = resolveSpaceRoot(dataDir, spaceId);
    const raw = await readFile(path.join(spaceRoot, 'history', 'index.json'), 'utf8');
    const parsed = JSON.parse(raw) as StoredServerSnapshotMeta[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeSnapshotsIndex(
  dataDir: string,
  records: StoredServerSnapshotMeta[],
  spaceId?: string
): Promise<void> {
  await ensureDataDirs(dataDir, spaceId);
  const spaceRoot = resolveSpaceRoot(dataDir, spaceId);
  await atomicWriteBuffer(
    path.join(spaceRoot, 'history', 'index.json'),
    JSON.stringify(records, null, 2)
  );
}

export async function listUserSnapshots(
  dataDir: string,
  spaceId?: string,
  filePathFilter?: string
): Promise<StoredServerSnapshotMeta[]> {
  const all = await readSnapshotsIndex(dataDir, spaceId);
  if (!filePathFilter) return all;
  return all.filter((s) => s.filePath === filePathFilter);
}

export async function readUserSnapshot(
  dataDir: string,
  id: string,
  spaceId?: string
): Promise<{ meta: StoredServerSnapshotMeta; xmlContent: string } | null> {
  if (!SAFE_SNAPSHOT_ID_RE.test(id)) return null;
  const all = await readSnapshotsIndex(dataDir, spaceId);
  const meta = all.find((s) => s.id === id);
  if (!meta) return null;
  try {
    const spaceRoot = resolveSpaceRoot(dataDir, spaceId);
    const xmlContent = await readFile(path.join(spaceRoot, 'history', `${id}.mm`), 'utf8');
    return { meta, xmlContent };
  } catch {
    return null;
  }
}

export async function createUserSnapshot(
  dataDir: string,
  payload: {
    id?: string;
    filePath: string;
    docTitle: string;
    createdAt?: string;
    topicCount: number;
    xmlContent: string;
    source?: 'manual' | 'auto';
  },
  spaceId?: string
): Promise<StoredServerSnapshotMeta> {
  await ensureDataDirs(dataDir, spaceId);
  const spaceRoot = resolveSpaceRoot(dataDir, spaceId);
  const id =
    payload.id && SAFE_SNAPSHOT_ID_RE.test(payload.id)
      ? payload.id
      : `snap_${randomBytes(6).toString('hex')}`;
  const meta: StoredServerSnapshotMeta = {
    id,
    filePath: payload.filePath.trim() || `${payload.docTitle || 'untitled'}.mm`,
    docTitle: payload.docTitle.trim() || 'Untitled',
    createdAt: payload.createdAt || new Date().toISOString(),
    topicCount: Number.isFinite(payload.topicCount) ? Math.max(0, Math.round(payload.topicCount)) : 0,
    size: Buffer.byteLength(payload.xmlContent, 'utf8'),
    ...(payload.source ? { source: payload.source } : {})
  };

  await atomicWriteBuffer(path.join(spaceRoot, 'history', `${id}.mm`), payload.xmlContent);
  const existing = await readSnapshotsIndex(dataDir, spaceId);
  const merged = [meta, ...existing.filter((x) => x.id !== id)];
  const kept = merged.slice(0, MAX_SNAPSHOTS_PER_SPACE);
  const dropped = merged.slice(MAX_SNAPSHOTS_PER_SPACE);
  await writeSnapshotsIndex(dataDir, kept, spaceId);

  for (const old of dropped) {
    await rm(path.join(spaceRoot, 'history', `${old.id}.mm`), { force: true }).catch(() => {});
  }
  return meta;
}

export async function deleteUserSnapshot(
  dataDir: string,
  id: string,
  spaceId?: string
): Promise<boolean> {
  if (!SAFE_SNAPSHOT_ID_RE.test(id)) return false;
  const all = await readSnapshotsIndex(dataDir, spaceId);
  const next = all.filter((s) => s.id !== id);
  if (next.length === all.length) return false;
  await writeSnapshotsIndex(dataDir, next, spaceId);
  const spaceRoot = resolveSpaceRoot(dataDir, spaceId);
  await rm(path.join(spaceRoot, 'history', `${id}.mm`), { force: true }).catch(() => {});
  return true;
}

export async function getSpaceUsageStats(
  dataDir: string,
  spaceId?: string
): Promise<{ fileCount: number; totalBytes: number }> {
  try {
    const files = await listMindmapFiles(dataDir, spaceId);
    const totalBytes = files.reduce((sum, f) => sum + (f.size || 0), 0);
    return { fileCount: files.length, totalBytes };
  } catch {
    return { fileCount: 0, totalBytes: 0 };
  }
}

export async function assertSpaceQuotaAvailable(
  dataDir: string,
  opts: {
    spaceId?: string;
    quotaBytes?: number | null;
    incomingBytes: number;
    replacingMindmapPath?: string;
  }
): Promise<void> {
  const quota = opts.quotaBytes;
  if (!quota || !Number.isFinite(quota) || quota <= 0) return;
  const usage = await getSpaceUsageStats(dataDir, opts.spaceId);
  let replacedSize = 0;
  if (opts.replacingMindmapPath) {
    try {
      const target = resolveSafeMindmapPath(dataDir, opts.replacingMindmapPath, {
        spaceId: opts.spaceId
      });
      const st = await stat(target);
      replacedSize = st.size || 0;
    } catch {
      // file does not exist yet
    }
  }
  const projected = Math.max(0, usage.totalBytes - replacedSize) + Math.max(0, opts.incomingBytes);
  if (projected > quota) {
    throw new QuotaExceededError(
      '已超出空间存储配额限制，请清理文件或联系管理员扩容',
      quota,
      usage.totalBytes
    );
  }
}

export async function deleteUserSpace(dataDir: string, spaceId: string): Promise<void> {
  const spaceRoot = resolveSpaceRoot(dataDir, spaceId);
  await rm(spaceRoot, { recursive: true, force: true });
}

/**
 * Seamlessly migrates legacy single-space files (DATA_DIR/mindmaps, DATA_DIR/markers/library.json,
 * and unowned shares) into the newly initialized first admin user's space.
 */
export async function migrateLegacyDataToSpace(
  dataDir: string,
  adminUserId: string
): Promise<{ migratedFiles: number; migratedMarkers: boolean }> {
  await ensureDataDirs(dataDir, adminUserId);
  const adminRoot = resolveSpaceRoot(dataDir, adminUserId);
  let migratedFiles = 0;
  let migratedMarkers = false;

  const legacyMindmaps = path.join(dataDir, 'mindmaps');
  const targetMindmaps = path.join(adminRoot, 'mindmaps');
  try {
    const entries = await readdir(legacyMindmaps, { withFileTypes: true });
    for (const ent of entries) {
      if (ent.name.startsWith('.')) continue;
      const src = path.join(legacyMindmaps, ent.name);
      const dst = path.join(targetMindmaps, ent.name);
      try {
        await stat(dst);
        // target already exists, skip safely
      } catch {
        await rename(src, dst);
        migratedFiles += 1;
      }
    }
  } catch {
    // no legacy mindmaps directory
  }

  const legacyMarkers = path.join(dataDir, 'markers', 'library.json');
  const targetMarkers = path.join(adminRoot, 'markers', 'library.json');
  try {
    await stat(legacyMarkers);
    try {
      await stat(targetMarkers);
    } catch {
      await rename(legacyMarkers, targetMarkers);
      migratedMarkers = true;
    }
  } catch {
    // no legacy markers
  }

  // Claim legacy unowned shares
  try {
    const shares = await readSharesIndex(dataDir);
    let dirty = false;
    for (const rec of shares) {
      if (!rec.ownerUserId) {
        rec.ownerUserId = adminUserId;
        dirty = true;
      }
    }
    if (dirty) {
      await writeSharesIndex(dataDir, shares);
    }
  } catch {
    // ignore
  }

  return { migratedFiles, migratedMarkers };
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
  await mkdir(path.join(dataDir, 'shares'), { recursive: true });
  try {
    const raw = await readFile(path.join(dataDir, 'shares', 'index.json'), 'utf8');
    const arr = JSON.parse(raw) as StoredShareRecord[];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

async function writeSharesIndex(dataDir: string, records: StoredShareRecord[]): Promise<void> {
  await mkdir(path.join(dataDir, 'shares'), { recursive: true });
  const target = path.join(dataDir, 'shares', 'index.json');
  await atomicWriteBuffer(target, JSON.stringify(records, null, 2));
}

export async function createShareRecord(
  dataDir: string,
  payload: {
    title: string;
    htmlContent: string;
    password?: string;
    expiresInDays?: number;
    ownerUserId?: string;
    sourcePath?: string;
    sourceSpaceId?: string;
  }
): Promise<ShareRecordMeta> {
  await mkdir(path.join(dataDir, 'shares'), { recursive: true });
  const id = randomBytes(6).toString('base64url');
  const now = new Date();
  const expiresAt =
    payload.expiresInDays && payload.expiresInDays > 0
      ? new Date(now.getTime() + payload.expiresInDays * 86_400_000).toISOString()
      : undefined;
  const cleanPwd = payload.password?.trim();
  const cleanSource = payload.sourcePath?.trim();
  const cleanSpace = payload.sourceSpaceId?.trim();
  const record: StoredShareRecord = {
    id,
    title: payload.title.trim() || 'MindFlowy Share',
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    ...(expiresAt ? { expiresAt } : {}),
    hasPassword: Boolean(cleanPwd),
    ...(cleanPwd ? { passwordHash: hashSharePassword(cleanPwd) } : {}),
    ...(payload.ownerUserId ? { ownerUserId: payload.ownerUserId } : {}),
    ...(cleanSource ? { sourcePath: cleanSource } : {}),
    ...(cleanSpace ? { sourceSpaceId: cleanSpace } : {})
  };

  await atomicWriteBuffer(path.join(dataDir, 'shares', `${id}.html`), payload.htmlContent);
  const existing = await readSharesIndex(dataDir);
  existing.unshift(record);
  await writeSharesIndex(dataDir, existing);

  return {
    id: record.id,
    title: record.title,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    expiresAt: record.expiresAt,
    hasPassword: record.hasPassword,
    ...(record.ownerUserId ? { ownerUserId: record.ownerUserId } : {}),
    ...(record.sourcePath ? { sourcePath: record.sourcePath } : {}),
    ...(record.sourceSpaceId ? { sourceSpaceId: record.sourceSpaceId } : {})
  };
}

export async function updateShareRecord(
  dataDir: string,
  id: string,
  payload: {
    title?: string;
    htmlContent: string;
    password?: string | null;
    expiresInDays?: number;
    sourcePath?: string;
    sourceSpaceId?: string;
  },
  ownerUserId?: string
): Promise<ShareRecordMeta | null> {
  if (!isSafeShareId(id)) return null;
  const all = await readSharesIndex(dataDir);
  const rec = all.find((r) => r.id === id);
  if (!rec) return null;
  if (ownerUserId && rec.ownerUserId !== ownerUserId) return null;

  const now = new Date();
  if (payload.title !== undefined && payload.title.trim()) {
    rec.title = payload.title.trim();
  }
  if (payload.sourcePath !== undefined) {
    const cleanSource = payload.sourcePath.trim();
    if (cleanSource) rec.sourcePath = cleanSource;
    else delete rec.sourcePath;
  }
  if (payload.sourceSpaceId !== undefined) {
    const cleanSpace = payload.sourceSpaceId.trim();
    if (cleanSpace) rec.sourceSpaceId = cleanSpace;
    else delete rec.sourceSpaceId;
  }
  if (payload.password === null || payload.password === '') {
    rec.hasPassword = false;
    delete rec.passwordHash;
  } else if (typeof payload.password === 'string' && payload.password.trim()) {
    rec.hasPassword = true;
    rec.passwordHash = hashSharePassword(payload.password.trim());
  }
  if (payload.expiresInDays !== undefined) {
    if (payload.expiresInDays > 0) {
      rec.expiresAt = new Date(now.getTime() + payload.expiresInDays * 86_400_000).toISOString();
    } else {
      delete rec.expiresAt;
    }
  }
  rec.updatedAt = now.toISOString();

  await atomicWriteBuffer(path.join(dataDir, 'shares', `${id}.html`), payload.htmlContent);
  await writeSharesIndex(dataDir, all);

  return {
    id: rec.id,
    title: rec.title,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
    expiresAt: rec.expiresAt,
    hasPassword: rec.hasPassword,
    ...(rec.ownerUserId ? { ownerUserId: rec.ownerUserId } : {}),
    ...(rec.sourcePath ? { sourcePath: rec.sourcePath } : {}),
    ...(rec.sourceSpaceId ? { sourceSpaceId: rec.sourceSpaceId } : {})
  };
}

export async function listShareRecords(
  dataDir: string,
  ownerUserId?: string
): Promise<ShareRecordMeta[]> {
  const all = await readSharesIndex(dataDir);
  const filtered = ownerUserId ? all.filter((r) => r.ownerUserId === ownerUserId) : all;
  return filtered.map(
    ({
      id,
      title,
      createdAt,
      updatedAt,
      expiresAt,
      hasPassword,
      ownerUserId: owner,
      sourcePath,
      sourceSpaceId
    }) => ({
      id,
      title,
      createdAt,
      ...(updatedAt ? { updatedAt } : {}),
      expiresAt,
      hasPassword,
      ...(owner ? { ownerUserId: owner } : {}),
      ...(sourcePath ? { sourcePath } : {}),
      ...(sourceSpaceId ? { sourceSpaceId } : {})
    })
  );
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
        ...(rec.updatedAt ? { updatedAt: rec.updatedAt } : {}),
        expiresAt: rec.expiresAt,
        hasPassword: rec.hasPassword,
        ...(rec.ownerUserId ? { ownerUserId: rec.ownerUserId } : {}),
        ...(rec.sourcePath ? { sourcePath: rec.sourcePath } : {})
      }
    };
  } catch {
    return { status: 'not_found' };
  }
}

export async function deleteShareRecord(
  dataDir: string,
  id: string,
  ownerUserId?: string
): Promise<boolean> {
  if (!isSafeShareId(id)) return false;
  const all = await readSharesIndex(dataDir);
  const target = all.find((r) => r.id === id);
  if (!target) return false;
  if (ownerUserId && target.ownerUserId !== ownerUserId) return false;
  const next = all.filter((r) => r.id !== id);
  await writeSharesIndex(dataDir, next);
  try {
    await rm(path.join(dataDir, 'shares', `${id}.html`), { force: true });
  } catch {
    // ignore
  }
  return true;
}
