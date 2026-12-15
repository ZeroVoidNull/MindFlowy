export interface SyncManifestItem {
  relPath: string;
  etag: string;
  size: number;
  updatedAt: string;
}

export interface SyncBaselineEntry {
  etag: string;
  syncedAt: string;
}

export type SyncBaselineMap = Record<string, SyncBaselineEntry>;

export type SyncActionKind =
  | 'upload'
  | 'download'
  | 'delete-local'
  | 'delete-remote'
  | 'conflict'
  | 'noop';

export interface SyncPlanAction {
  relPath: string;
  kind: SyncActionKind;
  localEtag?: string;
  remoteEtag?: string;
  baselineEtag?: string;
  /** Passed as If-Match when updating an existing remote file */
  expectedRemoteEtag?: string;
  reason: string;
}

export interface SyncRunSummary {
  ok: boolean;
  skipped?: boolean;
  syncedAt: string;
  uploaded: string[];
  downloaded: string[];
  deletedLocal: string[];
  deletedRemote: string[];
  conflicts: Array<{ relPath: string; conflictCopyRelPath: string }>;
  errors: string[];
}

/**
 * Pure 3-way bidirectional file sync planner (Local-First).
 *
 * Guarantees zero silent data loss:
 * - If one side deleted a file while the other side modified it, the modified copy wins.
 * - If both sides modified the file concurrently (or both created differing files with the same path),
 *   emits 'conflict' so the executor preserves both versions safely.
 */
export function planBidirectionalSync(
  localEntries: SyncManifestItem[],
  remoteEntries: SyncManifestItem[],
  baseline: SyncBaselineMap
): SyncPlanAction[] {
  const localMap = new Map<string, SyncManifestItem>();
  for (const item of localEntries) {
    localMap.set(item.relPath, item);
  }
  const remoteMap = new Map<string, SyncManifestItem>();
  for (const item of remoteEntries) {
    remoteMap.set(item.relPath, item);
  }

  const allPaths = new Set<string>([
    ...localMap.keys(),
    ...remoteMap.keys(),
    ...Object.keys(baseline)
  ]);

  const actions: SyncPlanAction[] = [];

  for (const relPath of Array.from(allPaths).sort((a, b) => a.localeCompare(b))) {
    const local = localMap.get(relPath);
    const remote = remoteMap.get(relPath);
    const base = baseline[relPath];

    // Case 1: Present on both sides
    if (local && remote) {
      if (local.etag === remote.etag) {
        actions.push({
          relPath,
          kind: 'noop',
          localEtag: local.etag,
          remoteEtag: remote.etag,
          baselineEtag: base?.etag,
          reason: 'identical'
        });
        continue;
      }

      if (base) {
        const localChanged = local.etag !== base.etag;
        const remoteChanged = remote.etag !== base.etag;
        if (localChanged && !remoteChanged) {
          actions.push({
            relPath,
            kind: 'upload',
            localEtag: local.etag,
            remoteEtag: remote.etag,
            baselineEtag: base.etag,
            expectedRemoteEtag: remote.etag,
            reason: 'local-modified'
          });
          continue;
        }
        if (!localChanged && remoteChanged) {
          actions.push({
            relPath,
            kind: 'download',
            localEtag: local.etag,
            remoteEtag: remote.etag,
            baselineEtag: base.etag,
            reason: 'remote-modified'
          });
          continue;
        }
      }

      actions.push({
        relPath,
        kind: 'conflict',
        localEtag: local.etag,
        remoteEtag: remote.etag,
        baselineEtag: base?.etag,
        reason: base ? 'both-modified' : 'diverged-without-baseline'
      });
      continue;
    }

    // Case 2: Present locally only
    if (local && !remote) {
      if (base && local.etag === base.etag) {
        // Unchanged locally since last sync, deleted remotely -> trash local copy
        actions.push({
          relPath,
          kind: 'delete-local',
          localEtag: local.etag,
          baselineEtag: base.etag,
          reason: 'deleted-remotely'
        });
      } else {
        // New local file OR modified locally while deleted remotely -> keep local by uploading
        actions.push({
          relPath,
          kind: 'upload',
          localEtag: local.etag,
          baselineEtag: base?.etag,
          reason: base ? 'local-modified-vs-remote-delete' : 'created-locally'
        });
      }
      continue;
    }

    // Case 3: Present remotely only
    if (!local && remote) {
      if (base && remote.etag === base.etag) {
        // Unchanged remotely since last sync, deleted locally -> delete remote copy
        actions.push({
          relPath,
          kind: 'delete-remote',
          remoteEtag: remote.etag,
          baselineEtag: base.etag,
          reason: 'deleted-locally'
        });
      } else {
        // New remote file OR modified remotely while deleted locally -> keep remote by downloading
        actions.push({
          relPath,
          kind: 'download',
          remoteEtag: remote.etag,
          baselineEtag: base?.etag,
          reason: base ? 'remote-modified-vs-local-delete' : 'created-remotely'
        });
      }
      continue;
    }

    // Case 4: Deleted on both sides (only stale baseline entry) -> clean up via noop
    actions.push({
      relPath,
      kind: 'noop',
      baselineEtag: base?.etag,
      reason: 'deleted-both-sides'
    });
  }

  return actions;
}
