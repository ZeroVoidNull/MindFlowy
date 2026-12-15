import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { resetAuthRateLimitsForTests } from '../server/auth';
import { createMindFlowyHandler } from '../server/index';
import {
  buildMindFlowyDeepLink,
  buildSelfHostedWebUrl,
  parseMindFlowyDeepLink,
  parseWebQueryOpenParams
} from '../src/core/sync/deepLink';
import {
  planBidirectionalSync,
  type SyncBaselineMap,
  type SyncManifestItem
} from '../src/core/sync/syncPlanner';
import {
  RemoteServerClient,
  type RemoteTransport,
  type RemoteTransportRequest,
  type RemoteTransportResponse
} from '../src/platform/remoteServerClient';

function createInProcessTransport(
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  getToken: () => string
): RemoteTransport {
  return {
    async request(req: RemoteTransportRequest): Promise<RemoteTransportResponse> {
      const bodyBuf = req.bodyBytes
        ? Buffer.from(req.bodyBytes)
        : req.bodyText !== undefined
          ? Buffer.from(req.bodyText, 'utf8')
          : undefined;
      const reqStream = new Readable({
        read() {
          if (bodyBuf !== undefined) this.push(bodyBuf);
          this.push(null);
        }
      }) as unknown as IncomingMessage;
      reqStream.url = req.path.startsWith('/') ? req.path : `/${req.path}`;
      reqStream.method = req.method.toUpperCase();
      const hdrs: Record<string, string> = { host: '127.0.0.1:3000' };
      for (const [k, v] of Object.entries(req.headers || {})) {
        hdrs[k.toLowerCase()] = v;
      }
      const token = req.tokenOverride ?? getToken();
      if (token && !hdrs.authorization) hdrs.authorization = `Bearer ${token}`;
      reqStream.headers = hdrs;

      let status = 200;
      const resHeaders: Record<string, string> = {};
      const chunks: Buffer[] = [];
      const resMock = {
        writeHead(code: number, h?: Record<string, string | number | string[]>) {
          status = code;
          if (h) {
            for (const [k, v] of Object.entries(h)) {
              resHeaders[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
            }
          }
          return this;
        },
        setHeader(name: string, val: string | number | string[]) {
          resHeaders[name.toLowerCase()] = Array.isArray(val) ? val.join(', ') : String(val);
        },
        end(chunk?: string | Buffer) {
          if (chunk !== undefined) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8'));
          }
        }
      } as unknown as ServerResponse;

      await handler(reqStream, resMock);
      const buf = Buffer.concat(chunks);
      const ok = status >= 200 && status < 300;
      if ((req.responseType || 'json') === 'bytes' && ok) {
        return { ok, status, headers: resHeaders, bytes: new Uint8Array(buf) };
      }
      const text = buf.toString('utf8');
      if (req.responseType === 'text') {
        return { ok, status, headers: resHeaders, text };
      }
      let json: unknown;
      try {
        json = text ? JSON.parse(text) : undefined;
      } catch {
        // ignore
      }
      return { ok, status, headers: resHeaders, json, text };
    }
  };
}

function openMockSseStream(
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  token: string,
  clientId: string
): { frames: string[]; close: () => void; ready: Promise<void> } {
  const frames: string[] = [];
  const emitter = new EventEmitter();
  let ended = false;

  const reqStream = new Readable({
    read() {
      this.push(null);
    }
  }) as unknown as IncomingMessage;
  reqStream.url = `/api/events?clientId=${encodeURIComponent(clientId)}`;
  reqStream.method = 'GET';
  reqStream.headers = {
    host: '127.0.0.1:3000',
    authorization: `Bearer ${token}`,
    'x-mindflowy-client-id': clientId
  };

  const resMock = Object.assign(emitter, {
    get writableEnded() {
      return ended;
    },
    destroyed: false,
    writeHead() {
      return this;
    },
    write(chunk: string | Buffer) {
      frames.push(Buffer.isBuffer(chunk) ? chunk.toString('utf8') : chunk);
      return true;
    },
    end(chunk?: string | Buffer) {
      if (chunk) frames.push(Buffer.isBuffer(chunk) ? chunk.toString('utf8') : chunk);
      ended = true;
      emitter.emit('close');
    }
  }) as unknown as ServerResponse & EventEmitter;

  const ready = handler(reqStream, resMock);
  return {
    frames,
    ready,
    close: () => {
      if (!ended) {
        ended = true;
        emitter.emit('close');
      }
    }
  };
}

