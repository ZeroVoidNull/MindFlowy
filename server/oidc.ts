import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { UserRole } from './auth';

export interface OidcStoredConfig {
  enabled: boolean;
  providerName: string;
  issuerUrl: string;
  authorizationEndpoint?: string;
  tokenEndpoint?: string;
  userinfoEndpoint?: string;
  clientId: string;
  clientSecret: string;
  scopes: string;
  redirectUri?: string;
  autoProvision: boolean;
  defaultRole: UserRole;
  adminGroupClaim?: string;
  adminGroupValue?: string;
  updatedAt?: string;
}

export interface AdminOidcConfigView extends Omit<OidcStoredConfig, 'clientSecret'> {
  hasClientSecret: boolean;
  configuredViaEnv: boolean;
}

export interface PublicOidcInfo {
  enabled: boolean;
  providerName: string;
}

export interface OidcResolvedUserClaims {
  issuer: string;
  sub: string;
  username: string;
  displayName: string;
  email?: string;
  isAdminGroup: boolean;
}

interface PendingOidcState {
  state: string;
  codeVerifier: string;
  mode: 'web' | 'desktop';
  redirectUri: string;
  originUrl: string;
  expiresAt: number;
}

interface PendingSsoTicket {
  ticket: string;
  userId: string;
  providerName: string;
  expiresAt: number;
}

interface OidcDiscoveryDoc {
  issuer?: string;
  authorization_endpoint?: string;
  token_endpoint?: string;
  userinfo_endpoint?: string;
  fetchedAt: number;
}

export class OidcError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'OidcError';
    this.status = status;
    this.code = code;
  }
}

const DEFAULT_OIDC_CONFIG: OidcStoredConfig = {
  enabled: false,
  providerName: 'SSO',
  issuerUrl: '',
  clientId: '',
  clientSecret: '',
  scopes: 'openid profile email',
  autoProvision: true,
  defaultRole: 'member'
};

const OIDC_STATE_TTL_MS = 10 * 60 * 1000;
const SSO_TICKET_TTL_MS = 2 * 60 * 1000;
const DISCOVERY_CACHE_TTL_MS = 10 * 60 * 1000;

const pendingStates = new Map<string, PendingOidcState>();
const pendingTickets = new Map<string, PendingSsoTicket>();
const discoveryCache = new Map<string, OidcDiscoveryDoc>();

function getOidcConfigPath(dataDir: string): string {
  return path.join(dataDir, 'auth', 'oidc.json');
}

