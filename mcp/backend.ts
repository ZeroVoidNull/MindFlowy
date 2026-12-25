import { createHash, randomBytes } from 'node:crypto';
import {
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  stat,
  writeFile
} from 'node:fs/promises';
import path from 'node:path';
import { codecRegistry } from '../src/core/io/codecRegistry';
import { exportToFreeMindMM } from '../src/core/io/freemindIO';
import type { CustomMarkerDef, Workbook } from '../src/core/model/types';

export const SUPPORTED_MINDMAP_EXTS = ['.mm', '.xmind', '.md', '.opml', '.canvas'] as const;
export type SupportedMindmapExt = (typeof SUPPORTED_MINDMAP_EXTS)[number];

export interface MindmapFileInfo {
  relPath: string;
  name: string;
  ext: string;
  size: number;
  updatedAt: string;
  etag?: string;
}

export interface ReadMindmapResult {
  relPath: string;
  workbook: Workbook;
  rawBytes: Uint8Array;
  etag?: string;
  updatedAt?: string;
}

export interface SaveMindmapOptions {
  overwrite?: boolean;
  expectedEtag?: string;
}

export interface SaveMindmapResult {
  relPath: string;
  size: number;
  etag?: string;
  updatedAt: string;
}

export interface MindmapBackend {
  readonly mode: 'local' | 'server';
  readonly location: string;
  listMindmaps(folder?: string): Promise<MindmapFileInfo[]>;
  exists(relPath: string): Promise<boolean>;
  readWorkbook(relPath: string): Promise<ReadMindmapResult>;
  writeWorkbook(
    relPath: string,
    workbook: Workbook,
    options?: SaveMindmapOptions
  ): Promise<SaveMindmapResult>;
}

export class PathSecurityError extends Error {
  readonly code = 'INVALID_PATH';
  constructor(message: string) {
    super(message);
    this.name = 'PathSecurityError';
  }
}

export class FileExistsError extends Error {
  readonly code = 'FILE_EXISTS';
  constructor(relPath: string) {
    super(`Mindmap already exists at "${relPath}". Pass overwrite: true to replace it.`);
    this.name = 'FileExistsError';
  }
}

export class MindmapNotFoundError extends Error {
  readonly code = 'NOT_FOUND';
  constructor(relPath: string) {
    super(`Mindmap not found: "${relPath}"`);
    this.name = 'MindmapNotFoundError';
  }
}

export function isSupportedMindmapExt(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return SUPPORTED_MINDMAP_EXTS.some((ext) => lower.endsWith(ext));
}

export function getMindmapExt(fileName: string): string {
  const lower = fileName.toLowerCase();
  return SUPPORTED_MINDMAP_EXTS.find((ext) => lower.endsWith(ext)) || path.extname(lower);
}

/**
 * Validates and normalizes a workspace-relative path.
 * Strictly blocks null bytes, drive prefixes, absolute paths, dot segments,
 * `..` traversal sequences, hidden dot-files, and unsupported extensions.
 */
export function sanitizeRelativePath(
  rawPath: string,
  options: { allowDirectory?: boolean; requiredExt?: string } = {}
): string {
  if (typeof rawPath !== 'string') {
    throw new PathSecurityError('Path must be a string.');
  }
  if (rawPath.includes('\0')) {
    throw new PathSecurityError('Path contains illegal null byte.');
  }
  // Reject control characters
  for (let i = 0; i < rawPath.length; i++) {
    const code = rawPath.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      throw new PathSecurityError('Path contains illegal control character.');
    }
  }

  let normalized = rawPath.trim().replace(/\\/g, '/');
  if (options.allowDirectory) {
    normalized = normalized.replace(/\/+$/, '');
  }

  if (!normalized) {
    throw new PathSecurityError('Path must not be empty.');
  }
  if (
    normalized.startsWith('/') ||
    normalized.endsWith('/') ||
    /^[a-zA-Z]:/.test(normalized) ||
    normalized.includes(':')
  ) {
    throw new PathSecurityError(`Absolute or unsafe path rejected: "${rawPath}"`);
  }

  const segments = normalized.split('/');
  const cleanSegments: string[] = [];
  for (const rawSeg of segments) {
    const seg = rawSeg.trim();
    if (
      !seg ||
      seg === '.' ||
      seg === '..' ||
      seg.includes('..') ||
      seg.startsWith('.')
    ) {
      throw new PathSecurityError(`Path traversal or unsafe segment rejected: "${rawPath}"`);
    }
    cleanSegments.push(seg);
  }

  const leaf = cleanSegments[cleanSegments.length - 1];
  const lowerLeaf = leaf.toLowerCase();
  if (!options.allowDirectory) {
    if (options.requiredExt) {
      if (!lowerLeaf.endsWith(options.requiredExt.toLowerCase())) {
        throw new PathSecurityError(
          `Unsupported file extension in "${rawPath}". Expected "${options.requiredExt}".`
        );
      }
    } else if (!isSupportedMindmapExt(lowerLeaf)) {
      throw new PathSecurityError(
        `Unsupported mindmap file extension in "${rawPath}". Supported: ${SUPPORTED_MINDMAP_EXTS.join(', ')}`
      );
    }
  }

  return cleanSegments.join('/');
}

