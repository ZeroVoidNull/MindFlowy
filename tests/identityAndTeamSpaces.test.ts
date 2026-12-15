import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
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

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'mindflowy-iam-spaces-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  resetAuthRateLimitsForTests();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

async function invokeHandler(
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  opts: {
    method?: string;
    url: string;
    headers?: Record<string, string>;
    body?: string | Buffer;
  }
): Promise<{ status: number; headers: Record<string, string>; body: Buffer }> {
  const rawBody =
    opts.body === undefined
      ? Buffer.alloc(0)
      : Buffer.isBuffer(opts.body)
        ? opts.body
        : Buffer.from(opts.body, 'utf8');

  const req = Readable.from(rawBody.length > 0 ? [rawBody] : []) as unknown as IncomingMessage;
  req.method = opts.method || 'GET';
  req.url = opts.url;
  req.headers = {
    host: '127.0.0.1:3000',
    ...Object.fromEntries(
      Object.entries(opts.headers || {}).map(([k, v]) => [k.toLowerCase(), v])
    )
  };
  (req as unknown as { socket: { remoteAddress: string } }).socket = {
    remoteAddress: '127.0.0.1'
  };

  let status = 200;
  const resHeaders: Record<string, string> = {};
  const chunks: Buffer[] = [];
  let finished = false;

  const res = {
    writeHead(code: number, hdrs?: Record<string, string | number>) {
      status = code;
      if (hdrs) {
        for (const [k, v] of Object.entries(hdrs)) {
          resHeaders[k.toLowerCase()] = String(v);
        }
      }
      return this;
    },
    setHeader(k: string, v: string | number) {
      resHeaders[k.toLowerCase()] = String(v);
    },
    write(chunk: string | Buffer) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return true;
    },
    end(chunk?: string | Buffer) {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      finished = true;
    },
    get writableEnded() {
      return finished;
    }
  } as unknown as ServerResponse;

  await handler(req, res);
  return { status, headers: resHeaders, body: Buffer.concat(chunks) };
}

function parseJson<T>(buf: Buffer): T {
  return JSON.parse(buf.toString('utf8')) as T;
}

