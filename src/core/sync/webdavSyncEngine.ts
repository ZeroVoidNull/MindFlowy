import type { WebDavClient, WebDavRemoteItem } from './webdavClient';

export interface WebDavLocalEntry {
  relPath: string;
  hash: string;
  size: number;
  updatedAt: string;
}

export interface WebDavManifestEntry {
  localHash: string;
  remoteEtag: string;
  remoteLastModified?: string;
  size?: number;
  syncedAt: string;
}

export interface WebDavSyncManifest {
  version: 1;
  updatedAt: string;
  entries: Record<string, WebDavManifestEntry>;
}

export type WebDavSyncActionKind =
  | 'upload'
  | 'download'
  | 'delete-local'
  | 'delete-remote'
  | 'conflict';

export interface WebDavSyncAction {
  kind: WebDavSyncActionKind;
  relPath: string;
  reason: string;
  localHash?: string;
  remoteEtag?: string;
  remoteLastModified?: string;
  remoteSize?: number;
}

export interface WebDavSyncConflict {
  relPath: string;
  conflictCopyRelPath: string;
}

export interface WebDavSyncResult {
  ok: boolean;
  nextManifest: WebDavSyncManifest;
  uploaded: string[];
  downloaded: string[];
  conflicts: WebDavSyncConflict[];
  deleted: {
    local: string[];
    remote: string[];
  };
  errors: string[];
  syncedAt: string;
}

export interface WebDavLocalIO {
  listLocalFiles(): Promise<WebDavLocalEntry[]>;
  readLocalFile(relPath: string): Promise<Uint8Array>;
  writeLocalFile(relPath: string, content: Uint8Array): Promise<void>;
  deleteLocalFile(relPath: string): Promise<void>;
  hashContent(content: Uint8Array): Promise<string> | string;
}

export interface WebDavSyncOptions {
  now?: () => Date;
  subPath?: string;
  filterRelPath?: (relPath: string) => boolean;
}

export function createEmptyWebDavManifest(now = new Date()): WebDavSyncManifest {
  return {
    version: 1,
    updatedAt: now.toISOString(),
    entries: {}
  };
}

/**
 * Generates a deterministic, non-destructive conflict copy path alongside the original file.
 * Example: `docs/roadmap.mm` -> `docs/roadmap.conflict-20260501-123045.mm`
 */
export function buildWebDavConflictPath(relPath: string, now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = [
    now.getUTCFullYear(),
    pad(now.getUTCMonth() + 1),
    pad(now.getUTCDate()),
    '-',
    pad(now.getUTCHours()),
    pad(now.getUTCMinutes()),
    pad(now.getUTCSeconds())
  ].join('');

  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const slashIdx = normalized.lastIndexOf('/');
  const dir = slashIdx >= 0 ? normalized.slice(0, slashIdx) : '';
  const base = slashIdx >= 0 ? normalized.slice(slashIdx + 1) : normalized;
  const dotIdx = base.lastIndexOf('.');
  const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  const ext = dotIdx > 0 ? base.slice(dotIdx) : '';
  const conflictName = `${stem}.conflict-${stamp}${ext}`;
  return dir ? `${dir}/${conflictName}` : conflictName;
}

function hasRemoteChanged(
  remote: WebDavRemoteItem,
  prev: WebDavManifestEntry
): boolean {
  if (remote.etag && prev.remoteEtag) {
    return remote.etag !== prev.remoteEtag;
  }
  if (remote.lastModified && prev.remoteLastModified && remote.lastModified !== prev.remoteLastModified) {
    return true;
  }
  if (prev.size !== undefined && remote.size !== prev.size) {
    return true;
  }
  // If neither side has an etag and metadata differs or is absent, treat conservatively as changed only if metadata disagrees
  return Boolean(remote.etag !== prev.remoteEtag);
}

/**
 * Deterministic 3-way manifest-based planner for WebDAV bidirectional sync.
 *
 * Zero-data-loss guarantees:
 * - If both sides changed since `prevManifest`, emits `conflict` so executor preserves local
 *   and saves remote as a non-destructive conflict copy.
 * - If one side deleted a file while the other side modified it, the modified version wins.
 */
