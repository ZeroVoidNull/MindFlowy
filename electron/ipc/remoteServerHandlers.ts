import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron';
import { tMain } from '../i18n';
import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getWorkspaceRoot, setWorkspaceRoot } from './fileHandlers';

export type AssetSyncPolicy = 'local-only' | 'remote-only' | 'sync';
export type AssetCategory = 'mindmaps' | 'markers' | 'themes' | 'templates' | 'history';

export interface AssetCategoryConfig {
  policy: AssetSyncPolicy;
  localDir: string;
}

export interface ClientAssetStorageConfig {
  rules: Record<AssetCategory, AssetCategoryConfig>;
}

export interface StoredRemoteServerProfile {
  id: string;
  name: string;
  url: string;
  authMode?: 'multi-user' | 'token' | 'none';
  username?: string;
  displayName?: string;
  role?: 'admin' | 'member';
  tokenPayload?: string;
  tokenEncrypted?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RemoteServerProfilePublic {
  id: string;
  name: string;
  url: string;
  authMode?: 'multi-user' | 'token' | 'none';
  username?: string;
  displayName?: string;
  role?: 'admin' | 'member';
  hasToken: boolean;
  tokenEncrypted: boolean;
  createdAt: string;
  updatedAt: string;
}

interface RemoteServersStoreFile {
  activeServerId: string | null;
  servers: StoredRemoteServerProfile[];
}

export interface ElectronRemoteRequestPayload {
  serverId?: string;
  baseUrl?: string;
  tokenOverride?: string;
  method: string;
  path: string;
  headers?: Record<string, string>;
  bodyText?: string;
  bodyBytes?: Uint8Array;
  responseType?: 'json' | 'text' | 'bytes';
  timeoutMs?: number;
}

export interface ElectronRemoteResponsePayload {
  ok: boolean;
  status: number;
  headers: Record<string, string>;
  json?: unknown;
  text?: string;
  bytes?: Uint8Array;
  error?: string;
}

export interface LocalTemplateMeta {
  name: string;
  title: string;
  size: number;
  updatedAt: string;
}

export interface LocalVersionSnapshotRecord {
  id: string;
  filePath: string;
  docTitle: string;
  createdAt: string;
  topicCount: number;
  size: number;
  xmlContent: string;
  source?: 'manual' | 'auto';
}

const VALID_CATEGORIES: AssetCategory[] = ['mindmaps', 'markers', 'themes', 'templates', 'history'];
const VALID_POLICIES = new Set<AssetSyncPolicy>(['local-only', 'remote-only', 'sync']);
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;

const activeRemoteAiRequests = new Map<string, AbortController>();
let sseAbortController: AbortController | null = null;
let sseReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let sseActiveKey = '';

function parseRemoteAiSseLine(
  protocol: 'openai' | 'anthropic',
  rawLine: string
): { delta?: string; done?: boolean; error?: string } | null {
  const line = rawLine.trim();
  if (!line || line.startsWith(':') || line.startsWith('event:')) return null;
  const data = line.startsWith('data:') ? line.slice(5).trim() : line;
  if (!data) return null;
  if (data === '[DONE]') return { done: true };
  try {
    const parsed = JSON.parse(data) as {
      type?: string;
      delta?: { type?: string; text?: string };
      error?: { message?: string } | string;
      choices?: Array<{
        delta?: { content?: string | null };
        message?: { content?: string | null };
        finish_reason?: string | null;
      }>;
    };
    if (protocol === 'anthropic') {
      if (parsed.type === 'error' || parsed.error) {
        const msg =
          typeof parsed.error === 'string'
            ? parsed.error
            : parsed.error?.message || 'Anthropic stream error';
        return { error: msg };
      }
      if (parsed.type === 'content_block_delta' && typeof parsed.delta?.text === 'string') {
        return { delta: parsed.delta.text };
      }
      if (parsed.type === 'message_stop') return { done: true };
      return null;
    }
    if (parsed.error) {
      const msg =
        typeof parsed.error === 'string'
          ? parsed.error
          : parsed.error?.message || 'OpenAI stream error';
      return { error: msg };
    }
    const choice = parsed.choices?.[0];
    const delta = choice?.delta?.content ?? choice?.message?.content;
    if (typeof delta === 'string' && delta.length > 0) return { delta };
    if (choice?.finish_reason) return { done: true };
    return null;
  } catch {
    return null;
  }
}

function extractRemoteAiNonStreamText(protocol: 'openai' | 'anthropic', json: unknown): string {
  if (!json || typeof json !== 'object') return '';
  const obj = json as Record<string, unknown>;
  if (protocol === 'anthropic') {
    const content = obj.content;
    if (Array.isArray(content)) {
      return content
        .map((c) =>
          c && typeof c === 'object' && 'text' in c ? String((c as { text: unknown }).text || '') : ''
        )
        .join('');
    }
    return '';
  }
  const choices = obj.choices;
  if (Array.isArray(choices) && choices[0] && typeof choices[0] === 'object') {
    const first = choices[0] as { message?: { content?: unknown }; text?: unknown };
    if (typeof first.message?.content === 'string') return first.message.content;
    if (typeof first.text === 'string') return first.text;
  }
  return '';
}

export async function getDecryptedServerCredentials(
  serverId: string
): Promise<{ profile: StoredRemoteServerProfile; baseUrl: string; token: string } | null> {
  const store = await readRemoteStore();
  const profile = store.servers.find((s) => s.id === serverId);
  if (!profile) return null;
  return {
    profile,
    baseUrl: normalizeServerUrl(profile.url),
    token: decryptToken(profile)
  };
}

function getRemoteStorePath(): string {
  return path.join(app.getPath('userData'), 'remote-servers.json');
}

function getAssetStorageConfigPath(): string {
  return path.join(app.getPath('userData'), 'asset-storage-config.json');
}

function defaultAssetConfig(): ClientAssetStorageConfig {
  return {
    rules: {
      mindmaps: { policy: 'local-only', localDir: '' },
      markers: { policy: 'sync', localDir: '' },
      themes: { policy: 'sync', localDir: '' },
      templates: { policy: 'sync', localDir: '' },
      history: { policy: 'sync', localDir: '' }
    }
  };
}

async function atomicWriteText(target: string, text: string): Promise<void> {
  await mkdir(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, text, 'utf8');
  await rename(tmp, target);
}

function normalizeServerUrl(raw: string): string {
  const clean = raw.trim().replace(/\/+$/, '');
  const u = new URL(clean);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error(`Unsupported server protocol: ${u.protocol}`);
  }
  return u.toString().replace(/\/+$/, '');
}

