import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryAuditLogs } from '../server/audit';
import { createMindFlowyHandler } from '../server/index';
import { InvalidPathError, restoreTrashEntry } from '../server/storage';
import { createEmptyWorkbook } from '../src/core/model/factory';
import {
  computeSimpleContentHash,
  pruneVersionSnapshots,
  shouldTakeAutoSnapshot
} from '../src/core/model/snapshotPolicy';
import { BrowserLocalPlatformAdapter } from '../src/platform/browserLocalAdapter';
import { useRemoteServerStore } from '../src/store/useRemoteServerStore';
import { useUIStore } from '../src/store/useUIStore';
import { useWorkspaceStore } from '../src/store/useWorkspaceStore';

interface MockResponse {
  status: number;
  headers: Record<string, string | number | string[]>;
  body: Buffer;
  text: () => string;
  json: <T = unknown>() => T;
}

async function invokeHandler(
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  method: string,
  url: string,
  opts: { headers?: Record<string, string>; body?: string | Buffer } = {}
): Promise<MockResponse> {
  const reqStream = new Readable({
    read() {
      if (opts.body !== undefined) {
        this.push(typeof opts.body === 'string' ? Buffer.from(opts.body, 'utf8') : opts.body);
      }
      this.push(null);
    }
  }) as unknown as IncomingMessage;

  reqStream.url = url;
  reqStream.method = method;
  reqStream.headers = {
    host: '127.0.0.1:3000',
    ...Object.fromEntries(
      Object.entries(opts.headers || {}).map(([k, v]) => [k.toLowerCase(), v])
    )
  };

  let statusCode = 200;
  const headers: Record<string, string | number | string[]> = {};
  const chunks: Buffer[] = [];

  const resMock = {
    writeHead(status: number, hdrs?: Record<string, string | number | string[]>) {
      statusCode = status;
      if (hdrs) Object.assign(headers, hdrs);
      return this;
    },
    setHeader(name: string, val: string | number | string[]) {
      headers[name.toLowerCase()] = val;
    },
    end(chunk?: string | Buffer) {
      if (chunk !== undefined) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8'));
      }
    }
  } as unknown as ServerResponse;

  await handler(reqStream, resMock);
  const body = Buffer.concat(chunks);
  return {
    status: statusCode,
    headers,
    body,
    text: () => body.toString('utf8'),
    json: <T = unknown>() => JSON.parse(body.toString('utf8')) as T
  };
}

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