export function planWebDavSync(
  localEntries: WebDavLocalEntry[],
  remoteEntries: WebDavRemoteItem[],
  prevManifest?: WebDavSyncManifest | null
): WebDavSyncAction[] {
  const localMap = new Map<string, WebDavLocalEntry>();
  for (const item of localEntries) {
    localMap.set(item.relPath, item);
  }

  const remoteMap = new Map<string, WebDavRemoteItem>();
  for (const item of remoteEntries) {
    if (item.isDirectory) continue;
    remoteMap.set(item.relPath, item);
  }

  const prevEntries = prevManifest?.entries ?? {};
  const allPaths = new Set<string>([
    ...localMap.keys(),
    ...remoteMap.keys(),
    ...Object.keys(prevEntries)
  ]);

  const actions: WebDavSyncAction[] = [];

  for (const relPath of Array.from(allPaths).sort((a, b) => a.localeCompare(b))) {
    const local = localMap.get(relPath);
    const remote = remoteMap.get(relPath);
    const prev = prevEntries[relPath];

    // Case 1: Present on both sides
    if (local && remote) {
      if (prev) {
        const localChanged = local.hash !== prev.localHash;
        const remoteChanged = hasRemoteChanged(remote, prev);

        if (!localChanged && !remoteChanged) {
          continue;
        }
        if (localChanged && !remoteChanged) {
          actions.push({
            kind: 'upload',
            relPath,
            reason: 'local-modified',
            localHash: local.hash,
            remoteEtag: remote.etag,
            remoteLastModified: remote.lastModified,
            remoteSize: remote.size
          });
          continue;
        }
        if (!localChanged && remoteChanged) {
          actions.push({
            kind: 'download',
            relPath,
            reason: 'remote-modified',
            localHash: local.hash,
            remoteEtag: remote.etag,
            remoteLastModified: remote.lastModified,
            remoteSize: remote.size
          });
          continue;
        }
        actions.push({
          kind: 'conflict',
          relPath,
          reason: 'both-modified',
          localHash: local.hash,
          remoteEtag: remote.etag,
          remoteLastModified: remote.lastModified,
          remoteSize: remote.size
        });
        continue;
      }

      // No previous manifest entry (initial sync): if server etag matches local hash, already identical
      if (local.hash && remote.etag && local.hash === remote.etag) {
        continue;
      }

      actions.push({
        kind: 'conflict',
        relPath,
        reason: 'both-present-without-baseline',
        localHash: local.hash,
        remoteEtag: remote.etag,
        remoteLastModified: remote.lastModified,
        remoteSize: remote.size
      });
      continue;
    }

    // Case 2: Present locally only
    if (local && !remote) {
      if (prev && local.hash === prev.localHash) {
        actions.push({
          kind: 'delete-local',
          relPath,
          reason: 'deleted-remotely',
          localHash: local.hash
        });
      } else {
        actions.push({
          kind: 'upload',
          relPath,
          reason: prev ? 'local-modified-vs-remote-delete' : 'created-locally',
          localHash: local.hash
        });
      }
      continue;
    }

    // Case 3: Present remotely only
    if (!local && remote) {
      if (prev && !hasRemoteChanged(remote, prev)) {
        actions.push({
          kind: 'delete-remote',
          relPath,
          reason: 'deleted-locally',
          remoteEtag: remote.etag,
          remoteLastModified: remote.lastModified,
          remoteSize: remote.size
        });
      } else {
        actions.push({
          kind: 'download',
          relPath,
          reason: prev ? 'remote-modified-vs-local-delete' : 'created-remotely',
          remoteEtag: remote.etag,
          remoteLastModified: remote.lastModified,
          remoteSize: remote.size
        });
      }
      continue;
    }

    // Case 4: Absent on both sides -> no action, stale manifest entry pruned on execute
  }

  return actions;
}

/**
 * Executes a full 3-way WebDAV sync pass against a local IO adapter and WebDAV client.
 */