function openMockSse(
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  token: string,
  clientId: string,
  spaceId?: string
): { frames: string[]; close: () => void; ready: Promise<void> } {
  const frames: string[] = [];
  const emitter = new EventEmitter();
  let ended = false;
  const reqStream = new Readable({
    read() {
      this.push(null);
    }
  }) as unknown as IncomingMessage;
  const qs = new URLSearchParams({ clientId });
  if (spaceId) qs.set('spaceId', spaceId);
  reqStream.url = `/api/events?${qs.toString()}`;
  reqStream.method = 'GET';
  reqStream.headers = {
    host: '127.0.0.1:3000',
    authorization: `Bearer ${token}`,
    'x-mindflowy-client-id': clientId,
    ...(spaceId ? { 'x-mindflowy-space-id': spaceId } : {})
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

describe('Identity, Quotas, Sessions & Invite Codes', () => {
  it('supports invite-code registration with inherited permissions/quota, enforces quotas & permissions, and manages device sessions', async () => {
    const dataDir = createTempDir();
    const handler = createMindFlowyHandler({
      dataDir,
      authMode: 'multi-user',
      allowRegistration: false
    });

    // 1. Setup initial admin
    const setupRes = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/setup',
      body: JSON.stringify({
        username: 'boss',
        password: 'password123',
        displayName: 'Boss',
        deviceName: 'MacBook Pro'
      })
    });
    expect(setupRes.status).toBe(200);
    const adminToken1 = parseJson<{ token: string; user: { id: string } }>(setupRes.body).token;

    // 2. Open registration without invite code must be rejected (403)
    const noInviteReg = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/register',
      body: JSON.stringify({ username: 'bob', password: 'password123' })
    });
    expect(noInviteReg.status).toBe(403);
    expect(parseJson<{ code: string }>(noInviteReg.body).code).toBe('REGISTRATION_DISABLED');

    // 3. Admin creates a 1-use invite code with restricted permissions & tight 200-byte quota
    const invCreate = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/admin/invites',
      headers: { Authorization: `Bearer ${adminToken1}` },
      body: JSON.stringify({
        role: 'member',
        maxUses: 1,
        quotaBytes: 200,
        permissions: { canUseAI: false, canShare: false, canCreateSpaces: false },
        note: 'Intern onboarding'
      })
    });
    expect(invCreate.status).toBe(200);
    const invite = parseJson<{ invite: { id: string; code: string } }>(invCreate.body).invite;
    expect(invite.code).toMatch(/^MF-/);

    // 4. Bob registers using invite code (case-insensitive)
    const bobReg = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/register',
      body: JSON.stringify({
        username: 'bob',
        password: 'password123',
        displayName: 'Bob',
        inviteCode: invite.code.toLowerCase(),
        deviceName: 'Bob Web'
      })
    });
    expect(bobReg.status).toBe(200);
    const bobSession1 = parseJson<{
      token: string;
      user: {
        id: string;
        quotaBytes: number | null;
        permissions: { canUseAI: boolean; canShare: boolean; canCreateSpaces: boolean };
      };
    }>(bobReg.body);
    expect(bobSession1.user.quotaBytes).toBe(200);
    expect(bobSession1.user.permissions).toEqual({
      canUseAI: false,
      canShare: false,
      canCreateSpaces: false
    });

    // 5. Same 1-use invite cannot be reused
    const reuseRes = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/register',
      body: JSON.stringify({
        username: 'charlie',
        password: 'password123',
        inviteCode: invite.code
      })
    });
    expect(reuseRes.status).toBe(400);
    expect(parseJson<{ code: string }>(reuseRes.body).code).toBe('INVITE_EXHAUSTED');

    // 6. Permission enforcement for Bob: AI, Share, Create Space all denied
    const bobAiCfg = await invokeHandler(handler, {
      method: 'GET',
      url: '/api/ai/config',
      headers: { Authorization: `Bearer ${bobSession1.token}` }
    });
    expect(bobAiCfg.status).toBe(200);
    expect(
      parseJson<{ serverManagedAvailable: boolean; deniedByPermission?: boolean }>(bobAiCfg.body)
    ).toEqual({ serverManagedAvailable: false, deniedByPermission: true });

    const bobAiChat = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/ai/chat',
      headers: { Authorization: `Bearer ${bobSession1.token}` },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] })
    });
    expect(bobAiChat.status).toBe(403);

    const bobShare = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/shares',
      headers: { Authorization: `Bearer ${bobSession1.token}` },
      body: JSON.stringify({ title: 'Denied', htmlContent: '<html></html>' })
    });
    expect(bobShare.status).toBe(403);

    const bobSpace = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/spaces',
      headers: { Authorization: `Bearer ${bobSession1.token}` },
      body: JSON.stringify({ name: 'Unauthorized Space' })
    });
    expect(bobSpace.status).toBe(403);

    // 7. Personal storage quota enforcement (200 bytes)
    const smallXml = '<map><node TEXT="OK"/></map>'; // 28 bytes
    const okWrite = await invokeHandler(handler, {
      method: 'PUT',
      url: '/api/files/small.mm',
      headers: { Authorization: `Bearer ${bobSession1.token}` },
      body: smallXml
    });
    expect(okWrite.status).toBe(200);

    // Replacing existing file under 200B still works (does not double-count old file)
    const replaceXml = `<map><node TEXT="${'a'.repeat(150)}"/></map>`; // ~180 bytes
    const okReplace = await invokeHandler(handler, {
      method: 'PUT',
      url: '/api/files/small.mm',
      headers: { Authorization: `Bearer ${bobSession1.token}` },
      body: replaceXml
    });
    expect(okReplace.status).toBe(200);

    // Writing another file exceeding 200B fails with 413 QUOTA_EXCEEDED
    const overQuota = await invokeHandler(handler, {
      method: 'PUT',
      url: '/api/files/overflow.mm',
      headers: { Authorization: `Bearer ${bobSession1.token}` },
      body: '<map><node TEXT="too big now because small.mm already uses ~180 bytes"/></map>'
    });
    expect(overQuota.status).toBe(413);
    expect(parseJson<{ code: string }>(overQuota.body).code).toBe('QUOTA_EXCEEDED');

    // 8. Self-service profile displayName update
    const profRes = await invokeHandler(handler, {
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: { Authorization: `Bearer ${bobSession1.token}` },
      body: JSON.stringify({ displayName: 'Robert Chen' })
    });
    expect(profRes.status).toBe(200);
    expect(parseJson<{ user: { displayName: string } }>(profRes.body).user.displayName).toBe(
      'Robert Chen'
    );

    // 9. Multi-device session management: login on 2nd device, list sessions, revoke others
    const bobLogin2 = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/login',
      body: JSON.stringify({
        username: 'bob',
        password: 'password123',
        deviceName: 'Bob Desktop'
      })
    });
    expect(bobLogin2.status).toBe(200);
    const bobToken2 = parseJson<{ token: string }>(bobLogin2.body).token;

    const sesListRes = await invokeHandler(handler, {
      method: 'GET',
      url: '/api/auth/sessions',
      headers: { Authorization: `Bearer ${bobToken2}` }
    });
    expect(sesListRes.status).toBe(200);
    const sessions = parseJson<{ sessions: Array<{ id: string; deviceName: string; isCurrent: boolean }> }>(
      sesListRes.body
    ).sessions;
    expect(sessions.length).toBe(2);
    expect(sessions.find((s) => s.isCurrent)?.deviceName).toBe('Bob Desktop');

    const revokeOthers = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/sessions/revoke-others',
      headers: { Authorization: `Bearer ${bobToken2}` }
    });
    expect(revokeOthers.status).toBe(200);
    expect(parseJson<{ revokedCount: number }>(revokeOthers.body).revokedCount).toBe(1);

    // Token 1 is now invalid (401), Token 2 remains valid (200)
    const checkOld = await invokeHandler(handler, {
      method: 'GET',
      url: '/api/auth/me',
      headers: { Authorization: `Bearer ${bobSession1.token}` }
    });
    expect(checkOld.status).toBe(401);

    const checkCurrent = await invokeHandler(handler, {
      method: 'GET',
      url: '/api/auth/me',
      headers: { Authorization: `Bearer ${bobToken2}` }
    });
    expect(checkCurrent.status).toBe(200);
  });
});

