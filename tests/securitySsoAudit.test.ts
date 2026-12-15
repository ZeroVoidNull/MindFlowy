import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { resetAuthRateLimitsForTests } from '../server/auth';
import { createMindFlowyHandler } from '../server/index';
import {
  base32Decode,
  base32Encode,
  generateTotpCode,
  generateTotpSecret,
  verifyTotpCode
} from '../server/totp';
import { parseMindFlowyDeepLink, parseWebSsoTicket } from '../src/core/sync/deepLink';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'mindflowy-sec-sso-'));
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
    host: 'notes.example.com',
    ...Object.fromEntries(
      Object.entries(opts.headers || {}).map(([k, v]) => [k.toLowerCase(), v])
    )
  };
  (req as unknown as { socket: { remoteAddress: string } }).socket = {
    remoteAddress: '10.0.0.8'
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

describe('RFC 6238 TOTP & Base32 Primitives', () => {
  it('round-trips Base32 and verifies RFC 6238 TOTP codes with ±1 window tolerance', () => {
    const raw = Buffer.from('12345678901234567890', 'ascii');
    const encoded = base32Encode(raw);
    expect(encoded).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode(encoded).toString('ascii')).toBe('12345678901234567890');

    // RFC 6238 test vector for SHA-1 at T = 59s -> 287082
    const rfcCode = generateTotpCode(encoded, { timestampMs: 59_000, digits: 6 });
    expect(rfcCode).toBe('287082');

    const secret = generateTotpSecret(20);
    const now = Date.now();
    const cur = generateTotpCode(secret, { timestampMs: now });
    const prev = generateTotpCode(secret, { timestampMs: now - 30_000 });
    expect(verifyTotpCode(secret, cur, { timestampMs: now })).toBe(true);
    expect(verifyTotpCode(secret, prev, { timestampMs: now, window: 1 })).toBe(true);
    expect(verifyTotpCode(secret, '000000', { timestampMs: now, window: 0 })).toBe(
      cur === '000000'
    );
  });
});

describe('2FA Login Challenge, Recovery Codes, Admin Reset & Audit Logs', () => {
  it('enforces TOTP 2FA on login, supports single-use recovery codes, admin 2FA reset, and audit log filtering', async () => {
    const dataDir = createTempDir();
    const handler = createMindFlowyHandler({
      dataDir,
      authMode: 'multi-user',
      allowRegistration: true
    });

    // 1. Setup admin & register alice
    const adminSetup = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/setup',
      body: JSON.stringify({ username: 'admin', password: 'password123' })
    });
    const adminToken = parseJson<{ token: string }>(adminSetup.body).token;

    const aliceReg = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/register',
      body: JSON.stringify({ username: 'alice', password: 'password123', displayName: 'Alice' })
    });
    const aliceData = parseJson<{ token: string; user: { id: string } }>(aliceReg.body);

    // 2. Alice initializes and enables 2FA
    const setup2fa = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/2fa/setup',
      headers: { Authorization: `Bearer ${aliceData.token}` }
    });
    expect(setup2fa.status).toBe(200);
    const { secret, otpauthUri } = parseJson<{ secret: string; otpauthUri: string }>(setup2fa.body);
    expect(otpauthUri).toContain('otpauth://totp/');

    const validCode = generateTotpCode(secret);
    const enable2fa = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/2fa/enable',
      headers: { Authorization: `Bearer ${aliceData.token}` },
      body: JSON.stringify({ code: validCode })
    });
    expect(enable2fa.status).toBe(200);
    const enabledBody = parseJson<{
      user: { totpEnabled: boolean };
      recoveryCodes: string[];
    }>(enable2fa.body);
    expect(enabledBody.user.totpEnabled).toBe(true);
    expect(enabledBody.recoveryCodes.length).toBe(8);

    // 3. Logging in as Alice now returns requires2FA challenge instead of session token
    const loginStep1 = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/login',
      body: JSON.stringify({ username: 'alice', password: 'password123' })
    });
    expect(loginStep1.status).toBe(200);
    const challengeRes = parseJson<{
      requires2FA?: boolean;
      challengeToken?: string;
      token?: string;
    }>(loginStep1.body);
    expect(challengeRes.requires2FA).toBe(true);
    expect(challengeRes.challengeToken).toBeTruthy();
    expect(challengeRes.token).toBeUndefined();

    // 4. Wrong 2FA code fails (401)
    const bad2fa = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/login/2fa',
      body: JSON.stringify({ challengeToken: challengeRes.challengeToken, code: '999999' })
    });
    if (generateTotpCode(secret) !== '999999') {
      expect(bad2fa.status).toBe(401);
    }

    // 5. Single-use recovery code succeeds and is consumed
    const firstRecovery = enabledBody.recoveryCodes[0];
    const okRecovery = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/login/2fa',
      body: JSON.stringify({
        challengeToken: challengeRes.challengeToken,
        code: firstRecovery,
        deviceName: 'Alice Laptop'
      })
    });
    expect(okRecovery.status).toBe(200);
    expect(parseJson<{ token: string }>(okRecovery.body).token).toMatch(/^mfu_/);

    // Reusing the exact same recovery code on a new challenge must fail!
    const loginStep2 = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/login',
      body: JSON.stringify({ username: 'alice', password: 'password123' })
    });
    const ch2 = parseJson<{ challengeToken: string }>(loginStep2.body).challengeToken;
    const replayRecovery = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/login/2fa',
      body: JSON.stringify({ challengeToken: ch2, code: firstRecovery })
    });
    expect(replayRecovery.status).toBe(401);

    // 6. Admin emergency 2FA reset restores password-only login for Alice
    const resetRes = await invokeHandler(handler, {
      method: 'PATCH',
      url: `/api/admin/users/${aliceData.user.id}`,
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ resetTotp: true })
    });
    expect(resetRes.status).toBe(200);
    expect(parseJson<{ user: { totpEnabled: boolean } }>(resetRes.body).user.totpEnabled).toBe(
      false
    );

    const directLogin = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/login',
      body: JSON.stringify({ username: 'alice', password: 'password123' })
    });
    expect(directLogin.status).toBe(200);
    expect(parseJson<{ token?: string }>(directLogin.body).token).toMatch(/^mfu_/);

    // 7. Audit logs capture events and are admin-only
    const memberAudit = await invokeHandler(handler, {
      method: 'GET',
      url: '/api/admin/audit',
      headers: { Authorization: `Bearer ${parseJson<{ token: string }>(directLogin.body).token}` }
    });
    expect(memberAudit.status).toBe(403);

    const adminAudit = await invokeHandler(handler, {
      method: 'GET',
      url: '/api/admin/audit?limit=50',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    expect(adminAudit.status).toBe(200);
    const auditActions = parseJson<{ entries: Array<{ action: string; status: string }> }>(
      adminAudit.body
    ).entries.map((e) => e.action);
    expect(auditActions).toContain('auth.setup');
    expect(auditActions).toContain('auth.2fa_enabled');
    expect(auditActions).toContain('auth.login_2fa');
    expect(auditActions).toContain('admin.user_updated');

    const failedAudit = await invokeHandler(handler, {
      method: 'GET',
      url: '/api/admin/audit?status=failure',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    expect(
      parseJson<{ entries: Array<{ status: string }> }>(failedAudit.body).entries.every(
        (e) => e.status === 'failure'
      )
    ).toBe(true);
  });
});