/**
 * Ensures a mindmap path for creation ends with `.mm` (auto-appends `.mm` only when
 * the leaf filename has no extension at all; rejects other extensions).
 */
export function ensureMindmapExtension(rawPath: string, defaultExt = '.mm'): string {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new PathSecurityError('Path must be a non-empty string.');
  }
  if (rawPath.includes('\0')) {
    throw new PathSecurityError('Path contains illegal null byte.');
  }
  const normalized = rawPath.trim().replace(/\\/g, '/');
  const parts = normalized.split('/');
  const leaf = parts[parts.length - 1] || '';
  const hasDot = leaf.includes('.');
  const candidate = !hasDot && leaf.length > 0 ? `${normalized}${defaultExt}` : normalized;
  return sanitizeRelativePath(candidate, { requiredExt: defaultExt });
}

function computeSha256(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function normalizeEtagHeader(raw: string | null): string | undefined {
  if (!raw) return undefined;
  let clean = raw.trim();
  if (clean.startsWith('W/') || clean.startsWith('w/')) clean = clean.slice(2).trim();
  if (clean.startsWith('"') && clean.endsWith('"') && clean.length >= 2) {
    clean = clean.slice(1, -1).trim();
  }
  return clean || undefined;
}

function collectCustomMarkers(workbook: Workbook): CustomMarkerDef[] {
  const markers: CustomMarkerDef[] = [];
  for (const grp of workbook.embeddedCustomMarkers || []) {
    markers.push(...grp.markers);
  }
  return markers;
}

export async function serializeWorkbookByPath(
  relPath: string,
  workbook: Workbook
): Promise<Uint8Array> {
  const ext = getMindmapExt(relPath);
  const activeSheet =
    workbook.sheets.find((s) => s.id === workbook.activeSheetId) || workbook.sheets[0];

  if (ext === '.mm') {
    const xml = exportToFreeMindMM(workbook, {
      includeHook: true,
      availableCustomGroups: workbook.embeddedCustomMarkers || []
    });
    return Buffer.from(xml, 'utf8');
  }

  const exporterId = ext.replace(/^\./, '');
  const exporter = codecRegistry.getExporter(exporterId);
  if (!exporter) {
    throw new PathSecurityError(`No exporter registered for extension "${ext}".`);
  }
  const exported = await exporter.export(workbook, activeSheet, {
    customMarkers: collectCustomMarkers(workbook),
    customGroups: workbook.embeddedCustomMarkers || []
  });
  return typeof exported === 'string' ? Buffer.from(exported, 'utf8') : exported;
}

async function atomicWriteFile(targetPath: string, data: Uint8Array): Promise<void> {
  await mkdir(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmpPath, data);
  await rename(tmpPath, targetPath);
}

/**
 * Local filesystem workspace backend with strict root containment & symlink escape checks.
 */
export class LocalWorkspaceBackend implements MindmapBackend {
  readonly mode = 'local' as const;
  readonly location: string;
  private readonly rootDir: string;

  constructor(workspaceDir: string) {
    this.rootDir = path.resolve(workspaceDir);
    this.location = this.rootDir;
  }

  private resolveContainedPath(
    rawPath: string,
    options: { allowDirectory?: boolean } = {}
  ): { relPath: string; absPath: string } {
    const relPath = sanitizeRelativePath(rawPath, options);
    const absPath = path.resolve(this.rootDir, ...relPath.split('/'));
    if (absPath !== this.rootDir && !absPath.startsWith(this.rootDir + path.sep)) {
      throw new PathSecurityError(`Path escapes workspace root: "${rawPath}"`);
    }
    if (!options.allowDirectory && absPath === this.rootDir) {
      throw new PathSecurityError(`Invalid file path: "${rawPath}"`);
    }
    return { relPath, absPath };
  }

  private async assertNoSymlinkEscape(absPath: string): Promise<void> {
    let realRoot: string;
    try {
      realRoot = await realpath(this.rootDir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return; // Workspace directory does not exist yet
      }
      throw err;
    }

    // Walk up until we find an existing path component and verify its realpath stays inside realRoot
    let cursor = absPath;
    while (true) {
      try {
        const realCursor = await realpath(cursor);
        if (realCursor !== realRoot && !realCursor.startsWith(realRoot + path.sep)) {
          throw new PathSecurityError('Path escapes workspace root via symlink.');
        }
        return;
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
          throw err;
        }
        const parent = path.dirname(cursor);
        if (parent === cursor) return;
        cursor = parent;
      }
    }
  }

  async listMindmaps(folder?: string): Promise<MindmapFileInfo[]> {
    let filterPrefix = '';
    if (folder !== undefined && folder.trim() !== '') {
      filterPrefix = sanitizeRelativePath(folder, { allowDirectory: true });
    }

    try {
      const rootStat = await stat(this.rootDir);
      if (!rootStat.isDirectory()) return [];
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return [];
      throw err;
    }

    const realRoot = await realpath(this.rootDir);
    const results: MindmapFileInfo[] = [];

    const walk = async (curDir: string, relPrefix: string): Promise<void> => {
      const entries = await readdir(curDir, { withFileTypes: true });
      for (const ent of entries) {
        if (ent.name.startsWith('.')) continue;
        const absPath = path.join(curDir, ent.name);
        const relPath = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;

        // Guard against symlinks pointing outside workspace root
        let realTarget: string;
        try {
          realTarget = await realpath(absPath);
        } catch {
          continue;
        }
        if (realTarget !== realRoot && !realTarget.startsWith(realRoot + path.sep)) {
          continue;
        }

        if (ent.isDirectory()) {
          await walk(absPath, relPath);
        } else if (ent.isFile() && isSupportedMindmapExt(ent.name)) {
          if (filterPrefix && !relPath.startsWith(`${filterPrefix}/`)) {
            continue;
          }
          const [st, buf] = await Promise.all([stat(absPath), readFile(absPath)]);
          results.push({
            relPath,
            name: ent.name,
            ext: getMindmapExt(ent.name),
            size: st.size,
            updatedAt: st.mtime.toISOString(),
            etag: computeSha256(buf)
          });
        }
      }
    };

    await walk(this.rootDir, '');
    results.sort((a, b) => a.relPath.localeCompare(b.relPath));
    return results;
  }

  async exists(rawPath: string): Promise<boolean> {
    const { absPath } = this.resolveContainedPath(rawPath);
    await this.assertNoSymlinkEscape(absPath);
    try {
      const st = await stat(absPath);
      return st.isFile();
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return false;
      throw err;
    }
  }

  async readWorkbook(rawPath: string): Promise<ReadMindmapResult> {
    const { relPath, absPath } = this.resolveContainedPath(rawPath);
    await this.assertNoSymlinkEscape(absPath);

    let buf: Buffer;
    let st: Awaited<ReturnType<typeof stat>>;
    try {
      [buf, st] = await Promise.all([readFile(absPath), stat(absPath)]);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        throw new MindmapNotFoundError(relPath);
      }
      throw err;
    }

    const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    const workbook = await codecRegistry.importFile(bytes, relPath);
    workbook.filePath = relPath;

    return {
      relPath,
      workbook,
      rawBytes: bytes,
      etag: computeSha256(buf),
      updatedAt: st.mtime.toISOString()
    };
  }

  async writeWorkbook(
    rawPath: string,
    workbook: Workbook,
    options: SaveMindmapOptions = {}
  ): Promise<SaveMindmapResult> {
    const { relPath, absPath } = this.resolveContainedPath(rawPath);
    await mkdir(this.rootDir, { recursive: true });
    await this.assertNoSymlinkEscape(absPath);

    if (options.overwrite === false) {
      const alreadyExists = await this.exists(relPath);
      if (alreadyExists) {
        throw new FileExistsError(relPath);
      }
    }

    const bytes = await serializeWorkbookByPath(relPath, workbook);
    await atomicWriteFile(absPath, bytes);
    const st = await stat(absPath);

    return {
      relPath,
      size: st.size,
      etag: computeSha256(bytes),
      updatedAt: st.mtime.toISOString()
    };
  }
}

