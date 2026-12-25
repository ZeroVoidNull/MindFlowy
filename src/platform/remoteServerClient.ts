import type { ExternalPluginPackage, TrashEntry, WorkspaceEntry } from './adapter';

export type RemoteAuthMode = 'multi-user' | 'token' | 'none';
export type RemoteUserRole = 'admin' | 'member';
export type AssetSyncPolicy = 'local-only' | 'remote-only' | 'sync';
export type AssetCategory = 'mindmaps' | 'markers' | 'themes' | 'templates' | 'history';

export interface AssetCategoryConfig {
  policy: AssetSyncPolicy;
  localDir: string;
}

export interface ClientAssetStorageConfig {
  rules: Record<AssetCategory, AssetCategoryConfig>;
}

export interface RemoteUserPermissions {
  canUseAI: boolean;
  canShare: boolean;
  canCreateSpaces: boolean;
}

export interface RemotePublicUser {
  id: string;
  username: string;
  displayName: string;
  role: RemoteUserRole;
  disabled: boolean;
  permissions?: RemoteUserPermissions;
  quotaBytes?: number | null;
  totpEnabled?: boolean;
  ssoLinked?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RemoteDirectoryUser {
  id: string;
  username: string;
  displayName: string;
}

export interface RemoteSessionInfo {
  id: string;
  deviceName: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface RemoteInviteRecord {
  id: string;
  code: string;
  role: RemoteUserRole;
  permissions: RemoteUserPermissions;
  quotaBytes: number | null;
  maxUses: number;
  usedCount: number;
  note?: string;
  createdByUserId: string;
  createdByUsername: string;
  createdAt: string;
  expiresAt?: string;
  revoked: boolean;
}

export type RemoteTeamSpaceRole = 'owner' | 'admin' | 'editor' | 'viewer';

export interface RemoteTeamSpaceMember {
  userId: string;
  role: RemoteTeamSpaceRole;
  addedAt: string;
  addedByUserId: string;
  username: string;
  displayName: string;
  disabled: boolean;
}

export interface RemoteTeamSpace {
  id: string;
  name: string;
  description?: string;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
  quotaBytes: number | null;
  myRole: RemoteTeamSpaceRole | 'system-admin';
  canWrite: boolean;
  canManageMembers: boolean;
  canDeleteSpace: boolean;
  memberCount: number;
  members: RemoteTeamSpaceMember[];
  spaceUsage: RemoteSpaceUsage;
}

export interface RemoteSpaceUsage {
  fileCount: number;
  totalBytes: number;
}

export interface RemoteAdminUserItem extends RemotePublicUser {
  spaceUsage: RemoteSpaceUsage;
}

export interface RemotePublicOidcInfo {
  enabled: boolean;
  providerName: string;
}

export interface RemoteAdminOidcConfig {
  enabled: boolean;
  providerName: string;
  issuerUrl: string;
  authorizationEndpoint?: string;
  tokenEndpoint?: string;
  userinfoEndpoint?: string;
  clientId: string;
  hasClientSecret: boolean;
  configuredViaEnv: boolean;
  scopes: string;
  redirectUri?: string;
  autoProvision: boolean;
  defaultRole: RemoteUserRole;
  adminGroupClaim?: string;
  adminGroupValue?: string;
  updatedAt?: string;
}

export interface RemoteAuditLogEntry {
  id: string;
  timestamp: string;
  action: string;
  actorUserId?: string;
  actorUsername?: string;
  actorIp?: string;
  targetType?: string;
  targetId?: string;
  targetLabel?: string;
  status: 'success' | 'failure';
  details?: string;
}

export interface RemoteTotpSetupResult {
  secret: string;
  otpauthUri: string;
  issuer: string;
  accountName: string;
}

export interface RemoteHealthInfo {
  ok: boolean;
  mode: string;
  version?: string;
  authMode: RemoteAuthMode;
  authRequired: boolean;
  setupRequired: boolean;
  registrationEnabled: boolean;
  inviteRegistrationSupported?: boolean;
  oidc?: RemotePublicOidcInfo;
  capabilities: string[];
}

export interface RemoteAuthSession {
  requires2FA?: false;
  user: RemotePublicUser;
  token: string;
  expiresAt: string;
  migratedLegacyFiles?: number;
  migratedLegacyMarkers?: boolean;
}

export interface RemoteTwoFactorChallenge {
  requires2FA: true;
  challengeToken: string;
  user: RemotePublicUser;
}

export type RemoteLoginResult = RemoteAuthSession | RemoteTwoFactorChallenge;

export function isTwoFactorChallenge(
  res: RemoteLoginResult
): res is RemoteTwoFactorChallenge {
  return res.requires2FA === true;
}

export interface RemoteServerProfilePublic {
  id: string;
  name: string;
  url: string;
  authMode?: RemoteAuthMode;
  username?: string;
  displayName?: string;
  role?: RemoteUserRole;
  hasToken: boolean;
  tokenEncrypted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RemoteTemplateMeta {
  name: string;
  title: string;
  size: number;
  updatedAt: string;
  etag?: string;
}

export interface RemoteSnapshotMeta {
  id: string;
  filePath: string;
  docTitle: string;
  createdAt: string;
  topicCount: number;
  size: number;
  source?: 'manual' | 'auto';
}

export interface RemoteSnapshotFull extends RemoteSnapshotMeta {
  xmlContent: string;
}

export interface RemoteShareItem {
  id: string;
  title: string;
  createdAt: string;
  updatedAt?: string;
  expiresAt?: string;
  hasPassword: boolean;
  ownerUserId?: string;
  sourcePath?: string;
  sourceSpaceId?: string;
}

export interface RemoteSyncManifestEntry {
  relPath: string;
  size: number;
  updatedAt: string;
  etag: string;
}

export interface RemoteDocumentPresence {
  filePath: string;
  clientId: string;
  deviceName: string;
  username?: string;
  updatedAt: string;
  expiresAt: string;
}

export type RemoteSyncEventType =
  | 'connected'
  | 'file-updated'
  | 'file-deleted'
  | 'file-renamed'
  | 'folder-created'
  | 'asset-updated'
  | 'share-updated'
  | 'presence-updated';

export interface RemoteSyncEvent {
  id: string;
  type: RemoteSyncEventType;
  timestamp: string;
  actorClientId?: string;
  path?: string;
  oldPath?: string;
  etag?: string;
  assetCategory?: 'markers' | 'themes' | 'templates' | 'history';
  shareId?: string;
  presence?: RemoteDocumentPresence[];
}

export interface RemoteTransportRequest {
  method: string;
  path: string;
  headers?: Record<string, string>;
  bodyText?: string;
  bodyBytes?: Uint8Array;
  responseType?: 'json' | 'text' | 'bytes';
  tokenOverride?: string;
  timeoutMs?: number;
}

export interface RemoteTransportResponse {
  ok: boolean;
  status: number;
  headers: Record<string, string>;
  json?: unknown;
  text?: string;
  bytes?: Uint8Array;
  error?: string;
}

export interface RemoteTransport {
  request(req: RemoteTransportRequest): Promise<RemoteTransportResponse>;
}

export class RemoteUnauthorizedError extends Error {
  readonly status = 401;
  readonly code = 'UNAUTHORIZED';