describe('OIDC / OAuth2 PKCE SSO Flow & No-Account Personal Mode', () => {
  it('completes OIDC discovery, PKCE S256 token exchange, admin-group provisioning, Web & Desktop ticket handoff', async () => {
    const dataDir = createTempDir();
    let capturedChallenge = '';
    let capturedVerifier = '';

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/.well-known/openid-configuration')) {
        return new Response(
          JSON.stringify({
            issuer: 'https://idp.example.com',
            authorization_endpoint: 'https://idp.example.com/authorize',
            token_endpoint: 'https://idp.example.com/token',
            userinfo_endpoint: 'https://idp.example.com/userinfo'
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://idp.example.com/token') {
        const bodyParams = new URLSearchParams(String(init?.body || ''));
        capturedVerifier = bodyParams.get('code_verifier') || '';
        expect(bodyParams.get('client_secret')).toBe('top-secret-oidc');
        return new Response(
          JSON.stringify({ access_token: 'idp-access-xyz' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://idp.example.com/userinfo') {
        return new Response(
          JSON.stringify({
            sub: 'oidc-sub-001',
            preferred_username: 'sso_jane',
            name: 'Jane SSO',
            email: 'jane@example.com',
            groups: ['engineering', 'mf-admins']
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not Found', { status: 404 });
    };

    const handler = createMindFlowyHandler({
      dataDir,
      authMode: 'multi-user',
      allowRegistration: false,
      oidcFetch: mockFetch
    });

    // 1. Setup initial admin and configure OIDC via Admin API
    const adminSetup = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/setup',
      body: JSON.stringify({ username: 'rootadmin', password: 'password123' })
    });
    const adminToken = parseJson<{ token: string }>(adminSetup.body).token;

    const saveOidc = await invokeHandler(handler, {
      method: 'PUT',
      url: '/api/admin/oidc',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        enabled: true,
        providerName: 'Authentik',
        issuerUrl: 'https://idp.example.com',
        clientId: 'mindflowy-web',
        clientSecret: 'top-secret-oidc',
        autoProvision: true,
        defaultRole: 'member',
        adminGroupClaim: 'groups',
        adminGroupValue: 'mf-admins'
      })
    });
    expect(saveOidc.status).toBe(200);
    const savedCfg = parseJson<{
      config: { enabled: boolean; hasClientSecret: boolean; clientSecret?: string };
    }>(saveOidc.body).config;
    expect(savedCfg.enabled).toBe(true);
    expect(savedCfg.hasClientSecret).toBe(true);
    expect(savedCfg.clientSecret).toBeUndefined(); // never leak secret!

    // 2. Public health advertises OIDC provider
    const healthRes = await invokeHandler(handler, { url: '/api/health' });
    const health = parseJson<{ oidc?: { enabled: boolean; providerName: string } }>(healthRes.body);
    expect(health.oidc).toEqual({ enabled: true, providerName: 'Authentik' });

    // 3. Web SSO start -> 302 to IdP with PKCE S256
    const startWeb = await invokeHandler(handler, {
      url: '/api/auth/oidc/start?mode=web',
      headers: { 'X-Forwarded-Proto': 'https' }
    });
    expect(startWeb.status).toBe(302);
    const redirectUrl = new URL(startWeb.headers.location);
    expect(redirectUrl.origin).toBe('https://idp.example.com');
    const state = redirectUrl.searchParams.get('state') || '';
    capturedChallenge = redirectUrl.searchParams.get('code_challenge') || '';
    expect(redirectUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(state).toBeTruthy();

    // 4. Web SSO callback -> verifies PKCE, provisions Jane as admin (via groups), redirects with one-time ticket
    const cbWeb = await invokeHandler(handler, {
      url: `/api/auth/oidc/callback?code=idp-code-123&state=${encodeURIComponent(state)}`
    });
    expect(cbWeb.status).toBe(302);
    const expectedChallenge = createHash('sha256').update(capturedVerifier).digest('base64url');
    expect(expectedChallenge).toBe(capturedChallenge);

    const webTicket = parseWebSsoTicket(new URL(cbWeb.headers.location).search);
    expect(webTicket).toBeTruthy();

    // 5. Exchange one-time ticket for real Bearer session; replay must fail
    const exchange1 = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/oidc/exchange',
      body: JSON.stringify({ ticket: webTicket })
    });
    expect(exchange1.status).toBe(200);
    const exchanged = parseJson<{
      token: string;
      user: { username: string; role: string; ssoLinked: boolean };
    }>(exchange1.body);
    expect(exchanged.user.username).toBe('sso_jane');
    expect(exchanged.user.role).toBe('admin'); // matched adminGroupValue!
    expect(exchanged.user.ssoLinked).toBe(true);
    expect(exchanged.token).toMatch(/^mfu_/);

    const replayTicket = await invokeHandler(handler, {
      method: 'POST',
      url: '/api/auth/oidc/exchange',
      body: JSON.stringify({ ticket: webTicket })
    });
    expect(replayTicket.status).toBe(401);

    // 6. Desktop SSO flow -> emits mindflowy://sso?server=...&ticket=... handoff page
    const startDesktop = await invokeHandler(handler, {
      url: '/api/auth/oidc/start?mode=desktop',
      headers: { 'X-Forwarded-Proto': 'https' }
    });
    const desktopState = new URL(startDesktop.headers.location).searchParams.get('state') || '';
    const cbDesktop = await invokeHandler(handler, {
      url: `/api/auth/oidc/callback?code=idp-code-456&state=${encodeURIComponent(desktopState)}`
    });
    expect(cbDesktop.status).toBe(200);
    const html = cbDesktop.body.toString('utf8');
    const dlMatch = html.match(/mindflowy:\/\/sso\?[^"<\s]+/);
    expect(dlMatch).toBeTruthy();
    const parsedDl = parseMindFlowyDeepLink(dlMatch![0].replace(/&amp;/g, '&'));
    expect(parsedDl).toEqual(
      expect.objectContaining({
        action: 'sso',
        serverUrl: 'https://notes.example.com'
      })
    );
  });

  it('supports account-free personal self-hosted mode (authMode: none) with zero login friction', async () => {
    const dataDir = createTempDir();
    const handler = createMindFlowyHandler({
      dataDir,
      authMode: 'none'
    });

    const health = parseJson<{ authMode: string; authRequired: boolean }>(
      (await invokeHandler(handler, { url: '/api/health' })).body
    );
    expect(health.authMode).toBe('none');
    expect(health.authRequired).toBe(false);

    const putRes = await invokeHandler(handler, {
      method: 'PUT',
      url: '/api/files/personal.mm',
      body: '<map><node TEXT="No Account Needed"/></map>'
    });
    expect(putRes.status).toBe(200);
  });
});
