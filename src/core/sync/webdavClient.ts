import { XMLParser } from 'fast-xml-parser';

export interface WebDavConfig {
  url: string;
  username: string;
  password: string;
  remotePath: string;
  enabled: boolean;
  autoSyncMinutes?: number;
}

export interface WebDavRemoteItem {
  relPath: string;
  href: string;
  isDirectory: boolean;
  etag: string;
  lastModified: string;
  size: number;
}

export interface WebDavTestResult {
  ok: boolean;
  latencyMs: number;
  status?: number;
  error?: string;
}

export interface WebDavClient {
  testConnection(): Promise<WebDavTestResult>;
  ensureCollection(relDir: string): Promise<void>;
  listFilesRecursive(subPath?: string): Promise<WebDavRemoteItem[]>;
  downloadFile(relPath: string): Promise<Uint8Array>;
  uploadFile(relPath: string, content: Uint8Array | string): Promise<{ etag?: string }>;
  deleteFile(relPath: string): Promise<void>;
}

const IGNORED_PATH_SEGMENTS = new Set([
  '.trash',
  '.git',
  '.ds_store',
  'thumbs.db',
  '.mindflowy-webdav-manifest.json'
]);

const PROPFIND_BODY = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:">
  <d:prop>
    <d:resourcetype/>
    <d:getetag/>
    <d:getlastmodified/>
    <d:getcontentlength/>
  </d:prop>
