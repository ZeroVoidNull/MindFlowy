import { app, ipcMain, shell } from 'electron';
import { tMain } from '../i18n';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  planBidirectionalSync,
  type SyncBaselineMap,
  type SyncManifestItem,
  type SyncRunSummary
} from '../../src/core/sync/syncPlanner';
import {
  getDecryptedServerCredentials,
  resolveAssetDirectory
} from './remoteServerHandlers';

const ALLOWED_EXTS = ['.mm', '.xmind', '.opml', '.canvas', '.md', '.mmap', '.mmd', '.mfenc'];
const SAFE_SERVER_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;

const runningSyncByServer = new Set<string>();
const lastSummaryByServer = new Map<string, SyncRunSummary>();

function sha256Hex(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

function getBaselineFilePath(serverId: string): string {
  const safeId = SAFE_SERVER_ID_RE.test(serverId) ? serverId : 'default';
  return path.join(app.getPath('userData'), 'sync-baselines', `${safeId}.json`);
}

async function readBaseline(serverId: string): Promise<SyncBaselineMap> {
  try {
    const raw = await readFile(getBaselineFilePath(serverId), 'utf8');
    const parsed = JSON.parse(raw) as SyncBaselineMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function writeBaseline(serverId: string, map: SyncBaselineMap): Promise<void> {
  const target = getBaselineFilePath(serverId);
  await mkdir(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, JSON.stringify(map, null, 2), 'utf8');
  await rename(tmp, target);
}

async function atomicWriteLocal(targetPath: string, data: Buffer): Promise<void> {
  await mkdir(path.dirname(targetPath), { recursive: true });
  const tmp = `${targetPath}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, targetPath);
}

function resolveSafeLocalPath(rootDir: string, relPath: string): string {
  const clean = relPath.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const segments = clean.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..' || seg.includes('..')) {
      throw new Error(tMain('sync.invalidPath', { path: relPath }));
    }
  }
  const base = path.resolve(rootDir);
  const resolved = path.resolve(base, ...segments);
  if (!resolved.startsWith(base + path.sep)) {
    throw new Error(tMain('sync.pathOutOfBounds', { path: relPath }));
  }
  return resolved;
}

async function scanLocalMindmaps(rootDir: string): Promise<SyncManifestItem[]> {
  const items: SyncManifestItem[] = [];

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
        } else if (ent.isFile()) {
          const lower = ent.name.toLowerCase();
          if (!ALLOWED_EXTS.some((ext) => lower.endsWith(ext))) continue;
          const [st, buf] = await Promise.all([stat(abs), readFile(abs)]);
          items.push({
            relPath: rel,
            size: st.size,
            updatedAt: st.mtime.toISOString(),
            etag: sha256Hex(buf)
          });
        }
      } catch {
        // skip unreadable file
      }
    }
  }

  await mkdir(rootDir, { recursive: true });
  await walk(rootDir, '', 0);
  return items;
}

function buildConflictCopyRelPath(relPath: string): string {
  const now = new Date();
  const stamp = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
  const ext = path.extname(relPath);
  const stem = ext ? relPath.slice(0, -ext.length) : relPath;
  return `${stem} (${tMain('sync.conflictCopyLabel')} ${stamp})${ext || '.mm'}`;
}

export function registerSyncEngineHandlers(): void {
  ipcMain.handle('sync:get-last-summary', (_evt, serverId: string) => {
    return lastSummaryByServer.get(serverId) || null;
  });

  ipcMain.handle(
    'sync:run-mindmaps',
    async (_evt, serverId: string, clientId?: string): Promise<SyncRunSummary> => {
      const nowIso = new Date().toISOString();
      if (!serverId) {
        return {
          ok: false,
          syncedAt: nowIso,
          uploaded: [],
          downloaded: [],
          deletedLocal: [],
          deletedRemote: [],
          conflicts: [],
          errors: [tMain('sync.missingServerId')]
        };
      }

      if (runningSyncByServer.has(serverId)) {
        return {
          ok: true,
          skipped: true,
          syncedAt: nowIso,
          uploaded: [],
          downloaded: [],
          deletedLocal: [],
          deletedRemote: [],
          conflicts: [],
          errors: []
        };
      }

      runningSyncByServer.add(serverId);
      const summary: SyncRunSummary = {
        ok: true,
        syncedAt: nowIso,
        uploaded: [],
        downloaded: [],
        deletedLocal: [],
        deletedRemote: [],
        conflicts: [],
        errors: []
      };

      try {
        const creds = await getDecryptedServerCredentials(serverId);
        if (!creds) {
          summary.ok = false;
          summary.errors.push(tMain('remote.profileNotFound'));
          return summary;
        }

        const baseHeaders: Record<string, string> = {};
        if (creds.token) baseHeaders.Authorization = `Bearer ${creds.token}`;
        if (clientId) baseHeaders['X-MindFlowy-Client-Id'] = clientId;

        const localRoot = await resolveAssetDirectory('mindmaps');
        const [localEntries, manifestRes, baseline] = await Promise.all([
          scanLocalMindmaps(localRoot),
          fetch(`${creds.baseUrl}/api/sync/manifest`, { method: 'GET', headers: baseHeaders }),
          readBaseline(serverId)
        ]);

        if (!manifestRes.ok) {
          summary.ok = false;
          summary.errors.push(tMain('sync.fetchManifestFailed', { status: manifestRes.status }));
          return summary;
        }

        const manifestJson = (await manifestRes.json()) as { entries?: SyncManifestItem[] };
        const remoteEntries = Array.isArray(manifestJson.entries) ? manifestJson.entries : [];

        const actions = planBidirectionalSync(localEntries, remoteEntries, baseline);
        const nextBaseline: SyncBaselineMap = { ...baseline };
        const syncedStamp = new Date().toISOString();

        for (const action of actions) {
          try {
            if (action.kind === 'noop') {
              if (action.localEtag && action.remoteEtag) {
                nextBaseline[action.relPath] = { etag: action.localEtag, syncedAt: syncedStamp };
              } else {
                delete nextBaseline[action.relPath];
              }
              continue;
            }

            if (action.kind === 'upload') {
              const absPath = resolveSafeLocalPath(localRoot, action.relPath);
              const buf = await readFile(absPath);
              const uploadHeaders: Record<string, string> = {
                ...baseHeaders,
                'Content-Type': 'application/octet-stream'
              };
              if (action.expectedRemoteEtag) {
                uploadHeaders['If-Match'] = `"${action.expectedRemoteEtag}"`;
              }
              const putRes = await fetch(
                `${creds.baseUrl}/api/files/${encodeURIComponent(action.relPath)}`,
                {
                  method: 'PUT',
                  headers: uploadHeaders,
                  body: buf
                }
              );

              if (putRes.status === 409) {
                // Concurrent remote update happened right during sync -> fall back to conflict copy
                const remoteGet = await fetch(
                  `${creds.baseUrl}/api/files/${encodeURIComponent(action.relPath)}`,
                  { method: 'GET', headers: baseHeaders }
                );
                if (remoteGet.ok) {
                  const remoteBuf = Buffer.from(await remoteGet.arrayBuffer());
                  const copyRel = buildConflictCopyRelPath(action.relPath);
                  await atomicWriteLocal(resolveSafeLocalPath(localRoot, copyRel), remoteBuf);
                  summary.conflicts.push({
                    relPath: action.relPath,
                    conflictCopyRelPath: copyRel
                  });
                }
                continue;
              }

              if (!putRes.ok) {
                summary.errors.push(tMain('sync.uploadFailed', { path: action.relPath, status: putRes.status }));
                continue;
              }
              const putJson = (await putRes.json().catch(() => ({}))) as { etag?: string };
              nextBaseline[action.relPath] = {
                etag: putJson.etag || sha256Hex(buf),
                syncedAt: syncedStamp
              };
              summary.uploaded.push(action.relPath);
              continue;
            }

            if (action.kind === 'download') {
              const getRes = await fetch(
                `${creds.baseUrl}/api/files/${encodeURIComponent(action.relPath)}`,
                { method: 'GET', headers: baseHeaders }
              );
              if (!getRes.ok) {
                summary.errors.push(tMain('sync.downloadFailed', { path: action.relPath, status: getRes.status }));
                continue;
              }
              const buf = Buffer.from(await getRes.arrayBuffer());
              const absPath = resolveSafeLocalPath(localRoot, action.relPath);
              await atomicWriteLocal(absPath, buf);
              nextBaseline[action.relPath] = {
                etag: sha256Hex(buf),
                syncedAt: syncedStamp
              };
              summary.downloaded.push(action.relPath);
              continue;
            }

            if (action.kind === 'delete-remote') {
              const delRes = await fetch(
                `${creds.baseUrl}/api/files/${encodeURIComponent(action.relPath)}`,
                { method: 'DELETE', headers: baseHeaders }
              );
              if (delRes.ok || delRes.status === 404) {
                delete nextBaseline[action.relPath];
                summary.deletedRemote.push(action.relPath);
              } else {
                summary.errors.push(tMain('sync.deleteRemoteFailed', { path: action.relPath, status: delRes.status }));
              }
              continue;
            }

            if (action.kind === 'delete-local') {
              const absPath = resolveSafeLocalPath(localRoot, action.relPath);
              try {
                await shell.trashItem(absPath);
              } catch {
                await rm(absPath, { force: true });
              }
              delete nextBaseline[action.relPath];
              summary.deletedLocal.push(action.relPath);
              continue;
            }

            if (action.kind === 'conflict') {
              // Preserve local file intact and save remote version alongside as a conflict copy
              const getRes = await fetch(
                `${creds.baseUrl}/api/files/${encodeURIComponent(action.relPath)}`,
                { method: 'GET', headers: baseHeaders }
              );
              if (!getRes.ok) {
                summary.errors.push(tMain('sync.fetchConflictFailed', { path: action.relPath }));
                continue;
              }
              const remoteBuf = Buffer.from(await getRes.arrayBuffer());
              const copyRel = buildConflictCopyRelPath(action.relPath);
              await atomicWriteLocal(resolveSafeLocalPath(localRoot, copyRel), remoteBuf);
              summary.conflicts.push({
                relPath: action.relPath,
                conflictCopyRelPath: copyRel
              });
            }
          } catch (err) {
            summary.errors.push(
              `${action.relPath}: ${err instanceof Error ? err.message : String(err)}`
            );
          }
        }

        await writeBaseline(serverId, nextBaseline);
        summary.syncedAt = new Date().toISOString();
        summary.ok = summary.errors.length === 0;
        lastSummaryByServer.set(serverId, summary);
        return summary;
      } catch (err) {
        summary.ok = false;
        summary.errors.push(err instanceof Error ? err.message : String(err));
        return summary;
      } finally {
        runningSyncByServer.delete(serverId);
      }
    }
  );
}