describe('Self-Hosted Server Workspace Trash', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      await rm(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it('supports soft-delete, listing (excluded from normal tree), restore, collision auto-rename, permanent delete, empty trash, and audit logging', async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mindflowy-trash-srv-'));
    tempDirs.push(dataDir);
    const handler = createMindFlowyHandler({ dataDir });

    const xmlV1 = '<?xml version="1.0"?><map version="1.0.1"><node TEXT="Roadmap V1"/></map>';
    const xmlV2 = '<?xml version="1.0"?><map version="1.0.1"><node TEXT="Roadmap V2"/></map>';
    const nestedXml = '<?xml version="1.0"?><map version="1.0.1"><node TEXT="Nested Spec"/></map>';

    // Create folder + files
    expect(
      (
        await invokeHandler(handler, 'POST', '/api/folders', {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: 'projects/q4' })
        })
      ).status
    ).toBe(200);

    expect(
      (await invokeHandler(handler, 'PUT', '/api/files/roadmap.mm', { body: xmlV1 })).status
    ).toBe(200);
    expect(
      (
        await invokeHandler(handler, 'PUT', `/api/files/${encodeURIComponent('projects/q4/spec.mm')}`, {
          body: nestedXml
        })
      ).status
    ).toBe(200);

    // Soft-delete file
    const delFile = await invokeHandler(handler, 'DELETE', '/api/files/roadmap.mm');
    expect(delFile.status).toBe(200);
    const trashedFileId = delFile.json<{ trashed: { id: string } }>().trashed.id;
    expect(trashedFileId).toBeTruthy();

    // Soft-delete folder
    const delFolder = await invokeHandler(handler, 'DELETE', '/api/files/projects');
    expect(delFolder.status).toBe(200);
    const trashedFolderId = delFolder.json<{ trashed: { id: string; kind: string } }>().trashed.id;

    // Normal workspace listing must NOT expose .trash or soft-deleted items
    const listAfterDel = await invokeHandler(handler, 'GET', '/api/files');
    const listJson = listAfterDel.json<{
      files: Array<{ relPath: string }>;
      entries: Array<{ relPath: string }>;
    }>();
    expect(listJson.entries).toHaveLength(0);
    expect(listJson.files).toHaveLength(0);
    expect(listAfterDel.text()).not.toContain('.trash');

    // Trash listing contains both entries
    const trashListRes = await invokeHandler(handler, 'GET', '/api/trash');
    expect(trashListRes.status).toBe(200);
    const trashEntries = trashListRes.json<{
      entries: Array<{
        id: string;
        originalRelPath: string;
        name: string;
        kind: 'file' | 'directory';
        size: number;
      }>;
    }>().entries;
    expect(trashEntries).toHaveLength(2);
    expect(trashEntries.find((e) => e.id === trashedFileId)).toMatchObject({
      originalRelPath: 'roadmap.mm',
      name: 'roadmap.mm',
      kind: 'file'
    });
    expect(trashEntries.find((e) => e.id === trashedFolderId)).toMatchObject({
      originalRelPath: 'projects',
      name: 'projects',
      kind: 'directory'
    });

    // Restore folder cleanly to original location
    const restoreFolderRes = await invokeHandler(
      handler,
      'POST',
      `/api/trash/${encodeURIComponent(trashedFolderId)}/restore`
    );
    expect(restoreFolderRes.status).toBe(200);
    expect(restoreFolderRes.json<{ restoredPath: string; renamed: boolean }>()).toEqual({
      ok: true,
      restoredPath: 'projects',
      renamed: false
    });
    const readNested = await invokeHandler(
      handler,
      'GET',
      `/api/files/${encodeURIComponent('projects/q4/spec.mm')}`
    );
    expect(readNested.status).toBe(200);
    expect(readNested.text()).toBe(nestedXml);

    // Create a new file at roadmap.mm to trigger collision auto-rename on restore
    expect(
      (await invokeHandler(handler, 'PUT', '/api/files/roadmap.mm', { body: xmlV2 })).status
    ).toBe(200);

    const restoreCollisionRes = await invokeHandler(
      handler,
      'POST',
      `/api/trash/${encodeURIComponent(trashedFileId)}/restore`
    );
    expect(restoreCollisionRes.status).toBe(200);
    const collisionBody = restoreCollisionRes.json<{
      ok: boolean;
      restoredPath: string;
      renamed: boolean;
    }>();
    expect(collisionBody.renamed).toBe(true);
    expect(collisionBody.restoredPath).toMatch(/^roadmap-restored-\d{8}-\d{6}\.mm$/);

    // Both new roadmap.mm (V2) and restored file (V1) coexist with intact data
    expect((await invokeHandler(handler, 'GET', '/api/files/roadmap.mm')).text()).toBe(xmlV2);
    expect(
      (
        await invokeHandler(
          handler,
          'GET',
          `/api/files/${encodeURIComponent(collisionBody.restoredPath)}`
        )
      ).text()
    ).toBe(xmlV1);

    // Soft-delete two files and test permanent delete + empty trash
    const d1 = (await invokeHandler(handler, 'DELETE', '/api/files/roadmap.mm')).json<{
      trashed: { id: string };
    }>().trashed.id;
    const d2 = (
      await invokeHandler(
        handler,
        'DELETE',
        `/api/files/${encodeURIComponent(collisionBody.restoredPath)}`
      )
    ).json<{ trashed: { id: string } }>().trashed.id;

    const permDel = await invokeHandler(handler, 'DELETE', `/api/trash/${encodeURIComponent(d1)}`);
    expect(permDel.status).toBe(200);
    const permDelAgain = await invokeHandler(
      handler,
      'DELETE',
      `/api/trash/${encodeURIComponent(d1)}`
    );
    expect(permDelAgain.status).toBe(404);

    // Only d2 remains; empty trash removes it
    const remaining = (await invokeHandler(handler, 'GET', '/api/trash')).json<{
      entries: Array<{ id: string }>;
    }>().entries;
    expect(remaining.map((e) => e.id)).toEqual([d2]);

    const emptyRes = await invokeHandler(handler, 'DELETE', '/api/trash');
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.json<{ deletedCount: number }>().deletedCount).toBe(1);

    const afterEmpty = (await invokeHandler(handler, 'GET', '/api/trash')).json<{
      entries: unknown[];
    }>().entries;
    expect(afterEmpty).toHaveLength(0);

    // Audit log recorded all trash lifecycle actions
    const audit = await queryAuditLogs(dataDir, { limit: 50 });
    const actions = audit.entries.map((e) => e.action);
    expect(actions).toContain('trash.moved');
    expect(actions).toContain('trash.restored');
    expect(actions).toContain('trash.deleted');
    expect(actions).toContain('trash.emptied');
  });

  it('rejects path traversal attacks on trash endpoints and tampered trash metadata', async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mindflowy-trash-sec-'));
    tempDirs.push(dataDir);
    const handler = createMindFlowyHandler({ dataDir });

    // Direct access to .trash via /api/files must be rejected with 400
    expect(
      (await invokeHandler(handler, 'GET', `/api/files/${encodeURIComponent('.trash/demo.mm')}`))
        .status
    ).toBe(400);

    // Path traversal IDs in restore & permanent delete must return 400
    expect(
      (await invokeHandler(handler, 'POST', `/api/trash/${encodeURIComponent('../escape')}/restore`))
        .status
    ).toBe(400);
    expect(
      (await invokeHandler(handler, 'DELETE', `/api/trash/${encodeURIComponent('../../etc')}`))
        .status
    ).toBe(400);

    // Tampered meta.json originalRelPath attempting directory escape must throw InvalidPathError
    await invokeHandler(handler, 'PUT', '/api/files/safe.mm', {
      body: '<?xml version="1.0"?><map version="1.0.1"><node TEXT="Safe"/></map>'
    });
    const trashedId = (await invokeHandler(handler, 'DELETE', '/api/files/safe.mm')).json<{
      trashed: { id: string };
    }>().trashed.id;

    const metaPath = path.join(dataDir, '.trash', trashedId, 'meta.json');
    await writeFile(
      metaPath,
      JSON.stringify({
        id: trashedId,
        originalRelPath: '../../outside.mm',
        name: 'outside.mm',
        kind: 'file',
        size: 10,
        deletedAt: new Date().toISOString()
      }),
      'utf8'
    );

    await expect(restoreTrashEntry(dataDir, trashedId)).rejects.toBeInstanceOf(InvalidPathError);
    const httpRestore = await invokeHandler(
      handler,
      'POST',
      `/api/trash/${encodeURIComponent(trashedId)}/restore`
    );
    expect(httpRestore.status).toBe(400);
  });

  it('isolates trash per user space in multi-user mode', async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mindflowy-trash-multi-'));
    tempDirs.push(dataDir);
    const handler = createMindFlowyHandler({
      dataDir,
      authMode: 'multi-user',
      allowRegistration: true
    });

    const adminRes = await invokeHandler(handler, 'POST', '/api/auth/setup', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'password123' })
    });
    const aliceToken = adminRes.json<{ token: string }>().token;

    const bobRes = await invokeHandler(handler, 'POST', '/api/auth/register', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'bob', password: 'password123' })
    });
    const bobToken = bobRes.json<{ token: string }>().token;

    await invokeHandler(handler, 'PUT', '/api/files/secret.mm', {
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: '<map version="1.0.1"><node TEXT="Alice"/></map>'
    });
    const aliceTrashId = (
      await invokeHandler(handler, 'DELETE', '/api/files/secret.mm', {
        headers: { Authorization: `Bearer ${aliceToken}` }
      })
    ).json<{ trashed: { id: string } }>().trashed.id;

    // Bob cannot see or restore Alice's trashed item
    const bobTrash = await invokeHandler(handler, 'GET', '/api/trash', {
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    expect(bobTrash.json<{ entries: unknown[] }>().entries).toHaveLength(0);

    const bobRestore = await invokeHandler(
      handler,
      'POST',
      `/api/trash/${encodeURIComponent(aliceTrashId)}/restore`,
      { headers: { Authorization: `Bearer ${bobToken}` } }
    );
    expect(bobRestore.status).toBe(404);
  });
});