</d:propfind>`;

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: true
});

function utf8ToBase64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += alphabet[(triplet >> 18) & 0x3f];
    out += alphabet[(triplet >> 12) & 0x3f];
    out += i + 1 < bytes.length ? alphabet[(triplet >> 6) & 0x3f] : '=';
    out += i + 2 < bytes.length ? alphabet[triplet & 0x3f] : '=';
  }
  return out;
}

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function getPropCI(obj: unknown, name: string): unknown {
  if (!obj || typeof obj !== 'object') return undefined;
  const rec = obj as Record<string, unknown>;
  if (name in rec) return rec[name];
  const lower = name.toLowerCase();
  for (const key of Object.keys(rec)) {
    if (key.toLowerCase() === lower) return rec[key];
  }
  return undefined;
}

function extractText(val: unknown): string {
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val).trim();
  if (val && typeof val === 'object') {
    const rec = val as Record<string, unknown>;
    if (typeof rec['#text'] === 'string') return rec['#text'].trim();
  }
  return '';
}

function safeDecodeSegment(seg: string): string {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

function extractPathnameFromHref(href: string): string {
  const trimmed = href.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      return new URL(trimmed).pathname;
    } catch {
      return trimmed;
    }
  }
  const qIdx = trimmed.indexOf('?');
  const hIdx = trimmed.indexOf('#');
  const cut =
    qIdx >= 0 && hIdx >= 0 ? Math.min(qIdx, hIdx) : qIdx >= 0 ? qIdx : hIdx >= 0 ? hIdx : -1;
  return cut >= 0 ? trimmed.slice(0, cut) : trimmed;
}

function decodeAndSplitPathSegments(rawPath: string): string[] | null {
  const normalized = rawPath.replace(/\\/g, '/');
  const rawSegments = normalized.split('/').filter((s) => s.length > 0);
  const decoded: string[] = [];
  for (const rawSeg of rawSegments) {
    const seg = safeDecodeSegment(rawSeg);
    // Reject traversal or embedded path separators after decoding (e.g. %2e%2e or %2f)
    if (
      !seg ||
      seg === '.' ||
      seg === '..' ||
      seg.includes('\0') ||
      seg.includes('/') ||
      seg.includes('\\')
    ) {
      return null;
    }
    decoded.push(seg);
  }
  return decoded;
}

export function normalizeWebDavBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('WebDAV server URL is required');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid WebDAV URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('WebDAV URL must use http:// or https://');
  }
  return parsed.toString().replace(/\/+$/, '');
}

export function normalizeWebDavRemotePath(remotePath: string): string {
  const trimmed = (remotePath || '').trim().replace(/\\/g, '/');
  if (!trimmed || trimmed === '/') return '';
  const segs = decodeAndSplitPathSegments(trimmed);
  if (!segs) {
    throw new Error(`Invalid WebDAV remote path: ${remotePath}`);
  }
  return segs.length > 0 ? `/${segs.join('/')}` : '';
}

export function sanitizeWebDavRelPath(rawRelPath: string): string | null {
  const trimmed = rawRelPath.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!trimmed) return null;
  const segs = decodeAndSplitPathSegments(trimmed);
  if (!segs || segs.length === 0) return null;
  for (const seg of segs) {
    if (IGNORED_PATH_SEGMENTS.has(seg.toLowerCase())) {
      return null;
    }
  }
  return segs.join('/');
}

export function normalizeWebDavEtag(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/^W\//i, '')
    .replace(/^"+|"+$/g, '')
    .trim();
}

function isCollectionResourceType(resourceType: unknown): boolean {
  if (!resourceType || typeof resourceType !== 'object') return false;
  return getPropCI(resourceType, 'collection') !== undefined;
}

function selectPropFromResponse(resp: Record<string, unknown>): Record<string, unknown> | null {
  const propstats = asArray(getPropCI(resp, 'propstat'));
  let fallback: Record<string, unknown> | null = null;
  for (const ps of propstats) {
    if (!ps || typeof ps !== 'object') continue;
    const prop = getPropCI(ps, 'prop');
    if (!prop || typeof prop !== 'object') continue;
    const propRec = prop as Record<string, unknown>;
    if (!fallback) fallback = propRec;
    const statusText = extractText(getPropCI(ps, 'status'));
    if (!statusText || /\b200\b/.test(statusText)) {
      return propRec;
    }
  }
  return fallback;
}

function stripBaseSegments(itemSegs: string[], baseSegs: string[]): string[] | null {
  if (baseSegs.length === 0) {
    return itemSegs;
  }
  // Exact prefix match (standard case)
  if (
    itemSegs.length >= baseSegs.length &&
    baseSegs.every((seg, idx) => itemSegs[idx] === seg)
  ) {
    return itemSegs.slice(baseSegs.length);
  }
  // Fallback: segment-aligned base match (e.g. caller passed '/MindFlowy' while href has '/dav/MindFlowy/a.mm')
  for (let start = 1; start <= itemSegs.length - baseSegs.length; start++) {
    let matched = true;
    for (let j = 0; j < baseSegs.length; j++) {
      if (itemSegs[start + j] !== baseSegs[j]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      return itemSegs.slice(start + baseSegs.length);
    }
  }
  return null;
}

/**
 * Parses a WebDAV PROPFIND XML multistatus document into normalized items.
 * Handles arbitrary namespace prefixes (D:, d:, DAV:, unprefixed), URL-encoded
 * UTF-8/CJK filenames, and filters out `.trash/`, `.git/`, and `..` traversal paths.
 */
export function parseWebDavPropfindXml(
  xmlText: string,
  baseRemotePath: string
): WebDavRemoteItem[] {
  if (!xmlText || !xmlText.trim()) return [];
  let parsed: unknown;
  try {
    parsed = xmlParser.parse(xmlText);
  } catch {
    return [];
  }

  const multistatus = getPropCI(parsed, 'multistatus');
  if (!multistatus || typeof multistatus !== 'object') return [];

  const basePathRaw = extractPathnameFromHref(baseRemotePath || '');
  const baseSegs = decodeAndSplitPathSegments(basePathRaw) ?? [];

  const responses = asArray(getPropCI(multistatus, 'response'));
  const items: WebDavRemoteItem[] = [];
  const seen = new Set<string>();

  for (const resp of responses) {
    if (!resp || typeof resp !== 'object') continue;
    const respRec = resp as Record<string, unknown>;
    const href = extractText(getPropCI(respRec, 'href'));
    if (!href) continue;

    const hrefPathname = extractPathnameFromHref(href);
    const itemSegs = decodeAndSplitPathSegments(hrefPathname);
    // Reject any href containing '..' or '.' or malformed traversal segments
    if (!itemSegs) continue;

    const relSegs = stripBaseSegments(itemSegs, baseSegs);
    // Skip items outside baseRemotePath or the base collection itself
    if (!relSegs || relSegs.length === 0) continue;

    if (relSegs.some((seg) => IGNORED_PATH_SEGMENTS.has(seg.toLowerCase()))) {
      continue;
    }

    const relPath = relSegs.join('/');
    if (seen.has(relPath)) continue;
    seen.add(relPath);

    const prop = selectPropFromResponse(respRec);
    const resourceType = prop ? getPropCI(prop, 'resourcetype') : undefined;
    const isDirectory =
      isCollectionResourceType(resourceType) ||
      (!resourceType && hrefPathname.endsWith('/'));

    const etag = normalizeWebDavEtag(prop ? extractText(getPropCI(prop, 'getetag')) : '');
    const lastModified = prop ? extractText(getPropCI(prop, 'getlastmodified')) : '';
    const rawLen = prop ? extractText(getPropCI(prop, 'getcontentlength')) : '';
    const parsedLen = rawLen ? Number(rawLen) : 0;
    const size = Number.isFinite(parsedLen) && parsedLen >= 0 ? parsedLen : 0;

    items.push({
      relPath,
      href,
      isDirectory,
      etag,
      lastModified,
      size
    });
  }

  return items;
}

function encodePathSegments(pathStr: string): string {
  const segs = pathStr
    .replace(/\\/g, '/')
    .split('/')
    .filter((s) => s.length > 0);
  if (segs.length === 0) return '';
  return `/${segs.map((s) => encodeURIComponent(s)).join('/')}`;
}

export function createWebDavClient(
  config: WebDavConfig,
  fetchImpl?: typeof fetch
): WebDavClient {
  const fetchFn = fetchImpl ?? globalThis.fetch;
  if (!fetchFn) {
    throw new Error('Fetch implementation is not available');
  }

  const baseUrl = normalizeWebDavBaseUrl(config.url);
  const remotePath = normalizeWebDavRemotePath(config.remotePath || '');
  const rootCollectionUrl = `${baseUrl}${encodePathSegments(remotePath)}`;
  const rootCollectionPathname = new URL(rootCollectionUrl).pathname;
  const authHeader =
    config.username || config.password
      ? `Basic ${utf8ToBase64(`${config.username || ''}:${config.password || ''}`)}`
      : '';

  const ensuredCollections = new Set<string>();

  function buildHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = {};
    if (authHeader) {
      headers.Authorization = authHeader;
    }
    if (extra) {
      Object.assign(headers, extra);
    }
    return headers;
  }

  function buildTargetUrl(relPath?: string, trailingSlash = false): string {
    const cleanRel = relPath ? sanitizeWebDavRelPath(relPath) : '';
    if (relPath && !cleanRel) {
      throw new Error(`Unsafe WebDAV path: ${relPath}`);
    }
    const suffix = cleanRel ? encodePathSegments(cleanRel) : '';
    const combined = `${rootCollectionUrl}${suffix}`;
    if (trailingSlash && !combined.endsWith('/')) {
      return `${combined}/`;
    }
    return combined;
  }

  async function mkcolUrl(url: string): Promise<void> {
    const res = await fetchFn(url, {
      method: 'MKCOL',
      headers: buildHeaders()
    });
    // 201 Created, 200/204 OK, 301 Redirected to existing, 405 Method Not Allowed (already exists)
    if (
      res.ok ||
      res.status === 201 ||
      res.status === 301 ||
      res.status === 405
    ) {
      return;
    }
    throw new Error(`WebDAV MKCOL failed for ${url} (HTTP ${res.status})`);
  }

  async function ensureBaseRemotePath(): Promise<void> {
    if (!remotePath || ensuredCollections.has('__BASE__')) return;
    const segs = remotePath.split('/').filter(Boolean);
    let prefix = '';
    for (const seg of segs) {
      prefix = `${prefix}/${encodeURIComponent(seg)}`;
      const key = `__BASE__:${prefix}`;
      if (ensuredCollections.has(key)) continue;
      await mkcolUrl(`${baseUrl}${prefix}/`);
      ensuredCollections.add(key);
    }
    ensuredCollections.add('__BASE__');
  }

  async function ensureCollection(relDir: string): Promise<void> {
    await ensureBaseRemotePath();
    const trimmed = (relDir || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!trimmed) return;
    const cleanDir = sanitizeWebDavRelPath(trimmed);
    if (!cleanDir) {
      throw new Error(`Unsafe WebDAV directory path: ${relDir}`);
    }
    const segs = cleanDir.split('/');
    let acc = '';
    for (const seg of segs) {
      acc = acc ? `${acc}/${seg}` : seg;
      if (ensuredCollections.has(acc)) continue;
      await mkcolUrl(buildTargetUrl(acc, true));
      ensuredCollections.add(acc);
    }
  }

  async function testConnection(): Promise<WebDavTestResult> {
    const started = Date.now();
    try {
      const targetUrl = buildTargetUrl('', true);
      let res = await fetchFn(targetUrl, {
        method: 'PROPFIND',
        headers: buildHeaders({
          Depth: '0',
          'Content-Type': 'application/xml; charset=utf-8'
        }),
        body: PROPFIND_BODY
      });

      // If configured subfolder doesn't exist yet (404), probe the base URL itself
      if (res.status === 404 && remotePath) {
        res = await fetchFn(`${baseUrl}/`, {
          method: 'PROPFIND',
          headers: buildHeaders({
            Depth: '0',
            'Content-Type': 'application/xml; charset=utf-8'
          }),
          body: PROPFIND_BODY
        });
      }

      const latencyMs = Date.now() - started;
      if (res.status === 207 || res.ok) {
        return { ok: true, status: res.status, latencyMs };
      }
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          status: res.status,
          latencyMs,
          error: `Authentication failed (HTTP ${res.status})`
        };
      }
      return {
        ok: false,
        status: res.status,
        latencyMs,
        error: `WebDAV server responded with HTTP ${res.status}`
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async function listFilesRecursive(subPath?: string): Promise<WebDavRemoteItem[]> {
    const initialDir = subPath ? sanitizeWebDavRelPath(subPath) : '';
    if (subPath && !initialDir) {
      throw new Error(`Unsafe WebDAV subPath: ${subPath}`);
    }

    const queue: Array<{ relDir: string; depth: number }> = [
      { relDir: initialDir || '', depth: 0 }
    ];
    const visitedDirs = new Set<string>();
    const filesMap = new Map<string, WebDavRemoteItem>();
    const MAX_DIRS = 200;
    const MAX_DEPTH = 10;

    while (queue.length > 0 && visitedDirs.size < MAX_DIRS) {
      const current = queue.shift()!;
      if (visitedDirs.has(current.relDir)) continue;
      visitedDirs.add(current.relDir);

      const dirUrl = buildTargetUrl(current.relDir || undefined, true);
      const res = await fetchFn(dirUrl, {
        method: 'PROPFIND',
        headers: buildHeaders({
          Depth: '1',
          'Content-Type': 'application/xml; charset=utf-8'
        }),
        body: PROPFIND_BODY
      });

      if (res.status === 404) {
        if (current.depth === 0) {
          return [];
        }
        continue;
      }

      if (res.status !== 207 && !res.ok) {
        throw new Error(`WebDAV PROPFIND failed for "${current.relDir || '/'}" (HTTP ${res.status})`);
      }

      const xmlText = await res.text();
      const parsedItems = parseWebDavPropfindXml(xmlText, rootCollectionPathname);

      for (const item of parsedItems) {
        // Skip the currently listed directory itself if returned by server
        if (item.relPath === current.relDir) continue;

        if (item.isDirectory) {
          if (current.depth < MAX_DEPTH && !visitedDirs.has(item.relPath)) {
            queue.push({ relDir: item.relPath, depth: current.depth + 1 });
          }
        } else {
          filesMap.set(item.relPath, item);
        }
      }
    }

    return Array.from(filesMap.values()).sort((a, b) => a.relPath.localeCompare(b.relPath));
  }

  async function downloadFile(relPath: string): Promise<Uint8Array> {
    const clean = sanitizeWebDavRelPath(relPath);
    if (!clean) {
      throw new Error(`Unsafe WebDAV download path: ${relPath}`);
    }
    const res = await fetchFn(buildTargetUrl(clean), {
      method: 'GET',
      headers: buildHeaders()
    });
    if (!res.ok) {
      throw new Error(`WebDAV GET failed for "${clean}" (HTTP ${res.status})`);
    }
    return new Uint8Array(await res.arrayBuffer());
  }

  async function uploadFile(
    relPath: string,
    content: Uint8Array | string
  ): Promise<{ etag?: string }> {
    const clean = sanitizeWebDavRelPath(relPath);
    if (!clean) {
      throw new Error(`Unsafe WebDAV upload path: ${relPath}`);
    }
    const slashIdx = clean.lastIndexOf('/');
    const parentDir = slashIdx > 0 ? clean.slice(0, slashIdx) : '';
    await ensureCollection(parentDir);

    const bodyBytes =
      typeof content === 'string' ? new TextEncoder().encode(content) : new Uint8Array(content);
    const res = await fetchFn(buildTargetUrl(clean), {
      method: 'PUT',
      headers: buildHeaders({
        'Content-Type': 'application/octet-stream'
      }),
      body: bodyBytes
    });
    if (!res.ok) {
      throw new Error(`WebDAV PUT failed for "${clean}" (HTTP ${res.status})`);
    }
    const etag = normalizeWebDavEtag(res.headers.get('etag'));
    return etag ? { etag } : {};
  }

  async function deleteFile(relPath: string): Promise<void> {
    const clean = sanitizeWebDavRelPath(relPath);
    if (!clean) {
      throw new Error(`Unsafe WebDAV delete path: ${relPath}`);
    }
    const res = await fetchFn(buildTargetUrl(clean), {
      method: 'DELETE',
      headers: buildHeaders()
    });
    if (res.ok || res.status === 404) {
      return;
    }
    throw new Error(`WebDAV DELETE failed for "${clean}" (HTTP ${res.status})`);
  }

  return {
    testConnection,
    ensureCollection,
    listFilesRecursive,
    downloadFile,
    uploadFile,
    deleteFile
  };
}