export async function executeWebDavSync(
  io: WebDavLocalIO,
  client: WebDavClient,
  prevManifest?: WebDavSyncManifest | null,
  opts?: WebDavSyncOptions
): Promise<WebDavSyncResult> {
  const nowFn = opts?.now ?? (() => new Date());
  const filterFn = opts?.filterRelPath;
  const startedAt = nowFn().toISOString();

  const [rawLocal, rawRemote] = await Promise.all([
    io.listLocalFiles(),
    client.listFilesRecursive(opts?.subPath)
  ]);

  const localEntries = filterFn
    ? rawLocal.filter((e) => filterFn(e.relPath))
    : rawLocal;
  const remoteEntries = filterFn
    ? rawRemote.filter((e) => !e.isDirectory && filterFn(e.relPath))
    : rawRemote.filter((e) => !e.isDirectory);

  const localMap = new Map(localEntries.map((e) => [e.relPath, e]));
  const remoteMap = new Map(remoteEntries.map((e) => [e.relPath, e]));

  const actions = planWebDavSync(localEntries, remoteEntries, prevManifest);

  const nextEntries: Record<string, WebDavManifestEntry> = {};
  const prevEntries = prevManifest?.entries ?? {};

  // Seed nextManifest with files still present and unchanged on both sides
  for (const [relPath, local] of localMap.entries()) {
    const remote = remoteMap.get(relPath);
    if (!remote) continue;
    const prev = prevEntries[relPath];
    if (prev && local.hash === prev.localHash && !hasRemoteChanged(remote, prev)) {
      nextEntries[relPath] = { ...prev };
    } else if (!prev && local.hash && remote.etag && local.hash === remote.etag) {
      nextEntries[relPath] = {
        localHash: local.hash,
        remoteEtag: remote.etag,
        remoteLastModified: remote.lastModified,
        size: local.size,
        syncedAt: startedAt
      };
    }
  }

  const uploaded: string[] = [];
  const downloaded: string[] = [];
  const conflicts: WebDavSyncConflict[] = [];
  const deletedLocal: string[] = [];
  const deletedRemote: string[] = [];
  const errors: string[] = [];
  const uploadsMissingEtag = new Set<string>();

  for (const action of actions) {
    try {
      if (action.kind === 'upload') {
        const bytes = await io.readLocalFile(action.relPath);
        const hash = await io.hashContent(bytes);
        const putRes = await client.uploadFile(action.relPath, bytes);
        const stamp = nowFn().toISOString();
        nextEntries[action.relPath] = {
          localHash: hash,
          remoteEtag: putRes.etag ?? '',
          size: bytes.byteLength,
          syncedAt: stamp
        };
        if (!putRes.etag) {
          uploadsMissingEtag.add(action.relPath);
        }
        uploaded.push(action.relPath);
        continue;
      }

      if (action.kind === 'download') {
        const bytes = await client.downloadFile(action.relPath);
        await io.writeLocalFile(action.relPath, bytes);
        const hash = await io.hashContent(bytes);
        nextEntries[action.relPath] = {
          localHash: hash,
          remoteEtag: action.remoteEtag ?? '',
          remoteLastModified: action.remoteLastModified,
          size: bytes.byteLength,
          syncedAt: nowFn().toISOString()
        };
        downloaded.push(action.relPath);
        continue;
      }

      if (action.kind === 'delete-local') {
        await io.deleteLocalFile(action.relPath);
        delete nextEntries[action.relPath];
        deletedLocal.push(action.relPath);
        continue;
      }

      if (action.kind === 'delete-remote') {
        await client.deleteFile(action.relPath);
        delete nextEntries[action.relPath];
        deletedRemote.push(action.relPath);
        continue;
      }

      if (action.kind === 'conflict') {
        const remoteBytes = await client.downloadFile(action.relPath);
        const remoteHash = await io.hashContent(remoteBytes);

        // If contents are actually byte-identical (e.g. initial sync), reconcile cleanly without conflict copy
        if (action.localHash && remoteHash === action.localHash) {
          nextEntries[action.relPath] = {
            localHash: action.localHash,
            remoteEtag: action.remoteEtag ?? '',
            remoteLastModified: action.remoteLastModified,
            size: remoteBytes.byteLength,
            syncedAt: nowFn().toISOString()
          };
          continue;
        }

        // Preserve local version intact and save remote version alongside as a conflict copy
        const conflictCopyRelPath = buildWebDavConflictPath(action.relPath, nowFn());
        await io.writeLocalFile(conflictCopyRelPath, remoteBytes);
        conflicts.push({
          relPath: action.relPath,
          conflictCopyRelPath
        });
        // Keep previous manifest baseline (if any) so user remains aware until resolved
        if (prevEntries[action.relPath]) {
          nextEntries[action.relPath] = { ...prevEntries[action.relPath] };
        }
      }
    } catch (err) {
      errors.push(
        `${action.relPath}: ${err instanceof Error ? err.message : String(err)}`
      );
      if (prevEntries[action.relPath]) {
        nextEntries[action.relPath] = { ...prevEntries[action.relPath] };
      }
    }
  }

  // Some WebDAV servers omit ETag in PUT responses; refresh listing once to populate exact remote ETags
  if (uploadsMissingEtag.size > 0) {
    try {
      const refreshed = await client.listFilesRecursive(opts?.subPath);
      const refreshedMap = new Map(refreshed.map((r) => [r.relPath, r]));
      for (const relPath of uploadsMissingEtag) {
        const meta = refreshedMap.get(relPath);
        const entry = nextEntries[relPath];
        if (meta && entry) {
          entry.remoteEtag = meta.etag;
          entry.remoteLastModified = meta.lastModified;
          entry.size = meta.size || entry.size;
        }
      }
    } catch {
      // Non-fatal: manifest already recorded localHash and size
    }
  }

  const syncedAt = nowFn().toISOString();
  const nextManifest: WebDavSyncManifest = {
    version: 1,
    updatedAt: syncedAt,
    entries: nextEntries
  };

  return {
    ok: errors.length === 0,
    nextManifest,
    uploaded,
    downloaded,
    conflicts,
    deleted: {
      local: deletedLocal,
      remote: deletedRemote
    },
    errors,
    syncedAt
  };
}