export interface ServerBackendOptions {
  serverUrl: string;
  accessToken?: string;
  spaceId?: string;
  fetchImpl?: typeof fetch;
}

function encodeRelPathForApi(relPath: string): string {
  return relPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

/**
 * Self-hosted MindFlowy REST API backend (`/api/files`, `/api/files/:path`).
 */
export class ServerApiBackend implements MindmapBackend {
  readonly mode = 'server' as const;
  readonly location: string;
  private readonly baseUrl: string;
  private readonly accessToken?: string;
  private readonly spaceId?: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ServerBackendOptions) {
    this.baseUrl = options.serverUrl.replace(/\/+$/, '');
    this.location = this.baseUrl;
    this.accessToken = options.accessToken?.trim() || undefined;
    this.spaceId = options.spaceId?.trim() || undefined;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  private buildHeaders(extra: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = {
      'X-MindFlowy-Client-Id': 'mindflowy-mcp',
      ...extra
    };
    if (this.accessToken) {
      headers.Authorization = `Bearer ${this.accessToken}`;
    }
    if (this.spaceId) {
      headers['X-MindFlowy-Space-Id'] = this.spaceId;
    }
    return headers;
  }

  private async extractErrorMessage(res: Response): Promise<string> {
    try {
      const text = await res.text();
      if (!text) return `HTTP ${res.status}`;
      try {
        const parsed = JSON.parse(text) as { error?: string; message?: string };
        return parsed.error || parsed.message || text;
      } catch {
        return text;
      }
    } catch {
      return `HTTP ${res.status}`;
    }
  }

  async listMindmaps(folder?: string): Promise<MindmapFileInfo[]> {
    let filterPrefix = '';
    if (folder !== undefined && folder.trim() !== '') {
      filterPrefix = sanitizeRelativePath(folder, { allowDirectory: true });
    }

    const res = await this.fetchImpl(`${this.baseUrl}/api/files`, {
      method: 'GET',
      headers: this.buildHeaders()
    });
    if (!res.ok) {
      const msg = await this.extractErrorMessage(res);
      throw new Error(`Failed to list mindmaps from server (${res.status}): ${msg}`);
    }

    const payload = (await res.json()) as {
      files?: Array<{
        name?: string;
        path?: string;
        relPath?: string;
        ext?: string;
        size?: number;
        updatedAt?: string;
        etag?: string;
      }>;
    };

    const items: MindmapFileInfo[] = [];
    for (const file of payload.files || []) {
      const relPath = (file.relPath || file.path || file.name || '').replace(/\\/g, '/');
      if (!relPath || !isSupportedMindmapExt(relPath)) continue;
      if (filterPrefix && !relPath.startsWith(`${filterPrefix}/`)) continue;
      const baseName = relPath.split('/').pop() || relPath;
      items.push({
        relPath,
        name: baseName,
        ext: file.ext || getMindmapExt(baseName),
        size: Number(file.size || 0),
        updatedAt: file.updatedAt || new Date(0).toISOString(),
        etag: file.etag
      });
    }

    items.sort((a, b) => a.relPath.localeCompare(b.relPath));
    return items;
  }

  async exists(rawPath: string): Promise<boolean> {
    const relPath = sanitizeRelativePath(rawPath);
    const res = await this.fetchImpl(
      `${this.baseUrl}/api/files/${encodeRelPathForApi(relPath)}`,
      {
        method: 'GET',
        headers: this.buildHeaders()
      }
    );
    if (res.status === 404) return false;
    if (res.ok) return true;
    const msg = await this.extractErrorMessage(res);
    throw new Error(`Failed to check mindmap "${relPath}" on server (${res.status}): ${msg}`);
  }

  async readWorkbook(rawPath: string): Promise<ReadMindmapResult> {
    const relPath = sanitizeRelativePath(rawPath);
    const res = await this.fetchImpl(
      `${this.baseUrl}/api/files/${encodeRelPathForApi(relPath)}`,
      {
        method: 'GET',
        headers: this.buildHeaders()
      }
    );
    if (res.status === 404) {
      throw new MindmapNotFoundError(relPath);
    }
    if (!res.ok) {
      const msg = await this.extractErrorMessage(res);
      throw new Error(`Failed to read mindmap "${relPath}" from server (${res.status}): ${msg}`);
    }

    const buf = new Uint8Array(await res.arrayBuffer());
    const workbook = await codecRegistry.importFile(buf, relPath);
    workbook.filePath = relPath;

    return {
      relPath,
      workbook,
      rawBytes: buf,
      etag: normalizeEtagHeader(res.headers.get('etag')) || computeSha256(buf),
      updatedAt: res.headers.get('x-mindflowy-updated-at') || undefined
    };
  }

  async writeWorkbook(
    rawPath: string,
    workbook: Workbook,
    options: SaveMindmapOptions = {}
  ): Promise<SaveMindmapResult> {
    const relPath = sanitizeRelativePath(rawPath);
    const bytes = await serializeWorkbookByPath(relPath, workbook);

    const extraHeaders: Record<string, string> = {
      'Content-Type': 'application/octet-stream'
    };
    if (options.overwrite === false) {
      extraHeaders['If-None-Match'] = '*';
    } else if (options.expectedEtag) {
      extraHeaders['If-Match'] = `"${options.expectedEtag}"`;
    }

    const res = await this.fetchImpl(
      `${this.baseUrl}/api/files/${encodeRelPathForApi(relPath)}`,
      {
        method: 'PUT',
        headers: this.buildHeaders(extraHeaders),
        body: Buffer.from(bytes)
      }
    );

    if (res.status === 409 && options.overwrite === false) {
      throw new FileExistsError(relPath);
    }
    if (!res.ok) {
      const msg = await this.extractErrorMessage(res);
      throw new Error(`Failed to write mindmap "${relPath}" to server (${res.status}): ${msg}`);
    }

    const body = (await res.json().catch(() => ({}))) as {
      etag?: string;
      updatedAt?: string;
    };

    return {
      relPath,
      size: bytes.byteLength,
      etag: body.etag || normalizeEtagHeader(res.headers.get('etag')) || computeSha256(bytes),
      updatedAt: body.updatedAt || new Date().toISOString()
    };
  }
}

export interface BackendConfig {
  dir?: string;
  serverUrl?: string;
  accessToken?: string;
  spaceId?: string;
  fetchImpl?: typeof fetch;
}

export function createBackendFromConfig(
  config: BackendConfig = {},
  env: NodeJS.ProcessEnv = process.env
): MindmapBackend {
  const serverUrl = (config.serverUrl ?? env.MINDFLOWY_SERVER_URL ?? '').trim();
  if (serverUrl) {
    return new ServerApiBackend({
      serverUrl,
      accessToken: config.accessToken ?? env.MINDFLOWY_ACCESS_TOKEN,
      spaceId: config.spaceId ?? env.MINDFLOWY_SPACE_ID,
      fetchImpl: config.fetchImpl
    });
  }

  const workspaceDir =
    (config.dir ?? env.MINDFLOWY_WORKSPACE_DIR ?? '').trim() || './data/mindmaps';
  return new LocalWorkspaceBackend(workspaceDir);
}