function readEnvOidcOverlay(): Partial<OidcStoredConfig> | null {
  const envEnabled = process.env.MINDFLOWY_OIDC_ENABLED;
  const envClientId = (process.env.MINDFLOWY_OIDC_CLIENT_ID || '').trim();
  const envIssuer = (process.env.MINDFLOWY_OIDC_ISSUER_URL || '').trim();
  if (!envEnabled && !envClientId && !envIssuer) return null;

  const out: Partial<OidcStoredConfig> = {};
  if (envEnabled !== undefined) out.enabled = envEnabled === 'true';
  if (process.env.MINDFLOWY_OIDC_PROVIDER_NAME) {
    out.providerName = process.env.MINDFLOWY_OIDC_PROVIDER_NAME.trim();
  }
  if (envIssuer) out.issuerUrl = envIssuer;
  if (process.env.MINDFLOWY_OIDC_AUTH_ENDPOINT) {
    out.authorizationEndpoint = process.env.MINDFLOWY_OIDC_AUTH_ENDPOINT.trim();
  }
  if (process.env.MINDFLOWY_OIDC_TOKEN_ENDPOINT) {
    out.tokenEndpoint = process.env.MINDFLOWY_OIDC_TOKEN_ENDPOINT.trim();
  }
  if (process.env.MINDFLOWY_OIDC_USERINFO_ENDPOINT) {
    out.userinfoEndpoint = process.env.MINDFLOWY_OIDC_USERINFO_ENDPOINT.trim();
  }
  if (envClientId) out.clientId = envClientId;
  if (process.env.MINDFLOWY_OIDC_CLIENT_SECRET) {
    out.clientSecret = process.env.MINDFLOWY_OIDC_CLIENT_SECRET.trim();
  }
  if (process.env.MINDFLOWY_OIDC_SCOPES) {
    out.scopes = process.env.MINDFLOWY_OIDC_SCOPES.trim();
  }
  if (process.env.MINDFLOWY_OIDC_REDIRECT_URI) {
    out.redirectUri = process.env.MINDFLOWY_OIDC_REDIRECT_URI.trim();
  }
  if (process.env.MINDFLOWY_OIDC_AUTO_PROVISION !== undefined) {
    out.autoProvision = process.env.MINDFLOWY_OIDC_AUTO_PROVISION !== 'false';
  }
  if (process.env.MINDFLOWY_OIDC_DEFAULT_ROLE === 'admin') {
    out.defaultRole = 'admin';
  }
  if (process.env.MINDFLOWY_OIDC_ADMIN_GROUP_CLAIM) {
    out.adminGroupClaim = process.env.MINDFLOWY_OIDC_ADMIN_GROUP_CLAIM.trim();
  }
  if (process.env.MINDFLOWY_OIDC_ADMIN_GROUP_VALUE) {
    out.adminGroupValue = process.env.MINDFLOWY_OIDC_ADMIN_GROUP_VALUE.trim();
  }
  return out;
}

export async function readOidcConfig(dataDir: string): Promise<{
  config: OidcStoredConfig;
  configuredViaEnv: boolean;
}> {
  let fileCfg: Partial<OidcStoredConfig> = {};
  try {
    const raw = await readFile(getOidcConfigPath(dataDir), 'utf8');
    const parsed = JSON.parse(raw) as Partial<OidcStoredConfig>;
    if (parsed && typeof parsed === 'object') fileCfg = parsed;
  } catch {
    // no stored config yet
  }

  const envOverlay = readEnvOidcOverlay();
  const merged: OidcStoredConfig = {
    ...DEFAULT_OIDC_CONFIG,
    ...(envOverlay || {}),
    ...fileCfg,
    // Keep env client secret if file didn't set one
    clientSecret: fileCfg.clientSecret || envOverlay?.clientSecret || ''
  };
  merged.providerName = (merged.providerName || 'SSO').trim().slice(0, 48);
  merged.issuerUrl = (merged.issuerUrl || '').trim().replace(/\/+$/, '');
  merged.scopes = (merged.scopes || 'openid profile email').trim();
  merged.defaultRole = merged.defaultRole === 'admin' ? 'admin' : 'member';

  return {
    config: merged,
    configuredViaEnv: Boolean(envOverlay)
  };
}

export async function getPublicOidcInfo(dataDir: string): Promise<PublicOidcInfo> {
  const { config } = await readOidcConfig(dataDir);
  const usable =
    config.enabled &&
    Boolean(config.clientId) &&
    Boolean(config.issuerUrl || (config.authorizationEndpoint && config.tokenEndpoint));
  return {
    enabled: usable,
    providerName: config.providerName || 'SSO'
  };
}

export async function getAdminOidcConfig(dataDir: string): Promise<AdminOidcConfigView> {
  const { config, configuredViaEnv } = await readOidcConfig(dataDir);
  const { clientSecret, ...rest } = config;
  return {
    ...rest,
    hasClientSecret: Boolean(clientSecret),
    configuredViaEnv
  };
}