describe('Browser-Local Workspace Trash (mf_browser_trash_v1)', () => {
  const originalLocalStorage = globalThis.localStorage;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: new MemoryStorage(),
      configurable: true,
      writable: true
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true
    });
  });

  it('soft-deletes to mf_browser_trash_v1, excludes from workspace tree, restores with collision rename, permanently deletes, empties, and rejects traversal', async () => {
    const adapter = new BrowserLocalPlatformAdapter();

    await adapter.createWorkspaceFolder('work');
    await adapter.saveFile('notes.mm', '<map version="1.0.1"><node TEXT="Notes V1"/></map>', {
      targetFolderRelPath: 'work'
    });
    await adapter.saveFile('root.mm', '<map version="1.0.1"><node TEXT="Root V1"/></map>');

    // Soft-delete file and folder
    expect(await adapter.deleteWorkspaceEntry('root.mm')).toBe(true);
    expect(await adapter.deleteWorkspaceEntry('work')).toBe(true);

    // Excluded from normal workspace listing
    expect(await adapter.listWorkspaceEntries()).toHaveLength(0);

    // Stored in mf_browser_trash_v1
    const rawTrash = localStorage.getItem('mf_browser_trash_v1');
    expect(rawTrash).toBeTruthy();

    const trashed = await adapter.listTrashEntries();
    expect(trashed).toHaveLength(2);
    const rootTrash = trashed.find((t) => t.originalRelPath === 'root.mm')!;
    const workTrash = trashed.find((t) => t.originalRelPath === 'work')!;
    expect(rootTrash.kind).toBe('file');
    expect(workTrash.kind).toBe('directory');

    // Restore folder with nested file
    const restoredWork = await adapter.restoreTrashEntry(workTrash.id);
    expect(restoredWork).toEqual({ restoredPath: 'work', renamed: false });
    const reopenedNested = await adapter.readWorkspaceFile('work/notes.mm');
    expect(new TextDecoder().decode(reopenedNested.data)).toContain('Notes V1');

    // Create colliding root.mm, then restore old root.mm -> collision auto-rename
    await adapter.saveFile('root.mm', '<map version="1.0.1"><node TEXT="Root V2"/></map>');
    const restoredRoot = await adapter.restoreTrashEntry(rootTrash.id);
    expect(restoredRoot).not.toBeNull();
    expect(restoredRoot!.renamed).toBe(true);
    expect(restoredRoot!.restoredPath).toMatch(/^root-restored-\d{8}-\d{6}\.mm$/);

    expect(
      new TextDecoder().decode((await adapter.readWorkspaceFile('root.mm')).data)
    ).toContain('Root V2');
    expect(
      new TextDecoder().decode((await adapter.readWorkspaceFile(restoredRoot!.restoredPath)).data)
    ).toContain('Root V1');

    // Path traversal rejection
    expect(await adapter.deleteWorkspaceEntry('../escape.mm')).toBe(false);
    expect(await adapter.deleteWorkspaceEntry('.trash/secret.mm')).toBe(false);
    expect(await adapter.restoreTrashEntry('../bad-id')).toBeNull();
    expect(await adapter.permanentlyDeleteTrashEntry('../bad-id')).toBe(false);

    // Permanent delete & empty trash
    await adapter.deleteWorkspaceEntry('root.mm');
    await adapter.deleteWorkspaceEntry(restoredRoot!.restoredPath);
    const twoItems = await adapter.listTrashEntries();
    expect(twoItems).toHaveLength(2);

    expect(await adapter.permanentlyDeleteTrashEntry(twoItems[0].id)).toBe(true);
    expect(await adapter.permanentlyDeleteTrashEntry(twoItems[0].id)).toBe(false);
    expect(await adapter.listTrashEntries()).toHaveLength(1);

    const emptiedCount = await adapter.emptyTrash();
    expect(emptiedCount).toBe(1);
    expect(await adapter.listTrashEntries()).toHaveLength(0);
  });

  it('aborts soft-delete without losing data when localStorage trash persistence fails, and avoids restoring beneath an ancestor file', async () => {
    const adapter = new BrowserLocalPlatformAdapter();

    await adapter.createWorkspaceFolder('dirA');
    await adapter.saveFile('nested.mm', '<map version="1.0.1"><node TEXT="Nested Safe"/></map>', {
      targetFolderRelPath: 'dirA'
    });

    // Simulate QuotaExceededError when writing mf_browser_trash_v1
    const origSetItem = localStorage.setItem.bind(localStorage);
    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === 'mf_browser_trash_v1') {
        throw new Error('QuotaExceededError');
      }
      origSetItem(key, value);
    });
    expect(await adapter.deleteWorkspaceEntry('dirA/nested.mm')).toBe(false);
    setItemSpy.mockRestore();

    // Live file and content must still be intact
    const stillThere = await adapter.readWorkspaceFile('dirA/nested.mm');
    expect(new TextDecoder().decode(stillThere.data)).toContain('Nested Safe');

    // Now soft-delete nested.mm, delete dirA, and create a FILE named "dirA" at that ancestor path
    expect(await adapter.deleteWorkspaceEntry('dirA/nested.mm')).toBe(true);
    const [trashedNested] = await adapter.listTrashEntries();
    expect(await adapter.deleteWorkspaceEntry('dirA')).toBe(true);

    // Put a file entry directly at relPath "dirA" in VFS index to simulate ancestor-file conflict
    const curIndex = JSON.parse(localStorage.getItem('mf_vfs_index_v1') || '[]') as Array<Record<string, unknown>>;
    curIndex.push({
      path: 'dirA',
      relPath: 'dirA',
      name: 'dirA',
      kind: 'file',
      ext: '.mm',
      size: 16,
      updatedAt: new Date().toISOString()
    });
    localStorage.setItem('mf_vfs_index_v1', JSON.stringify(curIndex));

    const restored = await adapter.restoreTrashEntry(trashedNested.id);
    expect(restored).not.toBeNull();
    expect(restored!.renamed).toBe(true);
    expect(restored!.restoredPath).not.toContain('dirA/');
    expect(restored!.restoredPath).toMatch(/^nested-restored-\d{8}-\d{6}\.mm$/);
    const restoredContent = await adapter.readWorkspaceFile(restored!.restoredPath);
    expect(new TextDecoder().decode(restoredContent.data)).toContain('Nested Safe');
  });
});