function encryptToken(plain: string): { payload: string; encrypted: boolean } {
  if (!plain) return { payload: '', encrypted: false };
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return {
        payload: safeStorage.encryptString(plain).toString('base64'),
        encrypted: true
      };
    }
  } catch {
    // fallback to plain encoding when OS keychain is unavailable
  }
  return { payload: plain, encrypted: false };
}

function decryptToken(profile: StoredRemoteServerProfile): string {
  if (!profile.tokenPayload) return '';
  if (!profile.tokenEncrypted) return profile.tokenPayload;
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(profile.tokenPayload, 'base64'));
    }
  } catch {
    // cannot decrypt if keychain changed
  }
  return '';
}

function toPublicProfile(p: StoredRemoteServerProfile): RemoteServerProfilePublic {
  return {
    id: p.id,
    name: p.name,
    url: p.url,
    authMode: p.authMode,
    username: p.username,
    displayName: p.displayName,
    role: p.role,
    hasToken: Boolean(p.tokenPayload),
    tokenEncrypted: Boolean(p.tokenEncrypted),
    createdAt: p.createdAt,
    updatedAt: p.updatedAt
  };
}

async function readRemoteStore(): Promise<RemoteServersStoreFile> {
  try {
    const raw = await readFile(getRemoteStorePath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<RemoteServersStoreFile>;
    const servers = Array.isArray(parsed.servers) ? parsed.servers : [];
    const activeServerId =
      typeof parsed.activeServerId === 'string' && servers.some((s) => s.id === parsed.activeServerId)
        ? parsed.activeServerId
        : servers[0]?.id || null;
    return { activeServerId, servers };
  } catch {
    return { activeServerId: null, servers: [] };
  }
}

async function writeRemoteStore(store: RemoteServersStoreFile): Promise<void> {
  await atomicWriteText(getRemoteStorePath(), JSON.stringify(store, null, 2));
}

export async function readAssetStorageConfig(): Promise<ClientAssetStorageConfig> {
  const defaults = defaultAssetConfig();
  try {
    const raw = await readFile(getAssetStorageConfigPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<ClientAssetStorageConfig>;
    for (const cat of VALID_CATEGORIES) {
      const incoming = parsed.rules?.[cat];
      if (incoming) {
        if (VALID_POLICIES.has(incoming.policy)) {
          defaults.rules[cat].policy = incoming.policy;
        }
        if (typeof incoming.localDir === 'string') {
          defaults.rules[cat].localDir = incoming.localDir.trim();
        }
      }
    }
  } catch {
    // use defaults
  }
  return defaults;
}

async function writeAssetStorageConfig(config: ClientAssetStorageConfig): Promise<void> {
  await atomicWriteText(getAssetStorageConfigPath(), JSON.stringify(config, null, 2));
}

export async function resolveAssetDirectory(category: AssetCategory): Promise<string> {
  const cfg = await readAssetStorageConfig();
  const customDir = cfg.rules[category]?.localDir?.trim();
  if (customDir) {
    await mkdir(customDir, { recursive: true });
    return customDir;
  }

  if (category === 'mindmaps') {
    return getWorkspaceRoot();
  }

  const folderMap: Record<Exclude<AssetCategory, 'mindmaps'>, string> = {
    markers: 'custom-markers',
    themes: 'custom-themes',
    templates: 'custom-templates',
    history: 'version-history'
  };
  const fallback = path.join(app.getPath('userData'), folderMap[category]);
  await mkdir(fallback, { recursive: true });
  return fallback;
}

async function getFullStoragePolicyState(): Promise<{
  config: ClientAssetStorageConfig;
  effectiveDirs: Record<AssetCategory, string>;
  safeStorageAvailable: boolean;
}> {
  const config = await readAssetStorageConfig();
  const entries = await Promise.all(
    VALID_CATEGORIES.map(async (cat) => [cat, await resolveAssetDirectory(cat)] as const)
  );
  const effectiveDirs = Object.fromEntries(entries) as Record<AssetCategory, string>;
  let safeStorageAvailable = false;
  try {
    safeStorageAvailable = safeStorage.isEncryptionAvailable();
  } catch {
    safeStorageAvailable = false;
  }
  return { config, effectiveDirs, safeStorageAvailable };
}

function sanitizeTemplateFileName(rawName: string): string {
  const clean = rawName
    .trim()
    .replace(/[/\\:*?"<>|\0]/g, '_')
    .replace(/^\.+/, '');
  if (!clean) throw new Error(tMain('remote.invalidTemplateName'));
  return clean.toLowerCase().endsWith('.mm') ? clean : `${clean}.mm`;
}

export function registerRemoteServerHandlers(getWin: () => BrowserWindow | null): void {
  // Remote server profiles CRUD
  ipcMain.handle('remote:profiles-list', async () => {
    const store = await readRemoteStore();
    return {
      activeServerId: store.activeServerId,
      servers: store.servers.map(toPublicProfile)
    };
  });

  ipcMain.handle(
    'remote:profile-save',
    async (
      _evt,
      input: {
        id?: string;
        name: string;
        url: string;
        authMode?: 'multi-user' | 'token' | 'none';
        username?: string;
        displayName?: string;
        role?: 'admin' | 'member';
        token?: string | null;
        setActive?: boolean;
      }
    ) => {
      const normalizedUrl = normalizeServerUrl(input.url);
      const store = await readRemoteStore();
      const nowIso = new Date().toISOString();

      let target = input.id ? store.servers.find((s) => s.id === input.id) : undefined;
      if (!target) {
        target = {
          id: `srv_${randomBytes(6).toString('hex')}`,
          name: (input.name || new URL(normalizedUrl).host).trim().slice(0, 64),
          url: normalizedUrl,
          authMode: input.authMode,
          username: input.username,
          displayName: input.displayName,
          role: input.role,
          createdAt: nowIso,
          updatedAt: nowIso
        };
        store.servers.unshift(target);
      } else {
        target.name = (input.name || target.name || new URL(normalizedUrl).host).trim().slice(0, 64);
        target.url = normalizedUrl;
        if (input.authMode !== undefined) target.authMode = input.authMode;
        if (input.username !== undefined) target.username = input.username;
        if (input.displayName !== undefined) target.displayName = input.displayName;
        if (input.role !== undefined) target.role = input.role;
        target.updatedAt = nowIso;
      }

      if (input.token === null || input.token === '') {
        target.tokenPayload = undefined;
        target.tokenEncrypted = false;
      } else if (typeof input.token === 'string') {
        const enc = encryptToken(input.token);
        target.tokenPayload = enc.payload;
        target.tokenEncrypted = enc.encrypted;
      }

      if (input.setActive || !store.activeServerId) {
        store.activeServerId = target.id;
      }

      await writeRemoteStore(store);
      return {
        profile: toPublicProfile(target),
        activeServerId: store.activeServerId,
        servers: store.servers.map(toPublicProfile)
      };
    }
  );

  ipcMain.handle('remote:profile-set-active', async (_evt, serverId: string | null) => {
    const store = await readRemoteStore();
    if (serverId && !store.servers.some((s) => s.id === serverId)) {
      throw new Error(tMain('remote.profileNotFound'));
    }
    store.activeServerId = serverId;
    await writeRemoteStore(store);
    return {
      activeServerId: store.activeServerId,
      servers: store.servers.map(toPublicProfile)
    };
  });

  ipcMain.handle('remote:profile-delete', async (_evt, serverId: string) => {
    const store = await readRemoteStore();
    store.servers = store.servers.filter((s) => s.id !== serverId);
    if (store.activeServerId === serverId) {
      store.activeServerId = store.servers[0]?.id || null;
    }
    await writeRemoteStore(store);
    return {
      activeServerId: store.activeServerId,
      servers: store.servers.map(toPublicProfile)
    };
  });

  ipcMain.handle('remote:probe', async (_evt, rawUrl: string) => {
    const start = Date.now();
    try {
      const baseUrl = normalizeServerUrl(rawUrl);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(`${baseUrl}/api/health`, {
          method: 'GET',
          signal: controller.signal
        });
        const latencyMs = Date.now() - start;
        if (!res.ok) {
          return { ok: false, latencyMs, error: `HTTP ${res.status}` };
        }
        const json = (await res.json()) as { ok?: boolean; mode?: string };
        if (!json?.ok || json.mode !== 'self-hosted') {
          return { ok: false, latencyMs, error: tMain('remote.invalidServerEndpoint') };
        }
        return { ok: true, latencyMs, health: json };
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  });

  ipcMain.handle(
    'remote:request',
    async (_evt, payload: ElectronRemoteRequestPayload): Promise<ElectronRemoteResponsePayload> => {
      try {
        let baseUrl = '';
        let token = payload.tokenOverride || '';

        if (payload.serverId) {
          const store = await readRemoteStore();
          const profile = store.servers.find((s) => s.id === payload.serverId);
          if (!profile) {
            return { ok: false, status: 0, headers: {}, error: tMain('remote.profileNotFound') };
          }
          baseUrl = normalizeServerUrl(profile.url);
          if (!token) token = decryptToken(profile);
        } else if (payload.baseUrl) {
          baseUrl = normalizeServerUrl(payload.baseUrl);
        } else {
          return { ok: false, status: 0, headers: {}, error: tMain('remote.missingServerOrUrl') };
        }

        const relPath = payload.path.startsWith('/') ? payload.path : `/${payload.path}`;
        const url = `${baseUrl}${relPath}`;
        const headers: Record<string, string> = { ...(payload.headers || {}) };
        if (token && !headers.Authorization && !headers.authorization) {
          headers.Authorization = `Bearer ${token}`;
        }

        const controller = new AbortController();
        const timeoutMs = Math.max(2000, Math.min(120_000, payload.timeoutMs ?? 20_000));
        const timer = setTimeout(() => controller.abort(), timeoutMs);

        try {
          let body: Buffer | string | undefined;
          if (payload.bodyBytes) {
            body = Buffer.from(payload.bodyBytes);
          } else if (payload.bodyText !== undefined) {
            body = payload.bodyText;
          }

          const res = await fetch(url, {
            method: (payload.method || 'GET').toUpperCase(),
            headers,
            body,
            signal: controller.signal
          });

          const resHeaders: Record<string, string> = {};
          res.headers.forEach((v, k) => {
            resHeaders[k.toLowerCase()] = v;
          });

          const mode = payload.responseType || 'json';
          if (mode === 'bytes') {
            if (!res.ok) {
              const text = await res.text().catch(() => '');
              let json: unknown;
              try {
                json = JSON.parse(text);
              } catch {
                // non-json error
              }
              return { ok: false, status: res.status, headers: resHeaders, text, json };
            }
            const bytes = new Uint8Array(await res.arrayBuffer());
            return { ok: true, status: res.status, headers: resHeaders, bytes };
          }

          const text = await res.text();
          if (mode === 'text') {
            return { ok: res.ok, status: res.status, headers: resHeaders, text };
          }

          let json: unknown;
          try {
            json = text ? JSON.parse(text) : undefined;
          } catch {
            // ignore non-JSON body
          }
          return { ok: res.ok, status: res.status, headers: resHeaders, json, text };
        } finally {
          clearTimeout(timer);
        }
      } catch (err) {
        return {
          ok: false,
          status: 0,
          headers: {},
          error: err instanceof Error ? err.message : String(err)
        };
      }
    }
  );

  // User-chosen asset storage directories & per-category sync policies
  ipcMain.handle('storage-policy:get', async () => getFullStoragePolicyState());

  ipcMain.handle(
    'storage-policy:update',
    async (
      _evt,
      patch: Partial<Record<AssetCategory, Partial<AssetCategoryConfig>>>
    ) => {
      const cfg = await readAssetStorageConfig();
      for (const cat of VALID_CATEGORIES) {
        const p = patch?.[cat];
        if (!p) continue;
        if (p.policy && VALID_POLICIES.has(p.policy)) {
          cfg.rules[cat].policy = p.policy;
        }
        if (typeof p.localDir === 'string') {
          const clean = p.localDir.trim();
          cfg.rules[cat].localDir = clean;
          if (cat === 'mindmaps' && clean) {
            await mkdir(clean, { recursive: true });
            await setWorkspaceRoot(clean);
          }
        }
      }
      await writeAssetStorageConfig(cfg);
      return getFullStoragePolicyState();
    }
  );

  ipcMain.handle('storage-policy:choose-dir', async (evt, category: AssetCategory) => {
    if (!VALID_CATEGORIES.includes(category)) return null;
    const win = BrowserWindow.fromWebContents(evt.sender) ?? getWin();
    const curDir = await resolveAssetDirectory(category);
    const opts: Electron.OpenDialogOptions = {
      title: tMain('dialog.chooseAssetDirTitle'),
      defaultPath: curDir,
      properties: ['openDirectory', 'createDirectory']
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;
    const chosen = res.filePaths[0];
    await mkdir(chosen, { recursive: true });

    const cfg = await readAssetStorageConfig();
    cfg.rules[category].localDir = chosen;
    await writeAssetStorageConfig(cfg);
    if (category === 'mindmaps') {
      await setWorkspaceRoot(chosen);
    }
    return getFullStoragePolicyState();
  });

  ipcMain.handle('storage-policy:open-dir', async (_evt, category: AssetCategory) => {
    if (!VALID_CATEGORIES.includes(category)) return;
    const dir = await resolveAssetDirectory(category);
    await shell.openPath(dir);
  });

  // Local asset file read/write under user-chosen directories
  ipcMain.handle('storage-policy:read-json', async (_evt, category: 'markers' | 'themes') => {
    const dir = await resolveAssetDirectory(category);
    const fileName = category === 'markers' ? 'library.json' : 'themes.json';
    try {
      return await readFile(path.join(dir, fileName), 'utf8');
    } catch {
      return null;
    }
  });

  ipcMain.handle(
    'storage-policy:write-json',
    async (_evt, category: 'markers' | 'themes', jsonText: string) => {
      const dir = await resolveAssetDirectory(category);
      const fileName = category === 'markers' ? 'library.json' : 'themes.json';
      await atomicWriteText(path.join(dir, fileName), jsonText);
    }
  );

  ipcMain.handle('storage-policy:list-templates', async (): Promise<LocalTemplateMeta[]> => {
    const dir = await resolveAssetDirectory('templates');
    const out: LocalTemplateMeta[] = [];
    try {
      const entries = await readdir(dir, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isFile() || ent.name.startsWith('.') || !ent.name.toLowerCase().endsWith('.mm')) {
          continue;
        }
        const st = await stat(path.join(dir, ent.name));
        out.push({
          name: ent.name,
          title: ent.name.replace(/\.mm$/i, ''),
          size: st.size,
          updatedAt: st.mtime.toISOString()
        });
      }
    } catch {
      // ignore
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  });

  ipcMain.handle('storage-policy:read-template', async (_evt, name: string): Promise<string | null> => {
    const dir = await resolveAssetDirectory('templates');
    const safeName = sanitizeTemplateFileName(name);
    try {
      return await readFile(path.join(dir, safeName), 'utf8');
    } catch {
      return null;
    }
  });

  ipcMain.handle(
    'storage-policy:write-template',
    async (_evt, name: string, xmlContent: string): Promise<LocalTemplateMeta> => {
      const dir = await resolveAssetDirectory('templates');
      const safeName = sanitizeTemplateFileName(name);
      const target = path.join(dir, safeName);
      await atomicWriteText(target, xmlContent);
      const st = await stat(target);
      return {
        name: safeName,
        title: safeName.replace(/\.mm$/i, ''),
        size: st.size,
        updatedAt: st.mtime.toISOString()
      };
    }
  );

  ipcMain.handle('storage-policy:delete-template', async (_evt, name: string): Promise<boolean> => {
    const dir = await resolveAssetDirectory('templates');
    const safeName = sanitizeTemplateFileName(name);
    try {
      await rm(path.join(dir, safeName), { force: true });
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle(
    'storage-policy:list-snapshots',
    async (): Promise<LocalVersionSnapshotRecord[]> => {
      const dir = await resolveAssetDirectory('history');
      try {
        const raw = await readFile(path.join(dir, 'index.json'), 'utf8');
        const metas = JSON.parse(raw) as Array<Omit<LocalVersionSnapshotRecord, 'xmlContent'>>;
        if (!Array.isArray(metas)) return [];
        const results: LocalVersionSnapshotRecord[] = [];
        for (const m of metas) {
          if (!m?.id || !SAFE_ID_RE.test(m.id)) continue;
          try {
            const xmlContent = await readFile(path.join(dir, `${m.id}.mm`), 'utf8');
            results.push({ ...m, xmlContent });
          } catch {
            // skip missing file
          }
        }
        return results;
      } catch {
        return [];
      }
    }
  );

  ipcMain.handle(
    'storage-policy:save-snapshot',
    async (_evt, snap: LocalVersionSnapshotRecord): Promise<void> => {
      const dir = await resolveAssetDirectory('history');
      const safeId = SAFE_ID_RE.test(snap.id) ? snap.id : `snap_${randomBytes(6).toString('hex')}`;
      await atomicWriteText(path.join(dir, `${safeId}.mm`), snap.xmlContent);
      let existing: Array<Omit<LocalVersionSnapshotRecord, 'xmlContent'>> = [];
      try {
        const raw = await readFile(path.join(dir, 'index.json'), 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) existing = parsed;
      } catch {
        // empty index
      }
      const meta = {
        id: safeId,
        filePath: snap.filePath,
        docTitle: snap.docTitle,
        createdAt: snap.createdAt,
        topicCount: snap.topicCount,
        size: snap.size,
        ...(snap.source ? { source: snap.source } : {})
      };
      const next = [meta, ...existing.filter((x) => x.id !== safeId)].slice(0, 60);
      await atomicWriteText(path.join(dir, 'index.json'), JSON.stringify(next, null, 2));
    }
  );

  ipcMain.handle('storage-policy:delete-snapshot', async (_evt, id: string): Promise<void> => {
    if (!SAFE_ID_RE.test(id)) return;
    const dir = await resolveAssetDirectory('history');
    try {
      const raw = await readFile(path.join(dir, 'index.json'), 'utf8');
      const parsed = JSON.parse(raw) as Array<{ id: string }>;
      if (Array.isArray(parsed)) {
        const next = parsed.filter((x) => x.id !== id);
        await atomicWriteText(path.join(dir, 'index.json'), JSON.stringify(next, null, 2));
      }
    } catch {
      // ignore
    }
    await rm(path.join(dir, `${id}.mm`), { force: true }).catch(() => {});
  });

  ipcMain.handle('storage-policy:clear-snapshots', async (): Promise<void> => {
    const dir = await resolveAssetDirectory('history');
    try {
      const raw = await readFile(path.join(dir, 'index.json'), 'utf8');
      const parsed = JSON.parse(raw) as Array<{ id: string }>;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item?.id && SAFE_ID_RE.test(item.id)) {
            await rm(path.join(dir, `${item.id}.mm`), { force: true }).catch(() => {});
          }
        }
      }
    } catch {
      // ignore
    }
    await atomicWriteText(path.join(dir, 'index.json'), '[]');
  });

  // Server-Managed AI Streaming Proxy (Desktop -> Self-Hosted /api/ai/chat)
  ipcMain.handle(
    'remote:ai-stream',
    async (
      evt,
      requestId: string,
      payload: {
        serverId: string;
        config: Record<string, unknown>;
        messages: Array<{
          role: 'system' | 'user' | 'assistant';
          content:
            | string
            | Array<
                | { type: 'text'; text: string }
                | { type: 'image'; mimeType: string; base64: string }
              >;
        }>;
        protocol: 'openai' | 'anthropic';
      }
    ) => {
      const sendEvent = (evPayload: {
        requestId: string;
        type: 'delta' | 'done' | 'error';
        chunk?: string;
        fullText?: string;
        error?: string;
      }) => {
        if (!evt.sender.isDestroyed()) {
          evt.sender.send('ai:stream-event', evPayload);
          return;
        }
        const win = getWin();
        if (win && !win.isDestroyed()) {
          win.webContents.send('ai:stream-event', evPayload);
        }
      };

      const controller = new AbortController();
      activeRemoteAiRequests.set(requestId, controller);
      let accumulated = '';

      try {
        const creds = await getDecryptedServerCredentials(payload.serverId);
        if (!creds) {
          sendEvent({ requestId, type: 'error', error: tMain('remote.profileNotFound') });
          return;
        }
        const headers: Record<string, string> = {
          'Content-Type': 'application/json'
        };
        if (creds.token) {
          headers.Authorization = `Bearer ${creds.token}`;
        }

        const res = await fetch(`${creds.baseUrl}/api/ai/chat`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            config: payload.config,
            messages: payload.messages,
            stream: true
          }),
          signal: controller.signal
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          sendEvent({
            requestId,
            type: 'error',
            error: `HTTP ${res.status}${errText ? `: ${errText.slice(0, 200)}` : ''}`
          });
          return;
        }

        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json') || !res.body) {
          const json = await res.json();
          const text = extractRemoteAiNonStreamText(payload.protocol, json);
          if (text) sendEvent({ requestId, type: 'delta', chunk: text });
          sendEvent({ requestId, type: 'done', fullText: text });
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            const parsed = parseRemoteAiSseLine(payload.protocol, line);
            if (!parsed) continue;
            if (parsed.error) {
              sendEvent({ requestId, type: 'error', error: parsed.error });
              return;
            }
            if (parsed.delta) {
              accumulated += parsed.delta;
              sendEvent({ requestId, type: 'delta', chunk: parsed.delta });
            }
          }
        }

        if (buffer.trim()) {
          const parsed = parseRemoteAiSseLine(payload.protocol, buffer);
          if (parsed?.error) {
            sendEvent({ requestId, type: 'error', error: parsed.error });
            return;
          }
          if (parsed?.delta) {
            accumulated += parsed.delta;
            sendEvent({ requestId, type: 'delta', chunk: parsed.delta });
          }
        }

        sendEvent({ requestId, type: 'done', fullText: accumulated });
      } catch (err) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        sendEvent({
          requestId,
          type: 'error',
          error: isAbort ? 'Aborted' : err instanceof Error ? err.message : String(err)
        });
      } finally {
        activeRemoteAiRequests.delete(requestId);
      }
    }
  );

  ipcMain.handle('remote:ai-abort', (_evt, requestId: string) => {
    const controller = activeRemoteAiRequests.get(requestId);
    if (controller) {
      controller.abort();
      activeRemoteAiRequests.delete(requestId);
    }
  });

  // Live SSE Event Stream Subscription (Desktop -> Self-Hosted GET /api/events)
  const stopSseStream = () => {
    sseActiveKey = '';
    if (sseReconnectTimer) {
      clearTimeout(sseReconnectTimer);
      sseReconnectTimer = null;
    }
    if (sseAbortController) {
      sseAbortController.abort();
      sseAbortController = null;
    }
  };

  const broadcastRemoteEvent = (eventPayload: unknown) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send('remote:event', eventPayload);
      }
    }
  };

  const connectSseLoop = async (
    serverId: string,
    clientId: string,
    spaceId: string | undefined,
    key: string,
    retryDelayMs = 2000
  ) => {
    if (sseActiveKey !== key) return;
    const creds = await getDecryptedServerCredentials(serverId);
    if (!creds || sseActiveKey !== key) return;

    const controller = new AbortController();
    sseAbortController = controller;

    try {
      const headers: Record<string, string> = {
        Accept: 'text/event-stream',
        'X-MindFlowy-Client-Id': clientId
      };
      if (spaceId) headers['X-MindFlowy-Space-Id'] = spaceId;
      if (creds.token) headers.Authorization = `Bearer ${creds.token}`;

      const qs = new URLSearchParams({ clientId });
      if (spaceId) qs.set('spaceId', spaceId);

      const res = await fetch(`${creds.baseUrl}/api/events?${qs.toString()}`, {
        method: 'GET',
        headers,
        signal: controller.signal
      });

      if (!res.ok || !res.body) {
        if (res.status === 401 || res.status === 403) {
          stopSseStream();
          return;
        }
        throw new Error(`SSE HTTP ${res.status}`);
      }

      retryDelayMs = 2000;
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (sseActiveKey === key) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const jsonText = trimmed.slice(5).trim();
          if (!jsonText) continue;
          try {
            const parsed = JSON.parse(jsonText);
            broadcastRemoteEvent({ serverId, spaceId: spaceId || null, event: parsed });
          } catch {
            // ignore malformed event frame
          }
        }
      }
    } catch {
      // reconnect below if still active
    } finally {
      if (sseAbortController === controller) {
        sseAbortController = null;
      }
    }

    if (sseActiveKey === key) {
      const nextDelay = Math.min(20_000, retryDelayMs * 2);
      sseReconnectTimer = setTimeout(() => {
        void connectSseLoop(serverId, clientId, spaceId, key, nextDelay);
      }, retryDelayMs);
    }
  };

  ipcMain.handle(
    'remote:events-start',
    async (_evt, serverId: string, clientId: string, spaceId?: string | null) => {
      const cleanSpace = spaceId?.trim() || undefined;
      const key = `${serverId}:${clientId}:${cleanSpace || ''}`;
      if (sseActiveKey === key) return;
      stopSseStream();
      sseActiveKey = key;
      void connectSseLoop(serverId, clientId, cleanSpace, key, 2000);
    }
  );

  ipcMain.handle('remote:events-stop', () => {
    stopSseStream();
  });

  ipcMain.handle('app:open-external', async (_evt, rawUrl: string) => {
    try {
      const u = new URL(rawUrl);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        await shell.openExternal(u.toString());
        return true;
      }
    } catch {
      // ignore invalid URL
    }
    return false;
  });
}