describe('Phase 2: 3-Way Bidirectional Sync Planner', () => {
  it('computes accurate upload, download, delete, conflict, and zero-loss modify-vs-delete actions', () => {
    const mk = (relPath: string, etag: string): SyncManifestItem => ({
      relPath,
      etag,
      size: 100,
      updatedAt: '2026-12-13T00:00:00.000Z'
    });

    const local: SyncManifestItem[] = [
      mk('same.mm', 'e1'),
      mk('new-local.mm', 'e2'),
      mk('local-edited.mm', 'e3-local'),
      mk('remote-edited.mm', 'e4-base'),
      mk('both-edited.mm', 'e5-local'),
      mk('deleted-remote-unchanged.mm', 'e6-base'),
      mk('deleted-remote-local-edited.mm', 'e7-local-new')
    ];

    const remote: SyncManifestItem[] = [
      mk('same.mm', 'e1'),
      mk('new-remote.mm', 'e8'),
      mk('local-edited.mm', 'e3-base'),
      mk('remote-edited.mm', 'e4-remote'),
      mk('both-edited.mm', 'e5-remote'),
      mk('deleted-local-unchanged.mm', 'e9-base'),
      mk('deleted-local-remote-edited.mm', 'e10-remote-new')
    ];

    const baseline: SyncBaselineMap = {
      'same.mm': { etag: 'e1', syncedAt: '2026-12-12T00:00:00.000Z' },
      'local-edited.mm': { etag: 'e3-base', syncedAt: '2026-12-12T00:00:00.000Z' },
      'remote-edited.mm': { etag: 'e4-base', syncedAt: '2026-12-12T00:00:00.000Z' },
      'both-edited.mm': { etag: 'e5-base', syncedAt: '2026-12-12T00:00:00.000Z' },
      'deleted-remote-unchanged.mm': { etag: 'e6-base', syncedAt: '2026-12-12T00:00:00.000Z' },
      'deleted-remote-local-edited.mm': { etag: 'e7-base', syncedAt: '2026-12-12T00:00:00.000Z' },
      'deleted-local-unchanged.mm': { etag: 'e9-base', syncedAt: '2026-12-12T00:00:00.000Z' },
      'deleted-local-remote-edited.mm': { etag: 'e10-base', syncedAt: '2026-12-12T00:00:00.000Z' }
    };

    const plan = planBidirectionalSync(local, remote, baseline);
    const byPath = Object.fromEntries(plan.map((a) => [a.relPath, a]));

    expect(byPath['same.mm'].kind).toBe('noop');
    expect(byPath['new-local.mm'].kind).toBe('upload');
    expect(byPath['new-remote.mm'].kind).toBe('download');
    expect(byPath['local-edited.mm']).toMatchObject({
      kind: 'upload',
      expectedRemoteEtag: 'e3-base'
    });
    expect(byPath['remote-edited.mm'].kind).toBe('download');
    expect(byPath['both-edited.mm'].kind).toBe('conflict');
    expect(byPath['deleted-remote-unchanged.mm'].kind).toBe('delete-local');
    expect(byPath['deleted-local-unchanged.mm'].kind).toBe('delete-remote');
    // Modify beats delete so no edits are ever lost
    expect(byPath['deleted-remote-local-edited.mm'].kind).toBe('upload');
    expect(byPath['deleted-local-remote-edited.mm'].kind).toBe('download');
  });
});

describe('Phase 2: Deep Link & Cross-Client Handoff URLs', () => {
  it('builds and parses mindflowy:// deep links and self-hosted web handoff URLs safely', () => {
    const deepLink = buildMindFlowyDeepLink({
      serverUrl: 'https://mindmap.example.com/',
      filePath: '产品研发/2027路线图.mm',
      topicId: 't_root_1'
    });
    expect(deepLink.startsWith('mindflowy://open?')).toBe(true);

    const parsed = parseMindFlowyDeepLink(deepLink);
    expect(parsed).toEqual({
      action: 'open',
      serverUrl: 'https://mindmap.example.com',
      filePath: '产品研发/2027路线图.mm',
      topicId: 't_root_1'
    });

    // Rejects path traversal & non-http(s) server URLs
    const malicious = parseMindFlowyDeepLink(
      'mindflowy://open?server=javascript:alert(1)&path=../../etc/passwd.mm'
    );
    expect(malicious).toEqual({ action: 'open' });

    const webUrl = buildSelfHostedWebUrl('https://mindmap.example.com', {
      filePath: 'work/plan.mm',
      topicId: 'node_42'
    });
    expect(webUrl).toBeTruthy();
    const webParsed = parseWebQueryOpenParams(new URL(webUrl!).search);
    expect(webParsed).toEqual({ filePath: 'work/plan.mm', topicId: 'node_42' });
  });
});