describe('Scheduled Auto-Snapshot Policy', () => {
  it('computes deterministic content hashes sensitive to changes', () => {
    const xmlA = '<map version="1.0.1"><node TEXT="Alpha"/></map>';
    const xmlB = '<map version="1.0.1"><node TEXT="Alpha!"/></map>';
    expect(computeSimpleContentHash(xmlA)).toBe(computeSimpleContentHash(xmlA));
    expect(computeSimpleContentHash(xmlA)).not.toBe(computeSimpleContentHash(xmlB));
  });

  it('enforces dirty flag, interval threshold, and content hash deduplication in shouldTakeAutoSnapshot', () => {
    const h1 = computeSimpleContentHash('<map><node TEXT="A"/></map>');
    const h2 = computeSimpleContentHash('<map><node TEXT="B"/></map>');
    const baseMs = Date.parse('2026-12-25T10:00:00.000Z');

    // Not dirty -> never snapshot
    expect(
      shouldTakeAutoSnapshot({
        dirty: false,
        lastSnapshotAt: null,
        intervalMinutes: 10,
        currentHash: h1,
        lastHash: null,
        nowMs: baseMs
      })
    ).toBe(false);

    // Disabled (intervalMinutes = 0) -> never snapshot
    expect(
      shouldTakeAutoSnapshot({
        dirty: true,
        lastSnapshotAt: null,
        intervalMinutes: 0,
        currentHash: h1,
        lastHash: null,
        nowMs: baseMs
      })
    ).toBe(false);

    // Dirty with no previous snapshot -> allowed
    expect(
      shouldTakeAutoSnapshot({
        dirty: true,
        lastSnapshotAt: null,
        intervalMinutes: 10,
        currentHash: h1,
        lastHash: null,
        nowMs: baseMs
      })
    ).toBe(true);

    // Same content hash -> skipped even after interval elapsed
    expect(
      shouldTakeAutoSnapshot({
        dirty: true,
        lastSnapshotAt: baseMs,
        intervalMinutes: 5,
        currentHash: h1,
        lastHash: h1,
        nowMs: baseMs + 15 * 60_000
      })
    ).toBe(false);

    // Changed hash but interval not reached -> skipped
    expect(
      shouldTakeAutoSnapshot({
        dirty: true,
        lastSnapshotAt: baseMs,
        intervalMinutes: 10,
        currentHash: h2,
        lastHash: h1,
        nowMs: baseMs + 9 * 60_000 + 59_000
      })
    ).toBe(false);

    // Changed hash and interval reached (ISO timestamp supported too) -> allowed
    expect(
      shouldTakeAutoSnapshot({
        dirty: true,
        lastSnapshotAt: '2026-12-25T10:00:00.000Z',
        intervalMinutes: 10,
        currentHash: h2,
        lastHash: h1,
        nowMs: baseMs + 10 * 60_000
      })
    ).toBe(true);
  });

  it('prunes oldest auto snapshots first while retaining manual snapshots preferentially', () => {
    const snaps = [
      { id: 'm1', createdAt: '2026-12-25T08:00:00.000Z', source: 'manual' as const },
      { id: 'legacy', createdAt: '2026-12-25T08:30:00.000Z' }, // undefined treated as manual
      { id: 'a1', createdAt: '2026-12-25T09:00:00.000Z', source: 'auto' as const },
      { id: 'a2', createdAt: '2026-12-25T09:10:00.000Z', source: 'auto' as const },
      { id: 'a3', createdAt: '2026-12-25T09:20:00.000Z', source: 'auto' as const },
      { id: 'a4', createdAt: '2026-12-25T09:30:00.000Z', source: 'auto' as const }
    ];

    const kept4 = pruneVersionSnapshots(snaps, 4);
    expect(kept4.map((s) => s.id)).toEqual(['a4', 'a3', 'legacy', 'm1']);

    // When manual count exceeds cap, keep newest manual snapshots only
    const manyManual = [
      { id: 'm1', createdAt: '2026-12-25T08:00:00.000Z', source: 'manual' as const },
      { id: 'm2', createdAt: '2026-12-25T09:00:00.000Z', source: 'manual' as const },
      { id: 'm3', createdAt: '2026-12-25T10:00:00.000Z', source: 'manual' as const },
      { id: 'a1', createdAt: '2026-12-25T11:00:00.000Z', source: 'auto' as const }
    ];
    const kept2 = pruneVersionSnapshots(manyManual, 2);
    expect(kept2.map((s) => s.id)).toEqual(['m3', 'm2']);
  });

  it('persists autoSnapshotIntervalMin and autoSnapshotMaxCount in useUIStore', () => {
    const store = useUIStore.getState();
    expect(store.autoSnapshotIntervalMin).toBe(10);
    expect(store.autoSnapshotMaxCount).toBe(30);

    store.setAutoSnapshotIntervalMin(5);
    store.setAutoSnapshotMaxCount(50);
    expect(useUIStore.getState().autoSnapshotIntervalMin).toBe(5);
    expect(useUIStore.getState().autoSnapshotMaxCount).toBe(50);

    store.resetPreferences();
    expect(useUIStore.getState().autoSnapshotIntervalMin).toBe(10);
    expect(useUIStore.getState().autoSnapshotMaxCount).toBe(30);
  });

  it('does not downgrade existing manual snapshots on duplicate auto-snapshot XML and skips persisting immediately-pruned auto snapshots', () => {
    const wb = createEmptyWorkbook('Guard Test');
    const xmlSame = '<map version="1.0.1"><node TEXT="Same Content"/></map>';
    const persistSpy = vi
      .spyOn(useRemoteServerStore.getState(), 'persistSnapshotAsset')
      .mockResolvedValue();
    const deleteSpy = vi
      .spyOn(useRemoteServerStore.getState(), 'deleteSnapshotAsset')
      .mockResolvedValue();

    try {
      useUIStore.getState().setAutoSnapshotMaxCount(15);
      useWorkspaceStore.setState({ snapshots: [] });

      // Record a manual snapshot
      useWorkspaceStore.getState().recordSnapshot(wb, 'Guard', xmlSame, { source: 'manual' });
      expect(useWorkspaceStore.getState().snapshots).toHaveLength(1);
      expect(useWorkspaceStore.getState().snapshots[0].source).toBe('manual');
      const manualId = useWorkspaceStore.getState().snapshots[0].id;

      // Auto-snapshot with identical XML must NOT downgrade manual -> auto
      persistSpy.mockClear();
      deleteSpy.mockClear();
      useWorkspaceStore.getState().recordSnapshot(wb, 'Guard', xmlSame, { source: 'auto' });
      expect(useWorkspaceStore.getState().snapshots).toHaveLength(1);
      expect(useWorkspaceStore.getState().snapshots[0].id).toBe(manualId);
      expect(useWorkspaceStore.getState().snapshots[0].source).toBe('manual');
      expect(persistSpy).not.toHaveBeenCalled();

      // Fill cap with 15 manual snapshots; a new auto snapshot must be pruned without persist/delete race
      const manualBatch = Array.from({ length: 15 }, (_, idx) => ({
        id: `manual_${idx}`,
        filePath: 'guard.mm',
        docTitle: 'Guard',
        createdAt: new Date(Date.UTC(2026, 11, 25, 10, idx, 0)).toISOString(),
        topicCount: 1,
        size: 64,
        xmlContent: `<map version="1.0.1"><node TEXT="Manual ${idx}"/></map>`,
        source: 'manual' as const
      }));
      useWorkspaceStore.setState({ snapshots: manualBatch });
      persistSpy.mockClear();
      deleteSpy.mockClear();

      useWorkspaceStore
        .getState()
        .recordSnapshot(wb, 'Guard', '<map version="1.0.1"><node TEXT="New Auto"/></map>', {
          source: 'auto'
        });
      expect(useWorkspaceStore.getState().snapshots).toHaveLength(15);
      expect(useWorkspaceStore.getState().snapshots.every((s) => s.source === 'manual')).toBe(true);
      expect(persistSpy).not.toHaveBeenCalled();
      expect(deleteSpy).not.toHaveBeenCalled();
    } finally {
      persistSpy.mockRestore();
      deleteSpy.mockRestore();
      useWorkspaceStore.setState({ snapshots: [] });
      useUIStore.getState().resetPreferences();
    }
  });
});
