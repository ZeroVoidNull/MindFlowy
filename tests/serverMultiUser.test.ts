import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { resetAuthRateLimitsForTests } from '../server/auth';
import { createMindFlowyHandler } from '../server/index';

interface MockResponse {
  status: number;
  headers: Record<string, string | number | string[]>;
  body: Buffer;
  text: () => string;
  json: <T = unknown>() => T;
}

async function invoke(
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  method: string,
  url: string,
  opts: { headers?: Record<string, string>; body?: string | Buffer; token?: string } = {}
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
  const normalizedHeaders = Object.fromEntries(
    Object.entries(opts.headers || {}).map(([k, v]) => [k.toLowerCase(), v])
  );
  if (opts.token && !normalizedHeaders.authorization) {
    normalizedHeaders.authorization = `Bearer ${opts.token}`;
  }
  reqStream.headers = {
    host: '127.0.0.1:3000',
    ...normalizedHeaders
  };

  let statusCode = 200;
  const headers: Record<string, string | number | string[]> = {};
  const chunks: Buffer[] = [];

  const resMock = {
    writeHead(status: number, hdrs?: Record<string, string | number | string[]>) {
      statusCode = status;
      if (hdrs) {
        for (const [k, v] of Object.entries(hdrs)) {
          headers[k.toLowerCase()] = v;
        }
      }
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

describe('Self-Hosted Multi-User Auth, Space Isolation & ETag Optimistic Locking', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    resetAuthRateLimitsForTests();
    while (tempDirs.length > 0) {
      await rm(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  const makeTempDir = async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'mindflowy-mu-'));
    tempDirs.push(dir);
    return dir;
  };

  it('guides first-run admin setup, migrates legacy files, and blocks duplicate setup', async () => {
    const dataDir = await makeTempDir();
    // Seed legacy single-space files before upgrading to multi-user
    await mkdir(path.join(dataDir, 'mindmaps'), { recursive: true });
    await mkdir(path.join(dataDir, 'markers'), { recursive: true });
    await writeFile(
      path.join(dataDir, 'mindmaps', 'legacy.mm'),
      '<?xml version="1.0"?><map version="1.0.1"><node TEXT="Legacy Map"/></map>',
      'utf8'
    );
    await writeFile(
      path.join(dataDir, 'markers', 'library.json'),
      JSON.stringify([{ id: 'grp-legacy', name: 'Legacy', selectionMode: 'single', markers: [] }]),
      'utf8'
    );

    const handler = createMindFlowyHandler({ dataDir, authMode: 'multi-user' });

    const healthBefore = await invoke(handler, 'GET', '/api/health');
    expect(healthBefore.status).toBe(200);
    expect(healthBefore.json()).toMatchObject({
      ok: true,
      mode: 'self-hosted',
      authMode: 'multi-user',
      authRequired: true,
      setupRequired: true,
      registrationEnabled: false
    });

    // Unauthenticated API access must fail
    expect((await invoke(handler, 'GET', '/api/files')).status).toBe(401);

    // Initialize first admin
    const setupRes = await invoke(handler, 'POST', '/api/auth/setup', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'admin',
        password: 'admin-password-123',
        displayName: 'System Admin'
      })
    });
    expect(setupRes.status).toBe(200);
    const setupJson = setupRes.json<{
      token: string;
      user: { id: string; username: string; role: string };
      migratedLegacyFiles: number;
      migratedLegacyMarkers: boolean;
    }>();
    expect(setupJson.user.username).toBe('admin');
    expect(setupJson.user.role).toBe('admin');
    expect(setupJson.migratedLegacyFiles).toBe(1);
    expect(setupJson.migratedLegacyMarkers).toBe(true);

    // Duplicate setup rejected with 409
    const setupAgain = await invoke(handler, 'POST', '/api/auth/setup', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'hacker', password: 'password123' })
    });
    expect(setupAgain.status).toBe(409);

    // Migrated files & markers are accessible in admin's isolated space
    const filesRes = await invoke(handler, 'GET', '/api/files', { token: setupJson.token });
    expect(filesRes.status).toBe(200);
    expect(filesRes.json<{ files: Array<{ name: string }> }>().files.map((f) => f.name)).toContain(
      'legacy.mm'
    );

    const markersRes = await invoke(handler, 'GET', '/api/markers', { token: setupJson.token });
    expect(markersRes.text()).toContain('grp-legacy');

    const healthAfter = await invoke(handler, 'GET', '/api/health');
    expect(healthAfter.json<{ setupRequired: boolean }>().setupRequired).toBe(false);
  });

  it('strictly isolates mindmaps, markers, themes, templates, snapshots, and shares per user', async () => {
    const dataDir = await makeTempDir();
    const handler = createMindFlowyHandler({ dataDir, authMode: 'multi-user' });

    const adminSetup = (
      await invoke(handler, 'POST', '/api/auth/setup', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'password123' })
      })
    ).json<{ token: string; user: { id: string } }>();

    // Admin creates Alice
    const createAlice = await invoke(handler, 'POST', '/api/admin/users', {
      token: adminSetup.token,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'alice',
        password: 'alice-password',
        displayName: 'Alice',
        role: 'member'
      })
    });
    expect(createAlice.status).toBe(200);

    // Alice logs in
    const aliceLogin = (
      await invoke(handler, 'POST', '/api/auth/login', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'alice-password' })
      })
    ).json<{ token: string; user: { id: string; role: string } }>();
    expect(aliceLogin.user.role).toBe('member');

    // Member cannot access admin user management
    expect((await invoke(handler, 'GET', '/api/admin/users', { token: aliceLogin.token })).status).toBe(403);

    // Admin writes private map, marker, theme, template, snapshot, and share
    const adminXml = '<?xml version="1.0"?><map version="1.0.1"><node TEXT="Admin Secret"/></map>';
    await invoke(handler, 'PUT', '/api/files/admin-secret.mm', {
      token: adminSetup.token,
      body: adminXml
    });
    await invoke(handler, 'PUT', '/api/markers', {
      token: adminSetup.token,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{ id: 'adm-m', name: 'AdminOnly', selectionMode: 'single', markers: [] }])
    });
    await invoke(handler, 'PUT', '/api/assets/themes', {
      token: adminSetup.token,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{ id: 'user-adm', name: 'AdminTheme' }])
    });
    await invoke(handler, 'PUT', '/api/assets/templates/adm-tpl.mm', {
      token: adminSetup.token,
      body: adminXml
    });
    const adminSnap = (
      await invoke(handler, 'POST', '/api/assets/history', {
        token: adminSetup.token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filePath: 'admin-secret.mm',
          docTitle: 'Admin Secret',
          topicCount: 1,
          xmlContent: adminXml
        })
      })
    ).json<{ snapshot: { id: string } }>();
    const adminShare = (
      await invoke(handler, 'POST', '/api/shares', {
        token: adminSetup.token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Admin Public', htmlContent: '<html>Admin</html>' })
      })
    ).json<{ share: { id: string } }>();

    // Alice writes her own map
    const aliceXml = '<?xml version="1.0"?><map version="1.0.1"><node TEXT="Alice Map"/></map>';
    await invoke(handler, 'PUT', '/api/files/alice-plan.mm', {
      token: aliceLogin.token,
      body: aliceXml
    });

    // Verify Alice cannot see or read ANY of Admin's space data
    const aliceFiles = (await invoke(handler, 'GET', '/api/files', { token: aliceLogin.token })).json<{
      files: Array<{ name: string }>;
    }>();
    expect(aliceFiles.files.map((f) => f.name)).toEqual(['alice-plan.mm']);
    expect(
      (await invoke(handler, 'GET', '/api/files/admin-secret.mm', { token: aliceLogin.token })).status
    ).toBe(404);
    expect((await invoke(handler, 'GET', '/api/markers', { token: aliceLogin.token })).text()).toBe(
      '[]'
    );
    expect(
      (await invoke(handler, 'GET', '/api/assets/themes', { token: aliceLogin.token })).text()
    ).toBe('[]');
    expect(
      (
        await invoke(handler, 'GET', '/api/assets/templates', { token: aliceLogin.token })
      ).json<{ templates: unknown[] }>().templates
    ).toHaveLength(0);
    expect(
      (
        await invoke(handler, 'GET', `/api/assets/history/${adminSnap.snapshot.id}`, {
          token: aliceLogin.token
        })
      ).status
    ).toBe(404);

    // Alice cannot list or delete Admin's share, but public /s/:id remains viewable
    expect(
      (await invoke(handler, 'GET', '/api/shares', { token: aliceLogin.token })).json<{
        shares: unknown[];
      }>().shares
    ).toHaveLength(0);
    expect(
      (
        await invoke(handler, 'DELETE', `/api/shares/${adminShare.share.id}`, {
          token: aliceLogin.token
        })
      ).status
    ).toBe(404);
    expect((await invoke(handler, 'GET', `/s/${adminShare.share.id}`)).status).toBe(200);
  });

  it('enforces ETag If-Match optimistic locking and returns 409 ETAG_CONFLICT on stale writes', async () => {
    const dataDir = await makeTempDir();
    const handler = createMindFlowyHandler({ dataDir, authMode: 'multi-user' });
    const { token } = (
      await invoke(handler, 'POST', '/api/auth/setup', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'password123' })
      })
    ).json<{ token: string }>();

    const v1 = '<?xml version="1.0"?><map version="1.0.1"><node TEXT="V1"/></map>';
    const v2 = '<?xml version="1.0"?><map version="1.0.1"><node TEXT="V2"/></map>';
    const staleWrite = '<?xml version="1.0"?><map version="1.0.1"><node TEXT="Stale"/></map>';

    const put1 = await invoke(handler, 'PUT', '/api/files/roadmap.mm', { token, body: v1 });
    expect(put1.status).toBe(200);
    const etag1 = put1.json<{ etag: string }>().etag;
    expect(etag1).toBeTruthy();

    // GET returns matching ETag header
    const get1 = await invoke(handler, 'GET', '/api/files/roadmap.mm', { token });
    expect(get1.status).toBe(200);
    expect(get1.headers.etag).toBe(`"${etag1}"`);

    // Device B saves with matching If-Match -> succeeds and yields new ETag
    const put2 = await invoke(handler, 'PUT', '/api/files/roadmap.mm', {
      token,
      headers: { 'If-Match': `"${etag1}"` },
      body: v2
    });
    expect(put2.status).toBe(200);
    const etag2 = put2.json<{ etag: string }>().etag;
    expect(etag2).not.toBe(etag1);

    // Device A attempts to save using stale etag1 -> rejected with 409 ETAG_CONFLICT
    const conflict = await invoke(handler, 'PUT', '/api/files/roadmap.mm', {
      token,
      headers: { 'If-Match': `"${etag1}"` },
      body: staleWrite
    });
    expect(conflict.status).toBe(409);
    expect(conflict.json()).toMatchObject({
      code: 'ETAG_CONFLICT',
      serverEtag: etag2
    });

    // Disk file remains untouched as v2
    const getAfter = await invoke(handler, 'GET', '/api/files/roadmap.mm', { token });
    expect(getAfter.text()).toBe(v2);
  });

  it('supports password change, logout revocation, admin disable/delete safeguards, and login rate limiting', async () => {
    const dataDir = await makeTempDir();
    const handler = createMindFlowyHandler({
      dataDir,
      authMode: 'multi-user',
      allowRegistration: true
    });

    const admin = (
      await invoke(handler, 'POST', '/api/auth/setup', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'password123' })
      })
    ).json<{ token: string; user: { id: string } }>();

    // Self-registration works when allowRegistration=true
    const bobReg = await invoke(handler, 'POST', '/api/auth/register', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'bob', password: 'bob-password', displayName: 'Bob' })
    });
    expect(bobReg.status).toBe(200);
    const bob = bobReg.json<{ token: string; user: { id: string } }>();

    // Second session for Bob
    const bob2 = (
      await invoke(handler, 'POST', '/api/auth/login', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'bob', password: 'bob-password' })
      })
    ).json<{ token: string }>();

    // Bob changes password -> current session stays valid, other session revoked
    const chg = await invoke(handler, 'POST', '/api/auth/password', {
      token: bob.token,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'bob-password', newPassword: 'bob-new-password' })
    });
    expect(chg.status).toBe(200);
    expect((await invoke(handler, 'GET', '/api/auth/me', { token: bob.token })).status).toBe(200);
    expect((await invoke(handler, 'GET', '/api/auth/me', { token: bob2.token })).status).toBe(401);

    // Admin disables Bob -> Bob's active session immediately fails
    const disableRes = await invoke(handler, 'PATCH', `/api/admin/users/${bob.user.id}`, {
      token: admin.token,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ disabled: true })
    });
    expect(disableRes.status).toBe(200);
    expect((await invoke(handler, 'GET', '/api/auth/me', { token: bob.token })).status).toBe(401);

    // Cannot disable or delete the last active admin
    expect(
      (
        await invoke(handler, 'PATCH', `/api/admin/users/${admin.user.id}`, {
          token: admin.token,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ disabled: true })
        })
      ).status
    ).toBe(400);
    expect(
      (await invoke(handler, 'DELETE', `/api/admin/users/${admin.user.id}`, { token: admin.token }))
        .status
    ).toBe(400);

    // Admin deletes Bob cleanly
    expect(
      (
        await invoke(handler, 'DELETE', `/api/admin/users/${bob.user.id}?purge=true`, {
          token: admin.token
        })
      ).status
    ).toBe(200);

    // Logout revokes admin session
    expect((await invoke(handler, 'POST', '/api/auth/logout', { token: admin.token })).status).toBe(
      200
    );
    expect((await invoke(handler, 'GET', '/api/auth/me', { token: admin.token })).status).toBe(401);

    // Rate limiting kicks in after repeated wrong password attempts
    for (let i = 0; i < 10; i++) {
      const fail = await invoke(handler, 'POST', '/api/auth/login', {
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.5' },
        body: JSON.stringify({ username: 'admin', password: 'wrong-password' })
      });
      expect(fail.status).toBe(401);
    }
    const throttled = await invoke(handler, 'POST', '/api/auth/login', {
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.5' },
      body: JSON.stringify({ username: 'admin', password: 'wrong-password' })
    });
    expect(throttled.status).toBe(429);
  });
});