  constructor(message = '未登录或会话已过期') {
    super(message);
    this.name = 'RemoteUnauthorizedError';
  }
}

export class RemoteConflictError extends Error {
  readonly status = 409;
  readonly code = 'ETAG_CONFLICT';
  readonly serverEtag: string;
  readonly serverUpdatedAt: string;

  constructor(message: string, serverEtag: string, serverUpdatedAt: string) {
    super(message);
    this.name = 'RemoteConflictError';
    this.serverEtag = serverEtag;
    this.serverUpdatedAt = serverUpdatedAt;
  }
}

export class RemoteApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'RemoteApiError';
    this.status = status;
    this.code = code;
  }
}

export function stripEtagQuotes(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  let clean = raw.trim();
  if (clean.startsWith('W/') || clean.startsWith('w/')) clean = clean.slice(2).trim();
  if (clean.startsWith('"') && clean.endsWith('"') && clean.length >= 2) {
    clean = clean.slice(1, -1).trim();
  }
  return clean || undefined;
}

export function createBrowserFetchTransport(opts: {
  baseUrl?: string;
  getToken?: () => string;
  fetchImpl?: typeof fetch;
}): RemoteTransport {
  const cleanBase = (opts.baseUrl || '').trim().replace(/\/+$/, '');
  const fetchFn = opts.fetchImpl || fetch;

  return {
    async request(req: RemoteTransportRequest): Promise<RemoteTransportResponse> {
      const relPath = req.path.startsWith('/') ? req.path : `/${req.path}`;
      const url = `${cleanBase}${relPath}`;
      const token = req.tokenOverride ?? opts.getToken?.() ?? '';
      const headers: Record<string, string> = { ...(req.headers || {}) };
      if (token && !headers.Authorization && !headers.authorization) {
        headers.Authorization = `Bearer ${token}`;
      }

      let body: BodyInit | undefined;
      if (req.bodyBytes) {
        body = new Blob([req.bodyBytes as unknown as BlobPart]);
      } else if (req.bodyText !== undefined) {
        body = req.bodyText;
      }

      try {
        const res = await fetchFn(url, {
          method: req.method.toUpperCase(),
          headers,
          body
        });
        const resHeaders: Record<string, string> = {};
        res.headers.forEach((v, k) => {
          resHeaders[k.toLowerCase()] = v;
        });

        const mode = req.responseType || 'json';
        if (mode === 'bytes') {
          if (!res.ok) {
            const text = await res.text().catch(() => '');
            let json: unknown;
            try {
              json = text ? JSON.parse(text) : undefined;
            } catch {
              // ignore
            }
            return { ok: false, status: res.status, headers: resHeaders, text, json };
          }
          const bytes = new Uint8Array(await res.arrayBuffer());
          return { ok: true, status: res.status, headers: resHeaders, bytes };
        }

        const text = await res.text();
        if (mode === 'text') {
          return { ok: res.ok, status: res.status, headers: resHeaders, text };
        }

        let json: unknown;
        try {
          json = text ? JSON.parse(text) : undefined;
        } catch {
          // non-json payload
        }
        return { ok: res.ok, status: res.status, headers: resHeaders, json, text };
      } catch (err) {
        return {
          ok: false,
          status: 0,
          headers: {},
          error: err instanceof Error ? err.message : String(err)
        };
      }
    }
  };
}

export function createElectronIpcTransport(opts: {
  serverId?: string;
  baseUrl?: string;
  tokenOverride?: string;
}): RemoteTransport {
  return {
    async request(req: RemoteTransportRequest): Promise<RemoteTransportResponse> {
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      if (!api?.remoteRequest) {
        return { ok: false, status: 0, headers: {}, error: 'Electron 远程代理不可用' };
      }
      return api.remoteRequest({
        serverId: opts.serverId,
        baseUrl: opts.baseUrl,
        tokenOverride: req.tokenOverride ?? opts.tokenOverride,
        method: req.method,
        path: req.path,
        headers: req.headers,
        bodyText: req.bodyText,
        bodyBytes: req.bodyBytes,
        responseType: req.responseType,
        timeoutMs: req.timeoutMs
      });
    }
  };
}

function extractErrorPayload(res: RemoteTransportResponse): { message: string; code?: string } {
  const obj = res.json && typeof res.json === 'object' ? (res.json as Record<string, unknown>) : null;
  const msg =
    (typeof obj?.error === 'string' && obj.error) ||
    res.error ||
    (res.status ? `HTTP ${res.status}` : '无法连接自部署服务器');
  const code = typeof obj?.code === 'string' ? obj.code : undefined;
  return { message: msg, code };
}

export class RemoteServerClient {
  private readonly transport: RemoteTransport;
  readonly baseUrl: string;
  readonly serverId?: string;
  readonly clientId: string;
  private activeSpaceId: string | null = null;