describe('Phase 2: Live SSE Events, Presence Isolation, Live Share Updates & Sync Manifest', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    resetAuthRateLimitsForTests();
    while (tempDirs.length > 0) {
      await rm(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it('streams space-isolated SSE events, tracks soft edit presence, and updates live shares in place', async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mindflowy-p2-'));
    tempDirs.push(dataDir);
    const handler = createMindFlowyHandler({ dataDir, authMode: 'multi-user' });

    let adminToken = '';
    const adminClient = new RemoteServerClient({
      clientId: 'cli_admin_desktop',
      transport: createInProcessTransport(handler, () => adminToken)
    });
    const adminSession = await adminClient.setupAdmin({
      username: 'admin',
      password: 'password123'
    });
    adminToken = adminSession.token;

    await adminClient.createAdminUser({
      username: 'alice',
      password: 'alice-password',
      role: 'member'
    });

    let aliceToken = '';
    const aliceClient = new RemoteServerClient({
      clientId: 'cli_alice_web',
      transport: createInProcessTransport(handler, () => aliceToken)
    });
    const aliceLogin = await aliceClient.login({ username: 'alice', password: 'alice-password' });
    if (aliceLogin.requires2FA) throw new Error('Unexpected 2FA');
    aliceToken = aliceLogin.token;

    // Open SSE streams for Admin (2nd device) and Alice
    const adminStream = openMockSseStream(handler, adminToken, 'cli_admin_web');
    const aliceStream = openMockSseStream(handler, aliceToken, 'cli_alice_desktop');
    await Promise.all([adminStream.ready, aliceStream.ready]);

    try {
      expect(adminStream.frames.join('')).toContain('"type":"connected"');
      expect(aliceStream.frames.join('')).toContain('"type":"connected"');

      // Admin saves a file -> Admin's other device gets file-updated SSE, Alice gets NOTHING
      const xml = '<?xml version="1.0"?><map version="1.0.1"><node TEXT="Live Sync"/></map>';
      const saved = await adminClient.writeFile('team/live.mm', xml);

      expect(adminStream.frames.join('')).toContain('"type":"file-updated"');
      expect(adminStream.frames.join('')).toContain('"path":"team/live.mm"');
      expect(adminStream.frames.join('')).toContain(`"etag":"${saved.etag}"`);
      expect(aliceStream.frames.join('')).not.toContain('team/live.mm');

      // Sync manifest returns exact ETag for admin's space only
      const manifest = await adminClient.getSyncManifest();
      expect(manifest.entries).toHaveLength(1);
      expect(manifest.entries[0]).toMatchObject({
        relPath: 'team/live.mm',
        etag: saved.etag
      });
      expect((await aliceClient.getSyncManifest()).entries).toHaveLength(0);

      // Soft edit lock / presence heartbeat
      const activeList = await adminClient.heartbeatPresence({
        filePath: 'team/live.mm',
        deviceName: 'MacBook Pro',
        active: true
      });
      expect(activeList).toHaveLength(1);
      expect(activeList[0].deviceName).toBe('MacBook Pro');
      expect(adminStream.frames.join('')).toContain('"type":"presence-updated"');
      expect(aliceStream.frames.join('')).not.toContain('MacBook Pro');

      // Release presence lock
      const cleared = await adminClient.heartbeatPresence({
        filePath: 'team/live.mm',
        active: false
      });
      expect(cleared).toHaveLength(0);

      // Live Share: create bound to sourcePath, then refresh HTML in place keeping identical share ID
      const createdShare = await adminClient.createShare({
        title: 'Live Share v1',
        htmlContent: '<html><body>Version 1</body></html>',
        sourcePath: 'team/live.mm'
      });
      expect(createdShare.share.sourcePath).toBe('team/live.mm');

      const updatedShare = await adminClient.updateShare(createdShare.share.id, {
        title: 'Live Share v2',
        htmlContent: '<html><body>Version 2 Updated</body></html>',
        sourcePath: 'team/live.mm'
      });
      expect(updatedShare.share.id).toBe(createdShare.share.id);
      expect(updatedShare.url).toBe(createdShare.url);
      expect(updatedShare.share.title).toBe('Live Share v2');

      // Alice cannot overwrite Admin's live share
      await expect(
        aliceClient.updateShare(createdShare.share.id, {
          htmlContent: '<html>Hacked</html>'
        })
      ).rejects.toThrow();

      // Public /s/:id now serves Version 2 HTML
      const publicTransport = createInProcessTransport(handler, () => '');
      const publicPage = await publicTransport.request({
        method: 'GET',
        path: createdShare.url,
        responseType: 'text'
      });
      expect(publicPage.status).toBe(200);
      expect(publicPage.text).toContain('Version 2 Updated');

      // Server-managed AI config discovery works via RemoteServerClient under multi-user auth
      const aiCfg = await adminClient.getAIConfig();
      expect(typeof aiCfg.serverManagedAvailable).toBe('boolean');
    } finally {
      adminStream.close();
      aliceStream.close();
    }
  });
});
