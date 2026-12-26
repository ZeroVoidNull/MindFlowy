import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  commitAndPushGitRepoInDir,
  getGitLogInDir,
  getGitStatusInDir,
  initGitRepoInDir,
  resolveSafeWorkspacePath,
  WEBDAV_MANIFEST_FILENAME
} from '../electron/ipc/gitRunner';
import {
  parseGitLogOutput,
  parseGitPorcelainStatus,
  validateGitCommitMessage,
  validateGitRefName
} from '../src/core/sync/gitSyncTypes';
import {
  createWebDavClient,
  parseWebDavPropfindXml,
  type WebDavClient,
  type WebDavConfig,
  type WebDavRemoteItem
} from '../src/core/sync/webdavClient';
import {
  buildWebDavConflictPath,
  createEmptyWebDavManifest,
  executeWebDavSync,
  planWebDavSync,
  type WebDavLocalEntry,
  type WebDavLocalIO,
  type WebDavSyncManifest
} from '../src/core/sync/webdavSyncEngine';

const execFileAsync = promisify(execFile);

function sha256(data: Uint8Array | string): string {
  const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data);
  return createHash('sha256').update(buf).digest('hex');
}

describe('WebDAV PROPFIND XML Parser', () => {
  it('parses Nextcloud XML with d: and oc: namespaces and skips root collection', () => {
    const xml = `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">
  <d:response>
    <d:href>/remote.php/dav/files/alice/MindFlowy/</d:href>
    <d:propstat>
      <d:prop>
        <d:resourcetype><d:collection/></d:resourcetype>
        <d:getetag>"root-etag"</d:getetag>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
  <d:response>
    <d:href>/remote.php/dav/files/alice/MindFlowy/Projects/</d:href>
    <d:propstat>
      <d:prop>
        <d:resourcetype><d:collection/></d:resourcetype>
        <d:getetag>"dir-etag"</d:getetag>
        <d:getlastmodified>Tue, 20 May 2025 10:00:00 GMT</d:getlastmodified>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
  <d:response>
    <d:href>/remote.php/dav/files/alice/MindFlowy/roadmap.mm</d:href>
    <d:propstat>
      <d:prop>
        <d:resourcetype/>
        <d:getetag>"abc123"</d:getetag>
        <d:getlastmodified>Tue, 20 May 2025 12:30:00 GMT</d:getlastmodified>
        <d:getcontentlength>2048</d:getcontentlength>
        <oc:permissions>RGDNVW</oc:permissions>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
</d:multistatus>`;

    const items = parseWebDavPropfindXml(xml, '/remote.php/dav/files/alice/MindFlowy');
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      relPath: 'Projects',
      isDirectory: true,
      etag: 'dir-etag'
    });
    expect(items[1]).toMatchObject({
      relPath: 'roadmap.mm',
      isDirectory: false,
      etag: 'abc123',
      size: 2048,
      lastModified: 'Tue, 20 May 2025 12:30:00 GMT'
    });
  });

  it('parses Apache mod_dav D: XML with full URLs, weak ETags, and multiple propstats', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:">
  <D:response>
    <D:href>https://dav.example.com/webdav/MindFlowy/notes.mm</D:href>
    <D:propstat>
      <D:prop>
        <D:getetag>W/"weak-etag-99"</D:getetag>
        <D:getcontentlength>512</D:getcontentlength>
        <D:resourcetype/>
      </D:prop>
      <D:status>HTTP/1.1 200 OK</D:status>
    </D:propstat>
    <D:propstat>
      <D:prop>
        <D:displayname/>
      </D:prop>
      <D:status>HTTP/1.1 404 Not Found</D:status>
    </D:propstat>
  </D:response>
</D:multistatus>`;

    const items = parseWebDavPropfindXml(xml, '/webdav/MindFlowy');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      relPath: 'notes.mm',
      isDirectory: false,
      etag: 'weak-etag-99',
      size: 512
    });
  });

  it('parses Synology / unprefixed and DAV: prefixed XML and decodes CJK filenames', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<multistatus xmlns="DAV:">
  <response>
    <href>/MindFlowy/%E4%BA%A7%E5%93%81%E8%A7%84%E5%88%92/%E8%B7%AF%E7%BA%BF%E5%9B%BE%20v2.mm</href>
    <propstat>
      <prop>
        <resourcetype/>
        <getetag>"syn-42"</getetag>
        <getcontentlength>1024</getcontentlength>
      </prop>
      <status>HTTP/1.1 200 OK</status>
    </propstat>
  </response>
</multistatus>`;

    const items = parseWebDavPropfindXml(xml, '/MindFlowy');
    expect(items).toHaveLength(1);
    expect(items[0].relPath).toBe('产品规划/路线图 v2.mm');
    expect(items[0].etag).toBe('syn-42');
  });

  it('filters out .trash/, .git/, manifest, and rejects .. / %2e%2e traversal paths', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<DAV:multistatus xmlns:DAV="DAV:">
  <DAV:response>
    <DAV:href>/MindFlowy/safe.mm</DAV:href>
    <DAV:propstat><DAV:prop><DAV:getetag>"ok1"</DAV:getetag></DAV:prop></DAV:propstat>
  </DAV:response>
  <DAV:response>
    <DAV:href>/MindFlowy/.trash/deleted.mm</DAV:href>
    <DAV:propstat><DAV:prop><DAV:getetag>"t1"</DAV:getetag></DAV:prop></DAV:propstat>
  </DAV:response>
  <DAV:response>
    <DAV:href>/MindFlowy/../secret.mm</DAV:href>
    <DAV:propstat><DAV:prop><DAV:getetag>"bad1"</DAV:getetag></DAV:prop></DAV:propstat>
  </DAV:response>
  <DAV:response>
    <DAV:href>/MindFlowy/%2e%2e/passwd.mm</DAV:href>
    <DAV:propstat><DAV:prop><DAV:getetag>"bad2"</DAV:getetag></DAV:prop></DAV:propstat>
  </DAV:response>
  <DAV:response>
    <DAV:href>/MindFlowy/.git/config</DAV:href>
    <DAV:propstat><DAV:prop><DAV:getetag>"bad3"</DAV:getetag></DAV:prop></DAV:propstat>
  </DAV:response>
  <DAV:response>
    <DAV:href>/MindFlowy/${WEBDAV_MANIFEST_FILENAME}</DAV:href>
    <DAV:propstat><DAV:prop><DAV:getetag>"bad4"</DAV:getetag></DAV:prop></DAV:propstat>
  </DAV:response>
</DAV:multistatus>`;

    const items = parseWebDavPropfindXml(xml, '/MindFlowy');
    expect(items.map((i) => i.relPath)).toEqual(['safe.mm']);
  });
});

describe('WebDAV Client (BFS Depth: 1 & Operations)', () => {
  it('lists nested folders via PROPFIND Depth: 1 BFS and never sends Depth: infinity', async () => {
    const calls: Array<{ method: string; url: string; depth?: string | null; auth?: string | null }> =
      [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      calls.push({
        method: init?.method || 'GET',
        url,
        depth: headers.get('Depth'),
        auth: headers.get('Authorization')
      });

      if (init?.method === 'PROPFIND' && url.endsWith('/dav/MindFlowy/')) {
        return new Response(
          `<d:multistatus xmlns:d="DAV:">
            <d:response><d:href>/dav/MindFlowy/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>
            <d:response><d:href>/dav/MindFlowy/root.mm</d:href><d:propstat><d:prop><d:getetag>"e1"</d:getetag><d:getcontentlength>10</d:getcontentlength></d:prop></d:propstat></d:response>
            <d:response><d:href>/dav/MindFlowy/sub/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>
          </d:multistatus>`,
          { status: 207 }
        );
      }

      if (init?.method === 'PROPFIND' && url.endsWith('/dav/MindFlowy/sub/')) {
        return new Response(
          `<d:multistatus xmlns:d="DAV:">
            <d:response><d:href>/dav/MindFlowy/sub/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>
            <d:response><d:href>/dav/MindFlowy/sub/nested.mm</d:href><d:propstat><d:prop><d:getetag>"e2"</d:getetag><d:getcontentlength>25</d:getcontentlength></d:prop></d:propstat></d:response>
          </d:multistatus>`,
          { status: 207 }
        );
      }

      return new Response('', { status: 404 });
    };

    const config: WebDavConfig = {
      url: 'https://dav.example.com/dav',
      username: 'alice',
      password: 'secret',
      remotePath: '/MindFlowy',
      enabled: true
    };
    const client = createWebDavClient(config, mockFetch);
    const files = await client.listFilesRecursive();

    expect(files.map((f) => f.relPath)).toEqual(['root.mm', 'sub/nested.mm']);
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.depth === '1')).toBe(true);
    expect(calls[0].auth).toBe(`Basic ${Buffer.from('alice:secret').toString('base64')}`);
  });

  it('creates nested collections recursively with MKCOL and handles 405 already-exists', async () => {
    const mkcolUrls: string[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (init?.method === 'MKCOL') {
        mkcolUrls.push(url);
        return new Response('', { status: mkcolUrls.length === 1 ? 405 : 201 });
      }
      if (init?.method === 'PUT') {
        return new Response('', { status: 201, headers: { ETag: '"put-etag-1"' } });
      }
      return new Response('', { status: 200 });
    };

    const client = createWebDavClient(
      {
        url: 'https://dav.example.com/dav',
        username: 'u',
        password: 'p',
        remotePath: '/MindFlowy',
        enabled: true
      },
      mockFetch
    );

    const putRes = await client.uploadFile('team/2026/plan.mm', '<map/>');
    expect(putRes.etag).toBe('put-etag-1');
    expect(mkcolUrls).toEqual([
      'https://dav.example.com/dav/MindFlowy/',
      'https://dav.example.com/dav/MindFlowy/team/',
      'https://dav.example.com/dav/MindFlowy/team/2026/'
    ]);
  });
});

class InMemoryWebDavHarness {
  localFiles = new Map<string, Uint8Array>();
  remoteFiles = new Map<string, { bytes: Uint8Array; etag: string; lastModified: string }>();
  etagCounter = 0;

  setLocal(relPath: string, content: string): void {
    this.localFiles.set(relPath, new TextEncoder().encode(content));
  }

  getLocalText(relPath: string): string | undefined {
    const b = this.localFiles.get(relPath);
    return b ? new TextDecoder().decode(b) : undefined;
  }

  setRemote(relPath: string, content: string, etag?: string): string {
    const nextEtag = etag ?? `etag-${++this.etagCounter}`;
    this.remoteFiles.set(relPath, {
      bytes: new TextEncoder().encode(content),
      etag: nextEtag,
      lastModified: 'Tue, 20 May 2025 12:00:00 GMT'
    });
    return nextEtag;
  }

  getRemoteText(relPath: string): string | undefined {
    const r = this.remoteFiles.get(relPath);
    return r ? new TextDecoder().decode(r.bytes) : undefined;
  }

  createLocalIO(): WebDavLocalIO {
    return {
      listLocalFiles: async (): Promise<WebDavLocalEntry[]> =>
        Array.from(this.localFiles.entries())
          .map(([relPath, bytes]) => ({
            relPath,
            hash: sha256(bytes),
            size: bytes.byteLength,
            updatedAt: '2026-05-01T00:00:00.000Z'
          }))
          .sort((a, b) => a.relPath.localeCompare(b.relPath)),
      readLocalFile: async (relPath: string): Promise<Uint8Array> => {
        const b = this.localFiles.get(relPath);
        if (!b) throw new Error(`Missing local file: ${relPath}`);
        return new Uint8Array(b);
      },
      writeLocalFile: async (relPath: string, content: Uint8Array): Promise<void> => {
        this.localFiles.set(relPath, new Uint8Array(content));
      },
      deleteLocalFile: async (relPath: string): Promise<void> => {
        this.localFiles.delete(relPath);
      },
      hashContent: (content: Uint8Array): string => sha256(content)
    };
  }

  createClient(): WebDavClient {
    return {
      testConnection: async () => ({ ok: true, latencyMs: 5, status: 207 }),
      ensureCollection: async () => {},
      listFilesRecursive: async (): Promise<WebDavRemoteItem[]> =>
        Array.from(this.remoteFiles.entries())
          .map(([relPath, entry]) => ({
            relPath,
            href: `/MindFlowy/${relPath}`,
            isDirectory: false,
            etag: entry.etag,
            lastModified: entry.lastModified,
            size: entry.bytes.byteLength
          }))
          .sort((a, b) => a.relPath.localeCompare(b.relPath)),
      downloadFile: async (relPath: string): Promise<Uint8Array> => {
        const r = this.remoteFiles.get(relPath);
        if (!r) throw new Error(`Missing remote file: ${relPath}`);
        return new Uint8Array(r.bytes);
      },
      uploadFile: async (relPath: string, content: Uint8Array | string) => {
        const bytes =
          typeof content === 'string' ? new TextEncoder().encode(content) : new Uint8Array(content);
        const etag = `etag-${++this.etagCounter}`;
        this.remoteFiles.set(relPath, {
          bytes,
          etag,
          lastModified: new Date().toUTCString()
        });
        return { etag };
      },
      deleteFile: async (relPath: string) => {
        this.remoteFiles.delete(relPath);
      }
    };
  }
}

describe('WebDAV 3-Way Sync Planner & Executor', () => {
  it('plans deterministic actions across upload, download, delete propagation, and conflicts', () => {
    const prevManifest: WebDavSyncManifest = {
      version: 1,
      updatedAt: '2026-05-01T00:00:00.000Z',
      entries: {
        'unchanged.mm': { localHash: 'h1', remoteEtag: 'e1', syncedAt: '2026-05-01T00:00:00.000Z' },
        'local-edited.mm': { localHash: 'h2', remoteEtag: 'e2', syncedAt: '2026-05-01T00:00:00.000Z' },
        'remote-edited.mm': { localHash: 'h3', remoteEtag: 'e3', syncedAt: '2026-05-01T00:00:00.000Z' },
        'deleted-remote.mm': { localHash: 'h4', remoteEtag: 'e4', syncedAt: '2026-05-01T00:00:00.000Z' },
        'deleted-local.mm': { localHash: 'h5', remoteEtag: 'e5', syncedAt: '2026-05-01T00:00:00.000Z' },
        'both-edited.mm': { localHash: 'h6', remoteEtag: 'e6', syncedAt: '2026-05-01T00:00:00.000Z' }
      }
    };

    const local: WebDavLocalEntry[] = [
      { relPath: 'unchanged.mm', hash: 'h1', size: 10, updatedAt: '' },
      { relPath: 'local-edited.mm', hash: 'h2-new', size: 12, updatedAt: '' },
      { relPath: 'remote-edited.mm', hash: 'h3', size: 10, updatedAt: '' },
      { relPath: 'deleted-remote.mm', hash: 'h4', size: 10, updatedAt: '' },
      { relPath: 'both-edited.mm', hash: 'h6-local', size: 14, updatedAt: '' },
      { relPath: 'new-local.mm', hash: 'h7', size: 15, updatedAt: '' }
    ];

    const remote: WebDavRemoteItem[] = [
      { relPath: 'unchanged.mm', href: '', isDirectory: false, etag: 'e1', lastModified: '', size: 10 },
      { relPath: 'local-edited.mm', href: '', isDirectory: false, etag: 'e2', lastModified: '', size: 10 },
      { relPath: 'remote-edited.mm', href: '', isDirectory: false, etag: 'e3-new', lastModified: '', size: 11 },
      { relPath: 'deleted-local.mm', href: '', isDirectory: false, etag: 'e5', lastModified: '', size: 10 },
      { relPath: 'both-edited.mm', href: '', isDirectory: false, etag: 'e6-remote', lastModified: '', size: 15 },
      { relPath: 'new-remote.mm', href: '', isDirectory: false, etag: 'e8', lastModified: '', size: 16 }
    ];

    const actions = planWebDavSync(local, remote, prevManifest);
    const map = new Map(actions.map((a) => [a.relPath, a.kind]));

    expect(map.has('unchanged.mm')).toBe(false);
    expect(map.get('local-edited.mm')).toBe('upload');
    expect(map.get('remote-edited.mm')).toBe('download');
    expect(map.get('deleted-remote.mm')).toBe('delete-local');
    expect(map.get('deleted-local.mm')).toBe('delete-remote');
    expect(map.get('both-edited.mm')).toBe('conflict');
    expect(map.get('new-local.mm')).toBe('upload');
    expect(map.get('new-remote.mm')).toBe('download');
  });

  it('executes initial sync, delete propagation, and non-destructive conflict copies cleanly', async () => {
    const harness = new InMemoryWebDavHarness();
    const fixedNow = () => new Date('2026-05-01T12:30:45.000Z');

    // Step 1: Initial sync with local-only, remote-only, and identical shared file
    harness.setLocal('local-only.mm', '<map name="local"/>');
    harness.setLocal('shared.mm', '<map name="same"/>');
    harness.setRemote('shared.mm', '<map name="same"/>');
    harness.setRemote('remote-only.mm', '<map name="remote"/>');

    const r1 = await executeWebDavSync(
      harness.createLocalIO(),
      harness.createClient(),
      createEmptyWebDavManifest(fixedNow()),
      { now: fixedNow }
    );

    expect(r1.ok).toBe(true);
    expect(r1.uploaded).toEqual(['local-only.mm']);
    expect(r1.downloaded).toEqual(['remote-only.mm']);
    expect(r1.conflicts).toEqual([]);
    expect(harness.getRemoteText('local-only.mm')).toBe('<map name="local"/>');
    expect(harness.getLocalText('remote-only.mm')).toBe('<map name="remote"/>');
    expect(Object.keys(r1.nextManifest.entries).sort()).toEqual([
      'local-only.mm',
      'remote-only.mm',
      'shared.mm'
    ]);

    // Step 2: Delete propagation + simultaneous conflict on shared.mm
    harness.localFiles.delete('local-only.mm'); // deleted locally -> should delete remote
    harness.remoteFiles.delete('remote-only.mm'); // deleted remotely -> should delete local
    harness.setLocal('shared.mm', '<map name="local-edit"/>');
    harness.setRemote('shared.mm', '<map name="remote-edit"/>');

    const r2 = await executeWebDavSync(
      harness.createLocalIO(),
      harness.createClient(),
      r1.nextManifest,
      { now: fixedNow }
    );

    expect(r2.ok).toBe(true);
    expect(r2.deleted.remote).toEqual(['local-only.mm']);
    expect(r2.deleted.local).toEqual(['remote-only.mm']);
    expect(harness.remoteFiles.has('local-only.mm')).toBe(false);
    expect(harness.localFiles.has('remote-only.mm')).toBe(false);

    const expectedConflictPath = buildWebDavConflictPath('shared.mm', fixedNow());
    expect(expectedConflictPath).toBe('shared.conflict-20260501-123045.mm');
    expect(r2.conflicts).toEqual([
      { relPath: 'shared.mm', conflictCopyRelPath: expectedConflictPath }
    ]);
    // Local edit is preserved untouched, remote edit saved safely as conflict copy
    expect(harness.getLocalText('shared.mm')).toBe('<map name="local-edit"/>');
    expect(harness.getLocalText(expectedConflictPath)).toBe('<map name="remote-edit"/>');
  });
});

describe('Git Sync Helpers & Real Temp Repo Integration', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('parses git status porcelain and log output accurately', () => {
    const status = parseGitPorcelainStatus(
      [
        '## main...origin/main [ahead 2, behind 1]',
        'M  staged.mm',
        ' M modified.mm',
        'AM both.mm',
        '?? untracked.mm'
      ].join('\n')
    );
    expect(status.branch).toBe('main');
    expect(status.ahead).toBe(2);
    expect(status.behind).toBe(1);
    expect(status.staged).toEqual(['staged.mm', 'both.mm']);
    expect(status.modified).toEqual(['modified.mm', 'both.mm']);
    expect(status.untracked).toEqual(['untracked.mm']);
    expect(status.clean).toBe(false);

    const commits = parseGitLogOutput(
      '1234567890abcdef\x1f1234567\x1fAlice\x1f2026-05-01T10:00:00Z\x1fInitial mindmap\x1e'
    );
    expect(commits).toEqual([
      {
        hash: '1234567890abcdef',
        shortHash: '1234567',
        author: 'Alice',
        date: '2026-05-01T10:00:00Z',
        message: 'Initial mindmap'
      }
    ]);
  });

  it('validates commit messages, ref names, and workspace path boundaries', () => {
    expect(validateGitCommitMessage('  Update map  ')).toBe('Update map');
    expect(() => validateGitCommitMessage('   ')).toThrow();
    expect(() => validateGitCommitMessage('bad\0msg')).toThrow();

    expect(validateGitRefName('origin', 'remote')).toBe('origin');
    expect(validateGitRefName('feat/webdav-sync', 'branch')).toBe('feat/webdav-sync');
    expect(() => validateGitRefName('--upload-pack=evil', 'remote')).toThrow();
    expect(() => validateGitRefName('a..b', 'branch')).toThrow();

    const root = '/tmp/mf-ws';
    expect(resolveSafeWorkspacePath(root, 'folder/map.mm')).toBe(
      path.resolve(root, 'folder', 'map.mm')
    );
    expect(() => resolveSafeWorkspacePath(root, '../escape.mm')).toThrow();
    expect(() => resolveSafeWorkspacePath(root, '.git/HEAD')).toThrow();
    expect(() => resolveSafeWorkspacePath(root, `.trash/old.mm`)).toThrow();
    expect(() => resolveSafeWorkspacePath(root, WEBDAV_MANIFEST_FILENAME)).toThrow();
  });

  it('runs real git init -> status -> commit -> log workflow in a temporary workspace directory', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'mindflowy-git-sync-'));
    tempDirs.push(tmpDir);

    // Before init
    const pre = await getGitStatusInDir(tmpDir);
    expect(pre.gitAvailable).toBe(true);
    expect(pre.isRepo).toBe(false);

    // Init repo & verify .gitignore created
    const initRes = await initGitRepoInDir(tmpDir);
    expect(initRes.ok).toBe(true);
    expect(initRes.status?.isRepo).toBe(true);
    const gitignore = await readFile(path.join(tmpDir, '.gitignore'), 'utf8');
    expect(gitignore).toContain(WEBDAV_MANIFEST_FILENAME);

    // Configure local git identity inside temp repo so commit works in clean CI environments
    await execFileAsync('git', ['config', 'user.name', 'MindFlowy Test'], { cwd: tmpDir });
    await execFileAsync('git', ['config', 'user.email', 'test@mindflowy.local'], { cwd: tmpDir });

    // Create a mindmap file and a hidden WebDAV manifest (which .gitignore should ignore)
    await writeFile(path.join(tmpDir, 'roadmap.mm'), '<map version="1.0.1"/>', 'utf8');
    await writeFile(path.join(tmpDir, WEBDAV_MANIFEST_FILENAME), '{}', 'utf8');

    const dirtyStatus = await getGitStatusInDir(tmpDir);
    expect(dirtyStatus.clean).toBe(false);
    expect(dirtyStatus.untracked).toContain('roadmap.mm');
    expect(dirtyStatus.untracked).not.toContain(WEBDAV_MANIFEST_FILENAME);

    // Commit locally (no remote configured)
    const commitRes = await commitAndPushGitRepoInDir(tmpDir, {
      message: 'Add Q3 roadmap mindmap',
      push: false
    });
    expect(commitRes.ok).toBe(true);
    expect(commitRes.status?.clean).toBe(true);

    // Verify commit log
    const log = await getGitLogInDir(tmpDir, 5);
    expect(log).toHaveLength(1);
    expect(log[0].message).toBe('Add Q3 roadmap mindmap');
    expect(log[0].author).toBe('MindFlowy Test');
    expect(log[0].shortHash.length).toBeGreaterThanOrEqual(7);
  });
});
