import { mkdtemp, rm } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { resetAuthRateLimitsForTests } from '../server/auth';
import { createMindFlowyHandler } from '../server/index';
import { mergeUserThemeLists, BUILTIN_THEMES } from '../src/core/themes/presets';
import {
  RemoteConflictError,
  RemoteServerClient,
  RemoteUnauthorizedError,
  type RemoteTransport,
  type RemoteTransportRequest,
  type RemoteTransportResponse
} from '../src/platform/remoteServerClient';

function createInProcessHandlerTransport(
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
      if (token && !hdrs.authorization) {
        hdrs.authorization = `Bearer ${token}`;
      }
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
      const mode = req.responseType || 'json';

      if (mode === 'bytes' && ok) {
        return { ok, status, headers: resHeaders, bytes: new Uint8Array(buf) };
      }
      const text = buf.toString('utf8');
      if (mode === 'text') {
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

describe('RemoteServerClient & Asset Sync Utilities', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    resetAuthRateLimitsForTests();
    while (tempDirs.length > 0) {
      await rm(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it('round-trips multi-user auth, files with ETag conflict detection, and all synced assets', async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mindflowy-client-'));
    tempDirs.push(dataDir);
    const handler = createMindFlowyHandler({ dataDir, authMode: 'multi-user' });

    let token = '';
    const client = new RemoteServerClient({
      baseUrl: 'http://localhost:3000',
      transport: createInProcessHandlerTransport(handler, () => token)
    });

    const health = await client.getHealth();
    expect(health.authMode).toBe('multi-user');
    expect(health.setupRequired).toBe(true);
    expect(health.capabilities).toContain('multi-user');
    expect(health.capabilities).toContain('etag');

    // Unauthenticated call throws RemoteUnauthorizedError
    await expect(client.listEntries()).rejects.toBeInstanceOf(RemoteUnauthorizedError);

    // Setup admin via client
    const session = await client.setupAdmin({
      username: 'owner',
      password: 'owner-password',
      displayName: 'Owner'
    });
    token = session.token;

    const me = await client.getMe();
    expect(me.user?.username).toBe('owner');
    expect(me.user?.role).toBe('admin');

    // Write file & read back with ETag
    const xml1 = '<?xml version="1.0"?><map version="1.0.1"><node TEXT="Cloud 1"/></map>';
    const xml2 = '<?xml version="1.0"?><map version="1.0.1"><node TEXT="Cloud 2"/></map>';
    const w1 = await client.writeFile('work/plan.mm', xml1);
    expect(w1.etag).toBeTruthy();

    const r1 = await client.readFileWithMeta('work/plan.mm');
    expect(new TextDecoder().decode(r1.data)).toBe(xml1);
    expect(r1.etag).toBe(w1.etag);

    // Update with valid ETag succeeds
    const w2 = await client.writeFile('work/plan.mm', xml2, { expectedEtag: r1.etag });
    expect(w2.etag).not.toBe(r1.etag);

    // Update with stale ETag throws RemoteConflictError
    await expect(
      client.writeFile('work/plan.mm', xml1, { expectedEtag: r1.etag })
    ).rejects.toBeInstanceOf(RemoteConflictError);

    // Markers, themes, templates, history snapshots, and shares sync cleanly
    await client.putMarkers(JSON.stringify([{ id: 'm1', name: 'Status', selectionMode: 'single', markers: [] }]));
    expect(await client.getMarkers()).toContain('Status');

    const customTheme = { ...structuredClone(BUILTIN_THEMES[0]), id: 'user-th-1', name: 'Ocean' };
    await client.putThemes(JSON.stringify([customTheme]));
    expect(await client.getThemes()).toContain('Ocean');

    const tplMeta = await client.putTemplate('Sprint Template.mm', xml1);
    expect(tplMeta.title).toBe('Sprint Template');
    expect((await client.listTemplates()).map((t) => t.name)).toContain('Sprint Template.mm');
    expect(await client.readTemplate('Sprint Template.mm')).toBe(xml1);

    const snap = await client.createSnapshot({
      filePath: 'work/plan.mm',
      docTitle: 'plan',
      topicCount: 3,
      xmlContent: xml2
    });
    expect((await client.listSnapshots()).map((s) => s.id)).toContain(snap.id);
    expect((await client.readSnapshot(snap.id)).xmlContent).toBe(xml2);

    const share = await client.createShare({
      title: 'Shared Plan',
      htmlContent: '<html>plan</html>'
    });
    expect((await client.listShares()).map((s) => s.id)).toContain(share.share.id);
    await client.deleteShare(share.share.id);
    expect(await client.listShares()).toHaveLength(0);
  });

  it('merges custom themes cleanly with primary precedence', () => {
    const base = structuredClone(BUILTIN_THEMES[0]);
    const local = [{ ...base, id: 'user-1', name: 'Local Override' }];
    const remote = [
      { ...base, id: 'user-1', name: 'Remote Old' },
      { ...base, id: 'user-2', name: 'Remote Only' }
    ];
    const merged = mergeUserThemeLists(local, remote);
    expect(merged.map((t) => `${t.id}:${t.name}`).sort()).toEqual([
      'user-1:Local Override',
      'user-2:Remote Only'
    ]);
  });
});