describe('Team Shared Spaces, Collaborator RBAC & Space Deep Links', () => {
  it('enforces Owner/Admin/Editor/Viewer RBAC, isolates SSE by space, handles ownership transfer & user deletion cleanup', async () => {
    const dataDir = createTempDir();
    const handler = createMindFlowyHandler({
      dataDir,
      authMode: 'multi-user',
      allowRegistration: true
    });

    // Setup Alice (admin), Bob (editor), Carol (viewer), Dave (outsider)
    const aliceSetup = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/setup',
      body: JSON.stringify({ username: 'alice', password: 'password123', displayName: 'Alice' })
    });
    const aliceToken = parseJson<{ token: string; user: { id: string } }>(aliceSetup.body).token;

    const bobReg = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/register',
      body: JSON.stringify({ username: 'bob', password: 'password123', displayName: 'Bob' })
    });
    const bobData = parseJson<{ token: string; user: { id: string } }>(bobReg.body);

    const carolReg = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/register',
      body: JSON.stringify({ username: 'carol', password: 'password123', displayName: 'Carol' })
    });
    const carolData = parseJson<{ token: string; user: { id: string } }>(carolReg.body);

    const daveReg = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/register',
      body: JSON.stringify({ username: 'dave', password: 'password123', displayName: 'Dave' })
    });
    const daveData = parseJson<{ token: string; user: { id: string } }>(daveReg.body);

    // 1. Authenticated user directory search
    const dirRes = await invokeHandler(handler, {
      method: 'GET',
      url: '/api/users/directory?q=car',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    expect(dirRes.status).toBe(200);
    expect(parseJson<{ users: Array<{ username: string }> }>(dirRes.body).users).toEqual([
      expect.objectContaining({ username: 'carol' })
    ]);

    // 2. Alice creates a team shared space
    const createSpaceRes = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/spaces',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: JSON.stringify({ name: 'Product Eng', description: 'Shared maps' })
    });
    expect(createSpaceRes.status).toBe(200);
    const spaceId = parseJson<{ space: { id: string } }>(createSpaceRes.body).space.id;
    expect(spaceId).toMatch(/^team_/);

    // 3. Add Bob as editor, Carol as viewer
    const addBob = await invokeHandler(handler, {
      method: 'POST',
      url: `/api/spaces/${spaceId}/members`,
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: JSON.stringify({ usernameOrUserId: 'bob', role: 'editor' })
    });
    expect(addBob.status).toBe(200);

    const addCarol = await invokeHandler(handler, {
      method: 'POST',
      url: `/api/spaces/${spaceId}/members`,
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: JSON.stringify({ usernameOrUserId: 'carol', role: 'viewer' })
    });
    expect(addCarol.status).toBe(200);

    // 4. Outsider Dave is forbidden from accessing team space files & SSE
    const daveFiles = await invokeHandler(handler, {
      method: 'GET',
      url: '/api/files',
      headers: {
        Authorization: `Bearer ${daveData.token}`,
        'X-MindFlowy-Space-Id': spaceId
      }
    });
    expect(daveFiles.status).toBe(403);
    expect(parseJson<{ code: string }>(daveFiles.body).code).toBe('SPACE_FORBIDDEN');

    const daveSse = await invokeHandler(handler, {
      method: 'GET',
      url: `/api/events?spaceId=${spaceId}`,
      headers: { Authorization: `Bearer ${daveData.token}` }
    });
    expect(daveSse.status).toBe(403);

    // 5. Subscribe SSE for Carol (team space) and Dave (personal space) to verify space isolation
    const carolSse = openMockSse(handler, carolData.token, 'carol-cli', spaceId);
    const davePersonalSse = openMockSse(handler, daveData.token, 'dave-cli');
    await new Promise((r) => setTimeout(r, 15));

    // 6. Editor Bob writes a mindmap into the team space -> Carol receives SSE, Dave does NOT
    const bobWrite = await invokeHandler(handler, {
      method: 'PUT',
      url: '/api/files/roadmap.mm',
      headers: {
        Authorization: `Bearer ${bobData.token}`,
        'X-MindFlowy-Space-Id': spaceId,
        'X-MindFlowy-Client-Id': 'bob-cli'
      },
      body: '<map><node TEXT="Team Roadmap"/></map>'
    });
    expect(bobWrite.status).toBe(200);

    expect(carolSse.frames.join('')).toContain('roadmap.mm');
    expect(davePersonalSse.frames.join('')).not.toContain('roadmap.mm');

    carolSse.close();
    davePersonalSse.close();

    // 7. Viewer Carol can READ roadmap.mm (with X-MindFlowy-Can-Write: 0) but CANNOT write/delete/mkdir
    const carolRead = await invokeHandler(handler, {
      method: 'GET',
      url: '/api/files/roadmap.mm',
      headers: {
        Authorization: `Bearer ${carolData.token}`,
        'X-MindFlowy-Space-Id': spaceId
      }
    });
    expect(carolRead.status).toBe(200);
    expect(carolRead.headers['x-mindflowy-can-write']).toBe('0');
    expect(carolRead.body.toString('utf8')).toContain('Team Roadmap');

    const carolWrite = await invokeHandler(handler, {
      method: 'PUT',
      url: '/api/files/roadmap.mm',
      headers: {
        Authorization: `Bearer ${carolData.token}`,
        'X-MindFlowy-Space-Id': spaceId
      },
      body: '<map><node TEXT="Hacked"/></map>'
    });
    expect(carolWrite.status).toBe(403);
    expect(parseJson<{ code: string }>(carolWrite.body).code).toBe('SPACE_READ_ONLY');

    const carolMkdir = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/folders',
      headers: {
        Authorization: `Bearer ${carolData.token}`,
        'X-MindFlowy-Space-Id': spaceId
      },
      body: JSON.stringify({ path: 'secret-folder' })
    });
    expect(carolMkdir.status).toBe(403);

    const carolDel = await invokeHandler(handler, {
      method: 'DELETE',
      url: '/api/files/roadmap.mm',
      headers: {
        Authorization: `Bearer ${carolData.token}`,
        'X-MindFlowy-Space-Id': spaceId
      }
    });
    expect(carolDel.status).toBe(403);

    // 8. Viewer Carol cannot acquire a write presence lock
    const carolPresence = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/events/presence',
      headers: {
        Authorization: `Bearer ${carolData.token}`,
        'X-MindFlowy-Space-Id': spaceId
      },
      body: JSON.stringify({ filePath: 'roadmap.mm', deviceName: 'Carol Web', active: true })
    });
    expect(carolPresence.status).toBe(200);
    expect(parseJson<{ presence: unknown[] }>(carolPresence.body).presence).toEqual([]);

    // 9. Carol can self-leave the space
    const carolLeave = await invokeHandler(handler, {
      method: 'DELETE',
      url: `/api/spaces/${spaceId}/members/${carolData.user.id}`,
      headers: { Authorization: `Bearer ${carolData.token}` }
    });
    expect(carolLeave.status).toBe(200);

    // 10. Ownership transfer from Alice -> Bob, then deleting Bob removes him cleanly & promotes remaining member (Alice) back to owner
    const transferRes = await invokeHandler(handler, {
      method: 'PATCH',
      url: `/api/spaces/${spaceId}/members/${bobData.user.id}`,
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: JSON.stringify({ role: 'owner' })
    });
    expect(transferRes.status).toBe(200);
    const afterTransfer = parseJson<{
      space: { members: Array<{ username: string; role: string }> };
    }>(transferRes.body).space;
    expect(afterTransfer.members.find((m) => m.username === 'bob')?.role).toBe('owner');
    expect(afterTransfer.members.find((m) => m.username === 'alice')?.role).toBe('admin');

    const delBobRes = await invokeHandler(handler, {
      method: 'DELETE',
      url: `/api/admin/users/${bobData.user.id}`,
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    expect(delBobRes.status).toBe(200);

    const aliceSpaces = await invokeHandler(handler, {
      method: 'GET',
      url: '/api/spaces',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const refreshed = parseJson<{
      spaces: Array<{ id: string; myRole: string; memberCount: number }>;
    }>(aliceSpaces.body).spaces;
    expect(refreshed[0].myRole).toBe('owner');
    expect(refreshed[0].memberCount).toBe(1);

    // 11. Deep Link & Web handoff round-trip with spaceId
    const dl = buildMindFlowyDeepLink({
      serverUrl: 'https://notes.example.com',
      spaceId,
      filePath: 'roadmap.mm',
      topicId: 't_root'
    });
    expect(parseMindFlowyDeepLink(dl)).toEqual({
      action: 'open',
      serverUrl: 'https://notes.example.com',
      spaceId,
      filePath: 'roadmap.mm',
      topicId: 't_root'
    });

    const webUrl = buildSelfHostedWebUrl('https://notes.example.com', {
      spaceId,
      filePath: 'roadmap.mm',
      topicId: 't_root'
    });
    expect(webUrl).toBeTruthy();
    const parsedWeb = parseWebQueryOpenParams(new URL(webUrl!).search);
    expect(parsedWeb).toEqual({
      spaceId,
      filePath: 'roadmap.mm',
      topicId: 't_root'
    });
  });
});