  constructor(opts: {
    transport: RemoteTransport;
    baseUrl?: string;
    serverId?: string;
    clientId?: string;
  }) {
    this.transport = opts.transport;
    this.baseUrl = (opts.baseUrl || '').trim().replace(/\/+$/, '');
    this.serverId = opts.serverId;
    this.clientId =
      opts.clientId || `mf_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  }

  setActiveSpaceId(spaceId: string | null): void {
    this.activeSpaceId = spaceId?.trim() || null;
  }

  getActiveSpaceId(): string | null {
    return this.activeSpaceId;
  }

  private spaceHeaders(explicitSpaceId?: string | null): Record<string, string> {
    const target = explicitSpaceId !== undefined ? explicitSpaceId : this.activeSpaceId;
    return target ? { 'X-MindFlowy-Space-Id': target } : {};
  }

  private async send(req: RemoteTransportRequest): Promise<RemoteTransportResponse> {
    const res = await this.transport.request({
      ...req,
      headers: {
        'X-MindFlowy-Client-Id': this.clientId,
        ...(req.headers || {})
      }
    });
    if (res.status === 401) {
      const { message } = extractErrorPayload(res);
      throw new RemoteUnauthorizedError(message);
    }
    if (res.status === 409) {
      const obj =
        res.json && typeof res.json === 'object' ? (res.json as Record<string, unknown>) : null;
      if (obj?.code === 'ETAG_CONFLICT') {
        throw new RemoteConflictError(
          typeof obj.error === 'string' ? obj.error : '文件已被其他端修改',
          typeof obj.serverEtag === 'string' ? obj.serverEtag : '',
          typeof obj.serverUpdatedAt === 'string' ? obj.serverUpdatedAt : ''
        );
      }
    }
    if (!res.ok) {
      const { message, code } = extractErrorPayload(res);
      throw new RemoteApiError(res.status, message, code);
    }
    return res;
  }

  async getHealth(): Promise<RemoteHealthInfo> {
    const res = await this.send({ method: 'GET', path: '/api/health', responseType: 'json' });
    const raw = (res.json || {}) as Partial<RemoteHealthInfo>;
    const authMode: RemoteAuthMode =
      raw.authMode === 'multi-user' || raw.authMode === 'token' || raw.authMode === 'none'
        ? raw.authMode
        : raw.authRequired
          ? 'token'
          : 'none';
    return {
      ok: Boolean(raw.ok),
      mode: raw.mode || 'self-hosted',
      version: raw.version,
      authMode,
      authRequired: raw.authRequired ?? authMode !== 'none',
      setupRequired: Boolean(raw.setupRequired),
      registrationEnabled: Boolean(raw.registrationEnabled),
      inviteRegistrationSupported: Boolean(
        raw.inviteRegistrationSupported ?? (authMode === 'multi-user' && !raw.setupRequired)
      ),
      oidc: raw.oidc
        ? {
            enabled: Boolean(raw.oidc.enabled),
            providerName: raw.oidc.providerName || 'SSO'
          }
        : undefined,
      capabilities: Array.isArray(raw.capabilities) ? raw.capabilities : []
    };
  }

  async setupAdmin(input: {
    username: string;
    password: string;
    displayName?: string;
    deviceName?: string;
  }): Promise<RemoteAuthSession> {
    const res = await this.send({
      method: 'POST',
      path: '/api/auth/setup',
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify(input),
      responseType: 'json'
    });
    return res.json as RemoteAuthSession;
  }

  async login(input: {
    username: string;
    password: string;
    deviceName?: string;
  }): Promise<RemoteLoginResult> {
    const res = await this.send({
      method: 'POST',
      path: '/api/auth/login',
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify(input),
      responseType: 'json'
    });
    return res.json as RemoteLoginResult;
  }

  async completeTwoFactorLogin(input: {
    challengeToken: string;
    code: string;
    deviceName?: string;
  }): Promise<RemoteAuthSession> {
    const res = await this.send({
      method: 'POST',
      path: '/api/auth/login/2fa',
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify(input),
      responseType: 'json'
    });
    return res.json as RemoteAuthSession;
  }

  async exchangeSsoTicket(input: {
    ticket: string;
    deviceName?: string;
  }): Promise<RemoteLoginResult> {
    const res = await this.send({
      method: 'POST',
      path: '/api/auth/oidc/exchange',
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify(input),
      responseType: 'json'
    });
    return res.json as RemoteLoginResult;
  }

  async beginTotpSetup(): Promise<RemoteTotpSetupResult> {
    const res = await this.send({
      method: 'POST',
      path: '/api/auth/2fa/setup',
      responseType: 'json'
    });
    return res.json as RemoteTotpSetupResult;
  }

  async enableTotp(
    code: string
  ): Promise<{ user: RemotePublicUser; recoveryCodes: string[] }> {
    const res = await this.send({
      method: 'POST',
      path: '/api/auth/2fa/enable',
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify({ code }),
      responseType: 'json'
    });
    return res.json as { user: RemotePublicUser; recoveryCodes: string[] };
  }

  async disableTotp(input: {
    currentPassword?: string;
    code: string;
  }): Promise<RemotePublicUser> {
    const res = await this.send({
      method: 'POST',
      path: '/api/auth/2fa/disable',
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify(input),
      responseType: 'json'
    });
    return (res.json as { user: RemotePublicUser }).user;
  }

  async register(input: {
    username: string;
    password: string;
    displayName?: string;
    deviceName?: string;
    inviteCode?: string;
  }): Promise<RemoteAuthSession> {
    const res = await this.send({
      method: 'POST',
      path: '/api/auth/register',
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify(input),
      responseType: 'json'
    });
    return res.json as RemoteAuthSession;
  }

  async logout(): Promise<void> {
    await this.send({ method: 'POST', path: '/api/auth/logout', responseType: 'json' });
  }

  async verifyToken(tokenOverride?: string): Promise<{
    ok: boolean;
    authMode?: RemoteAuthMode;
    user?: RemotePublicUser;
  }> {
    const res = await this.transport.request({
      method: 'GET',
      path: '/api/auth/verify',
      tokenOverride,
      responseType: 'json'
    });
    if (!res.ok) return { ok: false };
    const data = (res.json || {}) as {
      ok?: boolean;
      authMode?: RemoteAuthMode;
      user?: RemotePublicUser;
    };
    return { ok: Boolean(data.ok), authMode: data.authMode, user: data.user };
  }

  async getMe(): Promise<{
    authMode: RemoteAuthMode;
    user: RemotePublicUser | null;
    spaceUsage: RemoteSpaceUsage;
  }> {
    const res = await this.send({ method: 'GET', path: '/api/auth/me', responseType: 'json' });
    return res.json as {
      authMode: RemoteAuthMode;
      user: RemotePublicUser | null;
      spaceUsage: RemoteSpaceUsage;
    };
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await this.send({
      method: 'POST',
      path: '/api/auth/password',
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify({ currentPassword, newPassword }),
      responseType: 'json'
    });
  }

  async updateProfile(displayName: string): Promise<RemotePublicUser> {
    const res = await this.send({
      method: 'PATCH',
      path: '/api/auth/profile',
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify({ displayName }),
      responseType: 'json'
    });
    return (res.json as { user: RemotePublicUser }).user;
  }

  async listMySessions(): Promise<RemoteSessionInfo[]> {
    const res = await this.send({
      method: 'GET',
      path: '/api/auth/sessions',
      responseType: 'json'
    });
    const data = res.json as { sessions?: RemoteSessionInfo[] };
    return Array.isArray(data?.sessions) ? data.sessions : [];
  }

  async revokeMySession(sessionId: string): Promise<void> {
    await this.send({
      method: 'DELETE',
      path: `/api/auth/sessions/${encodeURIComponent(sessionId)}`,
      responseType: 'json'
    });
  }

  async revokeOtherSessions(): Promise<number> {
    const res = await this.send({
      method: 'POST',
      path: '/api/auth/sessions/revoke-others',
      responseType: 'json'
    });
    const data = res.json as { revokedCount?: number };
    return Number(data?.revokedCount || 0);
  }

  async listUserDirectory(query?: string): Promise<RemoteDirectoryUser[]> {
    const qs = query ? `?q=${encodeURIComponent(query)}` : '';
    const res = await this.send({
      method: 'GET',
      path: `/api/users/directory${qs}`,
      responseType: 'json'
    });
    const data = res.json as { users?: RemoteDirectoryUser[] };
    return Array.isArray(data?.users) ? data.users : [];
  }

  // Team Shared Spaces
  async listTeamSpaces(includeAll = false): Promise<RemoteTeamSpace[]> {
    const res = await this.send({
      method: 'GET',
      path: `/api/spaces${includeAll ? '?all=1' : ''}`,
      responseType: 'json'
    });
    const data = res.json as { spaces?: RemoteTeamSpace[] };
    return Array.isArray(data?.spaces) ? data.spaces : [];
  }

  async createTeamSpace(input: {
    name: string;
    description?: string;
    quotaBytes?: number | null;
  }): Promise<RemoteTeamSpace> {
    const res = await this.send({
      method: 'POST',
      path: '/api/spaces',
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify(input),
      responseType: 'json'
    });
    return (res.json as { space: RemoteTeamSpace }).space;
  }

  async updateTeamSpace(
    spaceId: string,
    patch: { name?: string; description?: string; quotaBytes?: number | null }
  ): Promise<RemoteTeamSpace> {
    const res = await this.send({
      method: 'PATCH',
      path: `/api/spaces/${encodeURIComponent(spaceId)}`,
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify(patch),
      responseType: 'json'
    });
    return (res.json as { space: RemoteTeamSpace }).space;
  }

  async deleteTeamSpace(spaceId: string): Promise<void> {
    await this.send({
      method: 'DELETE',
      path: `/api/spaces/${encodeURIComponent(spaceId)}`,
      responseType: 'json'
    });
  }

  async addTeamSpaceMember(
    spaceId: string,
    input: { usernameOrUserId: string; role: RemoteTeamSpaceRole }
  ): Promise<RemoteTeamSpace> {
    const res = await this.send({
      method: 'POST',
      path: `/api/spaces/${encodeURIComponent(spaceId)}/members`,
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify(input),
      responseType: 'json'
    });
    return (res.json as { space: RemoteTeamSpace }).space;
  }

  async updateTeamSpaceMemberRole(
    spaceId: string,
    userId: string,
    role: RemoteTeamSpaceRole
  ): Promise<RemoteTeamSpace> {
    const res = await this.send({
      method: 'PATCH',
      path: `/api/spaces/${encodeURIComponent(spaceId)}/members/${encodeURIComponent(userId)}`,
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify({ role }),
      responseType: 'json'
    });
    return (res.json as { space: RemoteTeamSpace }).space;
  }

  async removeTeamSpaceMember(spaceId: string, userId: string): Promise<RemoteTeamSpace> {
    const res = await this.send({
      method: 'DELETE',
      path: `/api/spaces/${encodeURIComponent(spaceId)}/members/${encodeURIComponent(userId)}`,
      responseType: 'json'
    });
    return (res.json as { space: RemoteTeamSpace }).space;
  }

  // Admin Users, Sessions & Invite Codes
  async listAdminUsers(): Promise<RemoteAdminUserItem[]> {
    const res = await this.send({ method: 'GET', path: '/api/admin/users', responseType: 'json' });
    const data = res.json as { users?: RemoteAdminUserItem[] };
    return Array.isArray(data?.users) ? data.users : [];
  }

  async createAdminUser(input: {
    username: string;
    password: string;
    displayName?: string;
    role?: RemoteUserRole;
    permissions?: Partial<RemoteUserPermissions>;
    quotaBytes?: number | null;
  }): Promise<RemoteAdminUserItem> {
    const res = await this.send({
      method: 'POST',
      path: '/api/admin/users',
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify(input),
      responseType: 'json'
    });
    return (res.json as { user: RemoteAdminUserItem }).user;
  }

  async updateAdminUser(
    userId: string,
    patch: {
      displayName?: string;
      role?: RemoteUserRole;
      disabled?: boolean;
      newPassword?: string;
      permissions?: Partial<RemoteUserPermissions>;
      quotaBytes?: number | null;
      resetTotp?: boolean;
    }
  ): Promise<RemoteAdminUserItem> {
    const res = await this.send({
      method: 'PATCH',
      path: `/api/admin/users/${encodeURIComponent(userId)}`,
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify(patch),
      responseType: 'json'
    });
    return (res.json as { user: RemoteAdminUserItem }).user;
  }

  async deleteAdminUser(userId: string, purgeSpace = false): Promise<void> {
    await this.send({
      method: 'DELETE',
      path: `/api/admin/users/${encodeURIComponent(userId)}${purgeSpace ? '?purge=true' : ''}`,
      responseType: 'json'
    });
  }

  async listAdminUserSessions(userId: string): Promise<RemoteSessionInfo[]> {
    const res = await this.send({
      method: 'GET',
      path: `/api/admin/users/${encodeURIComponent(userId)}/sessions`,
      responseType: 'json'
    });
    const data = res.json as { sessions?: RemoteSessionInfo[] };
    return Array.isArray(data?.sessions) ? data.sessions : [];
  }

  async revokeAdminUserSession(userId: string, sessionId: string): Promise<void> {
    await this.send({
      method: 'DELETE',
      path: `/api/admin/users/${encodeURIComponent(userId)}/sessions/${encodeURIComponent(sessionId)}`,
      responseType: 'json'
    });
  }

  async listAdminInvites(): Promise<RemoteInviteRecord[]> {
    const res = await this.send({
      method: 'GET',
      path: '/api/admin/invites',
      responseType: 'json'
    });
    const data = res.json as { invites?: RemoteInviteRecord[] };
    return Array.isArray(data?.invites) ? data.invites : [];
  }

  async createAdminInvite(input: {
    role?: RemoteUserRole;
    permissions?: Partial<RemoteUserPermissions>;
    quotaBytes?: number | null;
    maxUses?: number;
    expiresInHours?: number;
    note?: string;
  }): Promise<RemoteInviteRecord> {
    const res = await this.send({
      method: 'POST',
      path: '/api/admin/invites',
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify(input),
      responseType: 'json'
    });
    return (res.json as { invite: RemoteInviteRecord }).invite;
  }

  async revokeAdminInvite(inviteId: string): Promise<void> {
    await this.send({
      method: 'DELETE',
      path: `/api/admin/invites/${encodeURIComponent(inviteId)}`,
      responseType: 'json'
    });
  }

  async getAdminOidcConfig(): Promise<RemoteAdminOidcConfig> {
    const res = await this.send({
      method: 'GET',
      path: '/api/admin/oidc',
      responseType: 'json'
    });
    return (res.json as { config: RemoteAdminOidcConfig }).config;
  }

  async saveAdminOidcConfig(
    patch: Partial<Omit<RemoteAdminOidcConfig, 'hasClientSecret' | 'configuredViaEnv'>> & {
      clientSecret?: string;
      clearClientSecret?: boolean;
    }
  ): Promise<RemoteAdminOidcConfig> {
    const res = await this.send({
      method: 'PUT',
      path: '/api/admin/oidc',
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify(patch),
      responseType: 'json'
    });
    return (res.json as { config: RemoteAdminOidcConfig }).config;
  }

  async queryAdminAuditLogs(filters?: {
    action?: string;
    actor?: string;
    status?: 'success' | 'failure';
    query?: string;
    limit?: number;
  }): Promise<{ entries: RemoteAuditLogEntry[]; total: number }> {
    const qs = new URLSearchParams();
    if (filters?.action) qs.set('action', filters.action);
    if (filters?.actor) qs.set('actor', filters.actor);
    if (filters?.status) qs.set('status', filters.status);
    if (filters?.query) qs.set('q', filters.query);
    if (filters?.limit) qs.set('limit', String(filters.limit));
    const qStr = qs.toString();
    const res = await this.send({
      method: 'GET',
      path: `/api/admin/audit${qStr ? `?${qStr}` : ''}`,
      responseType: 'json'
    });
    const data = res.json as { entries?: RemoteAuditLogEntry[]; total?: number };
    return {
      entries: Array.isArray(data?.entries) ? data.entries : [],
      total: Number(data?.total || 0)
    };
  }

  // Workspace Files & Folders (automatically scoped to activeSpaceId unless overridden)
  async listEntries(spaceId?: string | null): Promise<WorkspaceEntry[]> {
    const res = await this.send({
      method: 'GET',
      path: '/api/files',
      headers: this.spaceHeaders(spaceId),
      responseType: 'json'
    });
    const json = (res.json || {}) as {
      files?: Array<{ name: string; path?: string; kind?: 'file' | 'directory'; size: number; updatedAt: string; etag?: string }>;
      entries?: WorkspaceEntry[];
    };
    if (Array.isArray(json.entries)) {
      return json.entries.map((e) => ({
        path: e.path || e.name,
        relPath: e.relPath || e.path || e.name,
        name: (e.path || e.name).split('/').pop() || e.name,
        kind: e.kind || 'file',
        ext: e.ext || (e.kind === 'directory' ? undefined : '.mm'),
        size: e.size || 0,
        updatedAt: e.updatedAt,
        etag: e.etag
      }));
    }
    return (json.files || []).map((f) => ({
      path: f.path || f.name,
      relPath: f.path || f.name,
      name: (f.path || f.name).split('/').pop() || f.name,
      kind: f.kind || 'file',
      ext: '.mm',
      size: f.size,
      updatedAt: f.updatedAt,
      etag: f.etag
    }));
  }

  async readFileWithMeta(
    relPath: string,
    spaceId?: string | null
  ): Promise<{ data: Uint8Array; etag?: string; updatedAt?: string; canWrite?: boolean }> {
    const res = await this.send({
      method: 'GET',
      path: `/api/files/${encodeURIComponent(relPath)}`,
      headers: this.spaceHeaders(spaceId),
      responseType: 'bytes'
    });
    const canWriteHeader = res.headers['x-mindflowy-can-write'];
    return {
      data: res.bytes || new Uint8Array(),
      etag: stripEtagQuotes(res.headers.etag),
      updatedAt: res.headers['x-mindflowy-updated-at'],
      canWrite: canWriteHeader === undefined ? undefined : canWriteHeader !== '0'
    };
  }

  async writeFile(
    relPath: string,
    data: Uint8Array | string,
    opts?: { expectedEtag?: string; spaceId?: string | null }
  ): Promise<{ name: string; etag?: string; updatedAt?: string }> {
    const bodyBytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    const headers: Record<string, string> = {
      'Content-Type': 'application/octet-stream',
      ...this.spaceHeaders(opts?.spaceId)
    };
    if (opts?.expectedEtag) {
      headers['If-Match'] = `"${stripEtagQuotes(opts.expectedEtag) || opts.expectedEtag}"`;
    }
    const res = await this.send({
      method: 'PUT',
      path: `/api/files/${encodeURIComponent(relPath)}`,
      headers,
      bodyBytes,
      responseType: 'json'
    });
    const json = (res.json || {}) as { name?: string; etag?: string; updatedAt?: string };
    return {
      name: json.name || relPath,
      etag: json.etag || stripEtagQuotes(res.headers.etag),
      updatedAt: json.updatedAt
    };
  }

  async createFolder(folderRelPath: string, spaceId?: string | null): Promise<boolean> {
    await this.send({
      method: 'POST',
      path: '/api/folders',
      headers: {
        'Content-Type': 'application/json',
        ...this.spaceHeaders(spaceId)
      },
      bodyText: JSON.stringify({ path: folderRelPath }),
      responseType: 'json'
    });
    return true;
  }

  async renameEntry(
    oldPath: string,
    newName: string,
    spaceId?: string | null
  ): Promise<{ newPath: string; newName: string }> {
    const res = await this.send({
      method: 'POST',
      path: '/api/files-ops/rename',
      headers: {
        'Content-Type': 'application/json',
        ...this.spaceHeaders(spaceId)
      },
      bodyText: JSON.stringify({ oldPath, newName }),
      responseType: 'json'
    });
    const json = res.json as { newPath: string; newName: string };
    return { newPath: json.newPath, newName: json.newName };
  }

  async duplicateFile(
    targetPath: string,
    spaceId?: string | null
  ): Promise<{ newPath: string; newName: string }> {
    const res = await this.send({
      method: 'POST',
      path: '/api/files-ops/duplicate',
      headers: {
        'Content-Type': 'application/json',
        ...this.spaceHeaders(spaceId)
      },
      bodyText: JSON.stringify({ path: targetPath }),
      responseType: 'json'
    });
    const json = res.json as { newPath: string; newName: string };
    return { newPath: json.newPath, newName: json.newName };
  }

  async deleteEntry(targetPath: string, spaceId?: string | null): Promise<void> {
    await this.send({
      method: 'DELETE',
      path: `/api/files/${encodeURIComponent(targetPath)}`,
      headers: this.spaceHeaders(spaceId),
      responseType: 'json'
    });
  }

  // Workspace Trash (Space-Isolated)
  async listTrash(spaceId?: string | null): Promise<TrashEntry[]> {
    const res = await this.send({
      method: 'GET',
      path: '/api/trash',
      headers: this.spaceHeaders(spaceId),
      responseType: 'json'
    });
    const json = (res.json || {}) as { entries?: TrashEntry[] };
    return Array.isArray(json.entries) ? json.entries : [];
  }

  async restoreTrash(
    id: string,
    spaceId?: string | null
  ): Promise<{ restoredPath: string; renamed: boolean }> {
    const res = await this.send({
      method: 'POST',
      path: `/api/trash/${encodeURIComponent(id)}/restore`,
      headers: this.spaceHeaders(spaceId),
      responseType: 'json'
    });
    const json = (res.json || {}) as { restoredPath: string; renamed?: boolean };
    return {
      restoredPath: json.restoredPath,
      renamed: Boolean(json.renamed)
    };
  }

  async permanentlyDeleteTrash(id: string, spaceId?: string | null): Promise<boolean> {
    await this.send({
      method: 'DELETE',
      path: `/api/trash/${encodeURIComponent(id)}`,
      headers: this.spaceHeaders(spaceId),
      responseType: 'json'
    });
    return true;
  }

  async emptyTrash(spaceId?: string | null): Promise<number> {
    const res = await this.send({
      method: 'DELETE',
      path: '/api/trash',
      headers: this.spaceHeaders(spaceId),
      responseType: 'json'
    });
    const json = (res.json || {}) as { deletedCount?: number };
    return Number(json.deletedCount || 0);
  }

  // Assets: Markers / Themes / Templates / History
  async getMarkers(): Promise<string> {
    const res = await this.send({ method: 'GET', path: '/api/markers', responseType: 'text' });
    return res.text ?? '[]';
  }

  async putMarkers(jsonText: string): Promise<void> {
    await this.send({
      method: 'PUT',
      path: '/api/markers',
      headers: { 'Content-Type': 'application/json' },
      bodyText: jsonText,
      responseType: 'json'
    });
  }

  async getThemes(): Promise<string> {
    const res = await this.send({
      method: 'GET',
      path: '/api/assets/themes',
      responseType: 'text'
    });
    return res.text ?? '[]';
  }

  async putThemes(jsonText: string): Promise<void> {
    await this.send({
      method: 'PUT',
      path: '/api/assets/themes',
      headers: { 'Content-Type': 'application/json' },
      bodyText: jsonText,
      responseType: 'json'
    });
  }

  async listTemplates(): Promise<RemoteTemplateMeta[]> {
    const res = await this.send({
      method: 'GET',
      path: '/api/assets/templates',
      responseType: 'json'
    });
    const json = res.json as { templates?: RemoteTemplateMeta[] };
    return Array.isArray(json?.templates) ? json.templates : [];
  }

  async readTemplate(name: string): Promise<string> {
    const res = await this.send({
      method: 'GET',
      path: `/api/assets/templates/${encodeURIComponent(name)}`,
      responseType: 'text'
    });
    return res.text ?? '';
  }

  async putTemplate(name: string, xmlContent: string): Promise<RemoteTemplateMeta> {
    const res = await this.send({
      method: 'PUT',
      path: `/api/assets/templates/${encodeURIComponent(name)}`,
      headers: { 'Content-Type': 'application/xml; charset=utf-8' },
      bodyText: xmlContent,
      responseType: 'json'
    });
    return (res.json as { template: RemoteTemplateMeta }).template;
  }

  async deleteTemplate(name: string): Promise<void> {
    await this.send({
      method: 'DELETE',
      path: `/api/assets/templates/${encodeURIComponent(name)}`,
      responseType: 'json'
    });
  }

  async listSnapshots(filePath?: string): Promise<RemoteSnapshotMeta[]> {
    const query = filePath ? `?filePath=${encodeURIComponent(filePath)}` : '';
    const res = await this.send({
      method: 'GET',
      path: `/api/assets/history${query}`,
      responseType: 'json'
    });
    const json = res.json as { snapshots?: RemoteSnapshotMeta[] };
    return Array.isArray(json?.snapshots) ? json.snapshots : [];
  }

  async readSnapshot(id: string): Promise<RemoteSnapshotFull> {
    const res = await this.send({
      method: 'GET',
      path: `/api/assets/history/${encodeURIComponent(id)}`,
      responseType: 'json'
    });
    return (res.json as { snapshot: RemoteSnapshotFull }).snapshot;
  }

  async createSnapshot(payload: {
    id?: string;
    filePath: string;
    docTitle: string;
    createdAt?: string;
    topicCount: number;
    xmlContent: string;
    source?: 'manual' | 'auto';
  }): Promise<RemoteSnapshotMeta> {
    const res = await this.send({
      method: 'POST',
      path: '/api/assets/history',
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify(payload),
      responseType: 'json'
    });
    return (res.json as { snapshot: RemoteSnapshotMeta }).snapshot;
  }

  async deleteSnapshot(id: string): Promise<void> {
    await this.send({
      method: 'DELETE',
      path: `/api/assets/history/${encodeURIComponent(id)}`,
      responseType: 'json'
    });
  }

  // Shares
  async listShares(): Promise<RemoteShareItem[]> {
    const res = await this.send({ method: 'GET', path: '/api/shares', responseType: 'json' });
    const json = res.json as { shares?: RemoteShareItem[] };
    return Array.isArray(json?.shares) ? json.shares : [];
  }

  async createShare(payload: {
    title: string;
    htmlContent: string;
    password?: string;
    expiresInDays?: number;
    sourcePath?: string;
    sourceSpaceId?: string;
  }): Promise<{ share: RemoteShareItem; url: string }> {
    const res = await this.send({
      method: 'POST',
      path: '/api/shares',
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify(payload),
      responseType: 'json'
    });
    return res.json as { share: RemoteShareItem; url: string };
  }

  async updateShare(
    id: string,
    payload: {
      title?: string;
      htmlContent: string;
      password?: string | null;
      expiresInDays?: number;
      sourcePath?: string;
      sourceSpaceId?: string;
    }
  ): Promise<{ share: RemoteShareItem; url: string }> {
    const res = await this.send({
      method: 'PUT',
      path: `/api/shares/${encodeURIComponent(id)}`,
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify(payload),
      responseType: 'json'
    });
    return res.json as { share: RemoteShareItem; url: string };
  }

  async deleteShare(id: string): Promise<void> {
    await this.send({
      method: 'DELETE',
      path: `/api/shares/${encodeURIComponent(id)}`,
      responseType: 'json'
    });
  }

  // Sync Manifest & Presence (Phase 2)
  async getSyncManifest(
    spaceId?: string | null
  ): Promise<{ generatedAt: string; entries: RemoteSyncManifestEntry[] }> {
    const res = await this.send({
      method: 'GET',
      path: '/api/sync/manifest',
      headers: this.spaceHeaders(spaceId),
      responseType: 'json'
    });
    const json = (res.json || {}) as {
      generatedAt?: string;
      entries?: RemoteSyncManifestEntry[];
    };
    return {
      generatedAt: json.generatedAt || new Date().toISOString(),
      entries: Array.isArray(json.entries) ? json.entries : []
    };
  }

  async listPresence(
    filePath?: string,
    spaceId?: string | null
  ): Promise<RemoteDocumentPresence[]> {
    const query = filePath ? `?filePath=${encodeURIComponent(filePath)}` : '';
    const res = await this.send({
      method: 'GET',
      path: `/api/events/presence${query}`,
      headers: this.spaceHeaders(spaceId),
      responseType: 'json'
    });
    const json = (res.json || {}) as { presence?: RemoteDocumentPresence[] };
    return Array.isArray(json.presence) ? json.presence : [];
  }

  async heartbeatPresence(payload: {
    filePath: string;
    deviceName?: string;
    active?: boolean;
    spaceId?: string | null;
  }): Promise<RemoteDocumentPresence[]> {
    const res = await this.send({
      method: 'POST',
      path: '/api/events/presence',
      headers: {
        'Content-Type': 'application/json',
        ...this.spaceHeaders(payload.spaceId)
      },
      bodyText: JSON.stringify({
        filePath: payload.filePath,
        clientId: this.clientId,
        deviceName: payload.deviceName,
        active: payload.active !== false
      }),
      responseType: 'json'
    });
    const json = (res.json || {}) as { presence?: RemoteDocumentPresence[] };
    return Array.isArray(json.presence) ? json.presence : [];
  }

  // Server-Managed AI Proxy
  async getAIConfig(): Promise<{
    serverManagedAvailable: boolean;
    provider?: string;
    baseUrl?: string;
    model?: string;
    protocol?: 'openai' | 'anthropic';
  }> {
    const res = await this.send({
      method: 'GET',
      path: '/api/ai/config',
      responseType: 'json'
    });
    return res.json as {
      serverManagedAvailable: boolean;
      provider?: string;
      baseUrl?: string;
      model?: string;
      protocol?: 'openai' | 'anthropic';
    };
  }

  async testAIConnection(config: Record<string, unknown>): Promise<{
    ok: boolean;
    latencyMs: number;
    error?: string;
  }> {
    const res = await this.send({
      method: 'POST',
      path: '/api/ai/test',
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify({ config }),
      responseType: 'json'
    });
    return res.json as { ok: boolean; latencyMs: number; error?: string };
  }

  async listAIModels(config: Record<string, unknown>): Promise<{
    ok: boolean;
    models: string[];
    error?: string;
  }> {
    const res = await this.send({
      method: 'POST',
      path: '/api/ai/models',
      headers: { 'Content-Type': 'application/json' },
      bodyText: JSON.stringify({ config }),
      responseType: 'json'
    });
    const parsed = (res.json || {}) as { ok?: boolean; models?: string[]; error?: string };
    return {
      ok: Boolean(parsed.ok),
      models: Array.isArray(parsed.models) ? parsed.models : [],
      ...(parsed.error ? { error: parsed.error } : {})
    };
  }

  // Plugins
  async listPlugins(): Promise<ExternalPluginPackage[]> {
    const res = await this.send({ method: 'GET', path: '/api/plugins', responseType: 'json' });
    const json = res.json as { plugins?: ExternalPluginPackage[] };
    return Array.isArray(json?.plugins) ? json.plugins : [];
  }
}