export async function saveAdminOidcConfig(
  dataDir: string,
  patch: Partial<OidcStoredConfig> & { clearClientSecret?: boolean }
): Promise<AdminOidcConfigView> {
  const { config: existing, configuredViaEnv } = await readOidcConfig(dataDir);

  const nextSecret = patch.clearClientSecret
    ? ''
    : typeof patch.clientSecret === 'string' && patch.clientSecret.trim()
      ? patch.clientSecret.trim()
      : existing.clientSecret;

  const next: OidcStoredConfig = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : existing.enabled,
    providerName:
      patch.providerName !== undefined
        ? (patch.providerName.trim().slice(0, 48) || 'SSO')
        : existing.providerName,
    issuerUrl:
      patch.issuerUrl !== undefined
        ? patch.issuerUrl.trim().replace(/\/+$/, '')
        : existing.issuerUrl,
    authorizationEndpoint:
      patch.authorizationEndpoint !== undefined
        ? patch.authorizationEndpoint.trim() || undefined
        : existing.authorizationEndpoint,
    tokenEndpoint:
      patch.tokenEndpoint !== undefined
        ? patch.tokenEndpoint.trim() || undefined
        : existing.tokenEndpoint,
    userinfoEndpoint:
      patch.userinfoEndpoint !== undefined
        ? patch.userinfoEndpoint.trim() || undefined
        : existing.userinfoEndpoint,
    clientId: patch.clientId !== undefined ? patch.clientId.trim() : existing.clientId,
    clientSecret: nextSecret,
    scopes:
      patch.scopes !== undefined
        ? patch.scopes.trim() || 'openid profile email'
        : existing.scopes,
    redirectUri:
      patch.redirectUri !== undefined
        ? patch.redirectUri.trim() || undefined
        : existing.redirectUri,
    autoProvision:
      typeof patch.autoProvision === 'boolean' ? patch.autoProvision : existing.autoProvision,
    defaultRole: patch.defaultRole === 'admin' ? 'admin' : patch.defaultRole === 'member' ? 'member' : existing.defaultRole,
    adminGroupClaim:
      patch.adminGroupClaim !== undefined
        ? patch.adminGroupClaim.trim() || undefined
        : existing.adminGroupClaim,
    adminGroupValue:
      patch.adminGroupValue !== undefined
        ? patch.adminGroupValue.trim() || undefined
        : existing.adminGroupValue,
    updatedAt: new Date().toISOString()
  };

  const filePath = getOidcConfigPath(dataDir);
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, JSON.stringify(next, null, 2), 'utf8');
  await rename(tmp, filePath);

  if (next.issuerUrl) {
    discoveryCache.delete(next.issuerUrl);
  }

  const { clientSecret: _secret, ...rest } = next;
  return {
    ...rest,
    hasClientSecret: Boolean(_secret),
    configuredViaEnv
  };
}

function pruneTransientMaps(): void {
  const now = Date.now();
  for (const [k, v] of pendingStates.entries()) {
    if (v.expiresAt <= now) pendingStates.delete(k);
  }
  for (const [k, v] of pendingTickets.entries()) {
    if (v.expiresAt <= now) pendingTickets.delete(k);
  }
}

async function resolveOidcEndpoints(
  config: OidcStoredConfig,
  fetchImpl: typeof fetch = fetch
): Promise<{
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  userinfoEndpoint?: string;
}> {
  if (config.authorizationEndpoint && config.tokenEndpoint) {
    return {
      issuer: config.issuerUrl || config.authorizationEndpoint,
      authorizationEndpoint: config.authorizationEndpoint,
      tokenEndpoint: config.tokenEndpoint,
      userinfoEndpoint: config.userinfoEndpoint
    };
  }

  if (!config.issuerUrl) {
    throw new OidcError(400, 'OIDC_NOT_CONFIGURED', '未配置 OIDC Issuer 地址或授权端点');
  }

  const cached = discoveryCache.get(config.issuerUrl);
  let doc: OidcDiscoveryDoc | undefined =
    cached && Date.now() - cached.fetchedAt < DISCOVERY_CACHE_TTL_MS ? cached : undefined;

  if (!doc) {
    const wellKnown = `${config.issuerUrl.replace(/\/+$/, '')}/.well-known/openid-configuration`;
    const res = await fetchImpl(wellKnown, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      throw new OidcError(502, 'OIDC_DISCOVERY_FAILED', `无法获取 OIDC 发现文档 (HTTP ${res.status})`);
    }
    const json = (await res.json()) as Partial<OidcDiscoveryDoc>;
    doc = { ...json, fetchedAt: Date.now() };
    discoveryCache.set(config.issuerUrl, doc);
  }

  const authorizationEndpoint = config.authorizationEndpoint || doc.authorization_endpoint || '';
  const tokenEndpoint = config.tokenEndpoint || doc.token_endpoint || '';
  const userinfoEndpoint = config.userinfoEndpoint || doc.userinfo_endpoint;

  if (!authorizationEndpoint || !tokenEndpoint) {
    throw new OidcError(502, 'OIDC_DISCOVERY_INVALID', 'OIDC 发现文档缺少 authorization_endpoint 或 token_endpoint');
  }

  return {
    issuer: doc.issuer || config.issuerUrl,
    authorizationEndpoint,
    tokenEndpoint,
    userinfoEndpoint
  };
}

export async function createOidcAuthorizationUrl(
  dataDir: string,
  opts: {
    originUrl: string;
    mode: 'web' | 'desktop';
    fetchImpl?: typeof fetch;
  }
): Promise<{ authorizationUrl: string; state: string }> {
  pruneTransientMaps();
  const { config } = await readOidcConfig(dataDir);
  if (!config.enabled || !config.clientId) {
    throw new OidcError(400, 'OIDC_DISABLED', '当前服务端未启用 OIDC / SSO 单点登录');
  }

  const endpoints = await resolveOidcEndpoints(config, opts.fetchImpl);
  const redirectUri =
    config.redirectUri || `${opts.originUrl.replace(/\/+$/, '')}/api/auth/oidc/callback`;

  const state = randomBytes(24).toString('base64url');
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');

  pendingStates.set(state, {
    state,
    codeVerifier,
    mode: opts.mode,
    redirectUri,
    originUrl: opts.originUrl.replace(/\/+$/, ''),
    expiresAt: Date.now() + OIDC_STATE_TTL_MS
  });

  const authUrl = new URL(endpoints.authorizationEndpoint);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', config.clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', config.scopes || 'openid profile email');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  return { authorizationUrl: authUrl.toString(), state };
}

function decodeJwtPayload(jwt?: string): Record<string, unknown> {
  if (!jwt || typeof jwt !== 'string') return {};
  const parts = jwt.split('.');
  if (parts.length < 2) return {};
  try {
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    const parsed = JSON.parse(json) as Record<string, unknown>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function sanitizeSsoUsername(raw: string): string {
  let clean = raw
    .trim()
    .toLowerCase()
    .replace(/@.*$/, '')
    .replace(/[^a-z0-9._-]+/g, '_')
    .replace(/^[^a-z0-9]+/, '')
    .slice(0, 28);
  if (clean.length < 2) {
    clean = `u_${randomBytes(4).toString('hex')}`;
  }
  return clean;
}

export async function handleOidcCallback(
  dataDir: string,
  params: {
    code: string;
    state: string;
    fetchImpl?: typeof fetch;
  }
): Promise<{
  claims: OidcResolvedUserClaims;
  mode: 'web' | 'desktop';
  originUrl: string;
  config: OidcStoredConfig;
}> {
  pruneTransientMaps();
  const pending = pendingStates.get(params.state);
  if (!pending || pending.expiresAt <= Date.now()) {
    throw new OidcError(400, 'OIDC_INVALID_STATE', 'SSO 登录状态已过期或无效，请重新发起登录');
  }
  pendingStates.delete(params.state);

  const { config } = await readOidcConfig(dataDir);
  if (!config.enabled || !config.clientId) {
    throw new OidcError(400, 'OIDC_DISABLED', '当前服务端未启用 OIDC / SSO 单点登录');
  }

  const fetchImpl = params.fetchImpl || fetch;
  const endpoints = await resolveOidcEndpoints(config, fetchImpl);

  const tokenBody = new URLSearchParams({
    grant_type: 'authorization_code',
    code: params.code,
    redirect_uri: pending.redirectUri,
    client_id: config.clientId,
    code_verifier: pending.codeVerifier
  });
  if (config.clientSecret) {
    tokenBody.set('client_secret', config.clientSecret);
  }

  const tokenRes = await fetchImpl(endpoints.tokenEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json'
    },
    body: tokenBody.toString()
  });

  if (!tokenRes.ok) {
    const detail = await tokenRes.text().catch(() => '');
    throw new OidcError(
      502,
      'OIDC_TOKEN_FAILED',
      `OIDC 令牌交换失败 (HTTP ${tokenRes.status})${detail ? `: ${detail.slice(0, 120)}` : ''}`
    );
  }

  const tokenJson = (await tokenRes.json()) as {
    access_token?: string;
    id_token?: string;
  };

  let claims: Record<string, unknown> = decodeJwtPayload(tokenJson.id_token);

  if (endpoints.userinfoEndpoint && tokenJson.access_token) {
    try {
      const uiRes = await fetchImpl(endpoints.userinfoEndpoint, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${tokenJson.access_token}`,
          Accept: 'application/json'
        }
      });
      if (uiRes.ok) {
        const uiJson = (await uiRes.json()) as Record<string, unknown>;
        claims = { ...claims, ...uiJson };
      }
    } catch {
      // fall back to id_token claims if available
    }
  }

  const subRaw = claims.sub ?? claims.id;
  if (subRaw === undefined || subRaw === null || String(subRaw).trim() === '') {
    throw new OidcError(502, 'OIDC_NO_SUB', 'OIDC 提供方未返回用户唯一标识 (sub / id)');
  }
  const sub = String(subRaw).trim();
  const email = typeof claims.email === 'string' ? claims.email.trim() : undefined;
  const preferred =
    (typeof claims.preferred_username === 'string' && claims.preferred_username) ||
    (typeof claims.login === 'string' && claims.login) ||
    (typeof claims.nickname === 'string' && claims.nickname) ||
    email ||
    `sso_${sub.slice(0, 12)}`;
  const displayName =
    (typeof claims.name === 'string' && claims.name.trim()) ||
    preferred.trim() ||
    sub;

  let isAdminGroup = false;
  if (config.adminGroupClaim && config.adminGroupValue) {
    const rawGroupClaim = claims[config.adminGroupClaim];
    if (Array.isArray(rawGroupClaim)) {
      isAdminGroup = rawGroupClaim.map(String).includes(config.adminGroupValue);
    } else if (typeof rawGroupClaim === 'string') {
      isAdminGroup = rawGroupClaim
        .split(/[\s,]+/)
        .filter(Boolean)
        .includes(config.adminGroupValue);
    }
  }

  return {
    claims: {
      issuer: endpoints.issuer,
      sub,
      username: sanitizeSsoUsername(preferred),
      displayName: displayName.slice(0, 64),
      email,
      isAdminGroup
    },
    mode: pending.mode,
    originUrl: pending.originUrl,
    config
  };
}

export function issueSsoExchangeTicket(userId: string, providerName: string): string {
  pruneTransientMaps();
  const ticket = `mfsso_${randomBytes(24).toString('base64url')}`;
  pendingTickets.set(ticket, {
    ticket,
    userId,
    providerName,
    expiresAt: Date.now() + SSO_TICKET_TTL_MS
  });
  return ticket;
}

export function consumeSsoExchangeTicket(
  ticket: string
): { userId: string; providerName: string } | null {
  pruneTransientMaps();
  const rec = pendingTickets.get(ticket.trim());
  if (!rec || rec.expiresAt <= Date.now()) {
    pendingTickets.delete(ticket.trim());
    return null;
  }
  pendingTickets.delete(ticket.trim());
  return { userId: rec.userId, providerName: rec.providerName };
}
