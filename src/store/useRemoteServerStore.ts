import { create } from 'zustand';
import { mergeMarkerGroups } from '../core/markers/customMarkerStore';
import type { CustomMarkerGroup, ThemeConfig } from '../core/model/types';
import {
  getUserThemes,
  mergeUserThemeLists,
  replaceUserThemes
} from '../core/themes/presets';
import {
  getPlatformAdapter,
  registerDesktopRemoteClientProvider
} from '../platform';
import type { VersionSnapshot } from '../platform/adapter';
import {
  type AssetCategory,
  type AssetSyncPolicy,
  type ClientAssetStorageConfig,
  createElectronIpcTransport,
  isTwoFactorChallenge,
  type RemoteAdminOidcConfig,
  type RemoteAdminUserItem,
  type RemoteAuditLogEntry,
  type RemoteDirectoryUser,
  type RemoteDocumentPresence,
  type RemoteHealthInfo,
  type RemoteInviteRecord,
  type RemotePublicUser,
  RemoteServerClient,
  type RemoteServerProfilePublic,
  type RemoteSessionInfo,
  type RemoteSpaceUsage,
  type RemoteSyncEvent,
  type RemoteTeamSpace,
  type RemoteTeamSpaceRole,
  type RemoteTotpSetupResult,
  RemoteUnauthorizedError,
  type RemoteUserPermissions
} from '../platform/remoteServerClient';
import type { SyncRunSummary } from '../core/sync/syncPlanner';
import { ServerPlatformAdapter } from '../platform/serverAdapter';
import { broadcastWindowSync } from '../window/windowSync';

export type RemoteConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'auth_required'
  | 'error';

export type WorkspaceScope = 'local' | 'remote';

export interface UnifiedUserTemplate {
  name: string;
  title: string;
  size: number;
  updatedAt: string;
  source: 'local' | 'remote' | 'synced';
}

const DEFAULT_STORAGE_CONFIG: ClientAssetStorageConfig = {
  rules: {
    mindmaps: { policy: 'local-only', localDir: '' },
    markers: { policy: 'sync', localDir: '' },
    themes: { policy: 'sync', localDir: '' },
    templates: { policy: 'sync', localDir: '' },
    history: { policy: 'sync', localDir: '' }
  }
};

const EMPTY_DIRS: Record<AssetCategory, string> = {
  mindmaps: '',
  markers: '',
  themes: '',
  templates: '',
  history: ''
};

function mergeSnapshots(local: VersionSnapshot[], remote: VersionSnapshot[]): VersionSnapshot[] {
  const map = new Map<string, VersionSnapshot>();
  for (const s of remote) {
    if (s?.id) map.set(s.id, s);
  }
  for (const s of local) {
    if (s?.id) map.set(s.id, s);
  }
  return Array.from(map.values())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 60);
}

interface RemoteServerStoreState {
  initialized: boolean;
  profiles: RemoteServerProfilePublic[];
  activeServerId: string | null;
  connectionStatus: RemoteConnectionStatus;
  connectionError: string | null;
  latencyMs: number | null;
  serverHealth: RemoteHealthInfo | null;
  currentUser: RemotePublicUser | null;
  spaceUsage: RemoteSpaceUsage | null;
  safeStorageAvailable: boolean;

  activeWorkspaceScope: WorkspaceScope;
  activeRemoteSpaceId: string | null;
  storageConfig: ClientAssetStorageConfig;
  effectiveDirs: Record<AssetCategory, string>;

  userTemplates: UnifiedUserTemplate[];
  syncingAssets: Partial<Record<AssetCategory, boolean>>;
  lastSyncAt: Partial<Record<AssetCategory, string>>;

  // Phase 2: Bidirectional Mindmap Sync, Live SSE & Soft Edit Lock Presence
  mindmapSyncing: boolean;
  lastMindmapSync: SyncRunSummary | null;
  sseConnected: boolean;
  presenceByPath: Record<string, RemoteDocumentPresence[]>;
  remoteDocUpdateNotice: {
    filePath: string;
    spaceId?: string | null;
    etag?: string;
    timestamp: string;
  } | null;

  // Identity, Sessions, Invites, 2FA, OIDC, Audit & Team Shared Spaces
  pendingWebTwoFactor: {
    challengeToken: string;
    username: string;
    displayName: string;
  } | null;
  userSessions: RemoteSessionInfo[];
  sessionsLoading: boolean;
  teamSpaces: RemoteTeamSpace[];
  teamSpacesLoading: boolean;
  adminUsers: RemoteAdminUserItem[];
  adminLoading: boolean;
  adminInvites: RemoteInviteRecord[];
  invitesLoading: boolean;
  adminOidcConfig: RemoteAdminOidcConfig | null;
  oidcLoading: boolean;
  adminAuditLogs: RemoteAuditLogEntry[];
  auditTotal: number;
  auditLoading: boolean;

  getConnectedClient: () => RemoteServerClient | null;
  getActiveProfile: () => RemoteServerProfilePublic | null;
  getActiveTeamSpace: () => RemoteTeamSpace | null;
  canWriteActiveRemoteSpace: () => boolean;
  isRemoteConnected: () => boolean;
  getAssetPolicy: (category: AssetCategory) => AssetSyncPolicy;

  initRemoteState: () => Promise<void>;
  refreshStoragePolicy: () => Promise<void>;
  setActiveWorkspaceScope: (scope: WorkspaceScope) => void;
  setActiveRemoteSpaceId: (spaceId: string | null) => void;

  // Desktop remote server connection management
  probeServer: (url: string) => Promise<{
    ok: boolean;
    latencyMs: number;
    health?: RemoteHealthInfo;
    error?: string;
  }>;
  connectDesktopServer: (input: {
    id?: string;
    name: string;
    url: string;
    action: 'login' | 'setup' | 'register' | 'token' | 'none';
    username?: string;
    displayName?: string;
    password?: string;
    token?: string;
    inviteCode?: string;
  }) => Promise<{
    ok: boolean;
    error?: string;
    migratedLegacyFiles?: number;
    requires2FA?: boolean;
    challengeToken?: string;
    username?: string;
  }>;
  completeDesktopTwoFactor: (input: {
    id?: string;
    name: string;
    url: string;
    challengeToken: string;
    code: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  completeDesktopSsoExchange: (input: {
    id?: string;
    name?: string;
    url: string;
    ticket: string;
  }) => Promise<{
    ok: boolean;
    error?: string;
    requires2FA?: boolean;
    challengeToken?: string;
    username?: string;
  }>;
  switchActiveServer: (serverId: string | null) => Promise<void>;
  deleteServerProfile: (serverId: string) => Promise<void>;
  logoutActiveServer: () => Promise<void>;
  changeActivePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  updateMyProfile: (displayName: string) => Promise<void>;
  beginMyTotpSetup: () => Promise<RemoteTotpSetupResult>;
  enableMyTotp: (code: string) => Promise<string[]>;
  disableMyTotp: (currentPassword: string | undefined, code: string) => Promise<void>;
  refreshMySessions: () => Promise<void>;
  revokeMySession: (sessionId: string) => Promise<void>;
  revokeOtherMySessions: () => Promise<number>;

  // Web self-hosted auth actions
  webSetupAdmin: (input: {
    username: string;
    password: string;
    displayName?: string;
  }) => Promise<{ ok: boolean; error?: string; migratedLegacyFiles?: number }>;
  webLogin: (input: {
    username: string;
    password: string;
  }) => Promise<{
    ok: boolean;
    error?: string;
    requires2FA?: boolean;
    challengeToken?: string;
  }>;
  webCompleteTwoFactor: (
    challengeToken: string,
    code: string
  ) => Promise<{ ok: boolean; error?: string }>;
  webCompleteSsoTicket: (ticket: string) => Promise<{
    ok: boolean;
    error?: string;
    requires2FA?: boolean;
    challengeToken?: string;
  }>;
  clearPendingWebTwoFactor: () => void;
  webRegister: (input: {
    username: string;
    password: string;
    displayName?: string;
    inviteCode?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  webUnlockWithToken: (token: string) => Promise<boolean>;

  // Admin user, invite, OIDC & audit management
  refreshAdminUsers: () => Promise<void>;
  createAdminUser: (input: {
    username: string;
    password: string;
    displayName?: string;
    role?: 'admin' | 'member';
    permissions?: Partial<RemoteUserPermissions>;
    quotaBytes?: number | null;
  }) => Promise<void>;
  updateAdminUser: (
    userId: string,
    patch: {
      displayName?: string;
      role?: 'admin' | 'member';
      disabled?: boolean;
      newPassword?: string;
      permissions?: Partial<RemoteUserPermissions>;
      quotaBytes?: number | null;
      resetTotp?: boolean;
    }
  ) => Promise<void>;
  deleteAdminUser: (userId: string, purgeSpace?: boolean) => Promise<void>;
  refreshAdminInvites: () => Promise<void>;
  createAdminInvite: (input: {
    role?: 'admin' | 'member';
    permissions?: Partial<RemoteUserPermissions>;
    quotaBytes?: number | null;
    maxUses?: number;
    expiresInHours?: number;
    note?: string;
  }) => Promise<RemoteInviteRecord>;
  revokeAdminInvite: (inviteId: string) => Promise<void>;
  refreshAdminOidc: () => Promise<void>;
  saveAdminOidc: (
    patch: Partial<Omit<RemoteAdminOidcConfig, 'hasClientSecret' | 'configuredViaEnv'>> & {
      clientSecret?: string;
      clearClientSecret?: boolean;
    }
  ) => Promise<RemoteAdminOidcConfig>;
  refreshAdminAuditLogs: (filters?: {
    action?: string;
    actor?: string;
    status?: 'success' | 'failure';
    query?: string;
    limit?: number;
  }) => Promise<void>;

  // Team Shared Spaces & Collaborators
  refreshTeamSpaces: () => Promise<void>;
  createTeamSpace: (input: {
    name: string;
    description?: string;
    quotaBytes?: number | null;
  }) => Promise<RemoteTeamSpace>;
  updateTeamSpace: (
    spaceId: string,
    patch: { name?: string; description?: string; quotaBytes?: number | null }
  ) => Promise<RemoteTeamSpace>;
  deleteTeamSpace: (spaceId: string) => Promise<void>;
  addTeamSpaceMember: (
    spaceId: string,
    input: { usernameOrUserId: string; role: RemoteTeamSpaceRole }
  ) => Promise<RemoteTeamSpace>;
  updateTeamSpaceMemberRole: (
    spaceId: string,
    userId: string,
    role: RemoteTeamSpaceRole
  ) => Promise<RemoteTeamSpace>;
  removeTeamSpaceMember: (spaceId: string, userId: string) => Promise<RemoteTeamSpace>;
  listUserDirectory: (query?: string) => Promise<RemoteDirectoryUser[]>;

  // User-chosen local storage directory & per-asset sync policy
  updateAssetPolicy: (category: AssetCategory, policy: AssetSyncPolicy) => Promise<void>;
  chooseAssetLocalDir: (category: AssetCategory) => Promise<boolean>;
  resetAssetLocalDir: (category: AssetCategory) => Promise<void>;
  openAssetLocalDir: (category: AssetCategory) => Promise<void>;

  // Asset sync & persistence helpers
  syncMarkersAsset: (currentGroups: CustomMarkerGroup[]) => Promise<CustomMarkerGroup[] | null>;
  persistMarkersAsset: (groups: CustomMarkerGroup[]) => Promise<void>;

  syncThemesAsset: () => Promise<ThemeConfig[]>;
  persistThemesAsset: (themes: ThemeConfig[]) => Promise<void>;

  refreshUserTemplates: () => Promise<UnifiedUserTemplate[]>;
  saveUserTemplate: (title: string, xmlContent: string) => Promise<boolean>;
  readUserTemplateXml: (name: string) => Promise<string | null>;
  deleteUserTemplate: (name: string) => Promise<void>;

  loadSyncedSnapshots: (fallbackLocal: VersionSnapshot[]) => Promise<VersionSnapshot[]>;
  persistSnapshotAsset: (snap: VersionSnapshot) => Promise<void>;
  deleteSnapshotAsset: (id: string) => Promise<void>;
  clearSnapshotAssets: () => Promise<void>;

  syncAssetCategory: (category: AssetCategory) => Promise<void>;
  syncAllEnabledAssets: () => Promise<void>;

  // Phase 2 actions
  runMindmapsBidirectionalSync: () => Promise<SyncRunSummary | null>;
  startLiveSyncSubscription: () => void;
  stopLiveSyncSubscription: () => void;
  handleIncomingSyncEvent: (
    ev: RemoteSyncEvent,
    callbacks?: {
      openDocPath?: string;
      openDocScope?: 'local' | 'remote';
      openDocSpaceId?: string | null;
      openDocEtag?: string;
      onWorkspaceChanged?: () => void;
      onAssetChanged?: (cat: 'markers' | 'themes' | 'templates' | 'history') => void;
    }
  ) => void;
  dismissRemoteDocUpdateNotice: () => void;
  sendPresenceHeartbeat: (
    filePath: string,
    active: boolean,
    spaceId?: string | null
  ) => Promise<void>;
}

let cachedClientKey = '';
let cachedClient: RemoteServerClient | null = null;
let webSseAbortController: AbortController | null = null;
let webSseReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let webSseRunning = false;
let webSseActiveKey = '';

function getOrCreateElectronClient(profile: RemoteServerProfilePublic): RemoteServerClient {
  const key = `${profile.id}|${profile.url}`;
  if (cachedClient && cachedClientKey === key) return cachedClient;
  cachedClientKey = key;
  cachedClient = new RemoteServerClient({
    serverId: profile.id,
    baseUrl: profile.url,
    transport: createElectronIpcTransport({ serverId: profile.id })
  });
  return cachedClient;
}

export const useRemoteServerStore = create<RemoteServerStoreState>((set, get) => {
  registerDesktopRemoteClientProvider(() => get().getConnectedClient());

  const resolveRawClient = (): RemoteServerClient | null => {
    const adapter = getPlatformAdapter();
    if (adapter instanceof ServerPlatformAdapter) {
      return adapter.getRemoteClient();
    }
    const { profiles, activeServerId } = get();
    if (!activeServerId) return null;
    const profile = profiles.find((p) => p.id === activeServerId);
    if (!profile) return null;
    return getOrCreateElectronClient(profile);
  };

  const verifyCurrentConnection = async (): Promise<void> => {
    const adapter = getPlatformAdapter();

    // Self-hosted Web Edition
    if (adapter instanceof ServerPlatformAdapter) {
      const client = adapter.getRemoteClient();
      set({ connectionStatus: 'connecting', connectionError: null, activeWorkspaceScope: 'remote' });
      try {
        const health = await client.getHealth();
        adapter.updateHealthInfo({
          authMode: health.authMode,
          authRequired: health.authRequired,
          setupRequired: health.setupRequired,
          registrationEnabled: health.registrationEnabled
        });

        if (health.authMode === 'none') {
          const me = await client.getMe().catch(() => null);
          set({
            serverHealth: health,
            connectionStatus: 'connected',
            currentUser: me?.user ?? null,
            spaceUsage: me?.spaceUsage ?? null
          });
          return;
        }

        if (health.setupRequired) {
          adapter.setAuthRequired(true);
          set({
            serverHealth: health,
            connectionStatus: 'auth_required',
            currentUser: null,
            spaceUsage: null
          });
          return;
        }

        if (!adapter.getAccessToken()) {
          adapter.setAuthRequired(true);
          set({
            serverHealth: health,
            connectionStatus: 'auth_required',
            currentUser: null,
            spaceUsage: null
          });
          return;
        }

        const me = await client.getMe();
        adapter.setAuthRequired(false);
        const spaces =
          health.authMode === 'multi-user' && me.user
            ? await client.listTeamSpaces().catch(() => [])
            : [];
        const currentActiveSpace = get().activeRemoteSpaceId;
        const validSpace =
          currentActiveSpace && spaces.some((s) => s.id === currentActiveSpace)
            ? currentActiveSpace
            : null;
        client.setActiveSpaceId(validSpace);
        set({
          serverHealth: health,
          connectionStatus: 'connected',
          currentUser: me.user,
          spaceUsage: me.spaceUsage,
          teamSpaces: spaces,
          activeRemoteSpaceId: validSpace
        });
      } catch (err) {
        if (err instanceof RemoteUnauthorizedError) {
          adapter.setAccessToken('');
          adapter.setAuthRequired(true);
          set({
            connectionStatus: 'auth_required',
            currentUser: null,
            spaceUsage: null,
            connectionError: null
          });
        } else {
          set({
            connectionStatus: 'error',
            connectionError: err instanceof Error ? err.message : String(err)
          });
        }
      }
      return;
    }

    // Electron Desktop Edition
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    if (!api?.remoteListProfiles) {
      set({ connectionStatus: 'disconnected', serverHealth: null, currentUser: null });
      return;
    }

    const active = get().getActiveProfile();
    if (!active) {
      set({
        connectionStatus: 'disconnected',
        connectionError: null,
        serverHealth: null,
        currentUser: null,
        spaceUsage: null,
        activeWorkspaceScope: 'local'
      });
      return;
    }

    set({ connectionStatus: 'connecting', connectionError: null });
    const probe = await api.remoteProbeServer?.(active.url);
    if (!probe?.ok || !probe.health) {
      set({
        connectionStatus: 'error',
        latencyMs: probe?.latencyMs ?? null,
        connectionError: probe?.error || '无法连接自部署服务器',
        serverHealth: null,
        currentUser: null
      });
      return;
    }

    const client = getOrCreateElectronClient(active);
    const health = probe.health;
    set({ serverHealth: health, latencyMs: probe.latencyMs });

    if (health.setupRequired) {
      set({ connectionStatus: 'auth_required', currentUser: null, spaceUsage: null });
      return;
    }

    if (health.authMode !== 'none' && !active.hasToken) {
      set({ connectionStatus: 'auth_required', currentUser: null, spaceUsage: null });
      return;
    }

    try {
      const me = await client.getMe();
      const spaces =
        health.authMode === 'multi-user' && me.user
          ? await client.listTeamSpaces().catch(() => [])
          : [];
      const currentActiveSpace = get().activeRemoteSpaceId;
      const validSpace =
        currentActiveSpace && spaces.some((s) => s.id === currentActiveSpace)
          ? currentActiveSpace
          : null;
      client.setActiveSpaceId(validSpace);
      set({
        connectionStatus: 'connected',
        connectionError: null,
        currentUser: me.user,
        spaceUsage: me.spaceUsage,
        teamSpaces: spaces,
        activeRemoteSpaceId: validSpace
      });
      if (me.user && (me.user.username !== active.username || me.user.role !== active.role)) {
        const updated = await api.remoteSaveProfile?.({
          id: active.id,
          name: active.name,
          url: active.url,
          authMode: health.authMode,
          username: me.user.username,
          displayName: me.user.displayName,
          role: me.user.role
        });
        if (updated) {
          set({ profiles: updated.servers, activeServerId: updated.activeServerId });
        }
      }
    } catch (err) {
      if (err instanceof RemoteUnauthorizedError) {
        set({
          connectionStatus: 'auth_required',
          currentUser: null,
          spaceUsage: null,
          connectionError: null
        });
      } else {
        set({
          connectionStatus: 'error',
          connectionError: err instanceof Error ? err.message : String(err)
        });
      }
    }
  };

  return {
    initialized: false,
    profiles: [],
    activeServerId: null,
    connectionStatus: 'disconnected',
    connectionError: null,
    latencyMs: null,
    serverHealth: null,
    currentUser: null,
    spaceUsage: null,
    safeStorageAvailable: false,

    activeWorkspaceScope: 'local',
    activeRemoteSpaceId: null,
    storageConfig: DEFAULT_STORAGE_CONFIG,
    effectiveDirs: EMPTY_DIRS,

    userTemplates: [],
    syncingAssets: {},
    lastSyncAt: {},

    mindmapSyncing: false,
    lastMindmapSync: null,
    sseConnected: false,
    presenceByPath: {},
    remoteDocUpdateNotice: null,

    pendingWebTwoFactor: null,
    userSessions: [],
    sessionsLoading: false,
    teamSpaces: [],
    teamSpacesLoading: false,
    adminUsers: [],
    adminLoading: false,
    adminInvites: [],
    invitesLoading: false,
    adminOidcConfig: null,
    oidcLoading: false,
    adminAuditLogs: [],
    auditTotal: 0,
    auditLoading: false,

    getConnectedClient: () => {
      if (get().connectionStatus !== 'connected') return null;
      const client = resolveRawClient();
      if (client) {
        client.setActiveSpaceId(get().activeRemoteSpaceId);
      }
      return client;
    },

    getActiveProfile: () => {
      const { profiles, activeServerId } = get();
      if (!activeServerId) return null;
      return profiles.find((p) => p.id === activeServerId) || null;
    },

    getActiveTeamSpace: () => {
      const { activeRemoteSpaceId, teamSpaces } = get();
      if (!activeRemoteSpaceId) return null;
      return teamSpaces.find((s) => s.id === activeRemoteSpaceId) || null;
    },

    canWriteActiveRemoteSpace: () => {
      const teamSpace = get().getActiveTeamSpace();
      if (!teamSpace) return true;
      return teamSpace.canWrite;
    },

    isRemoteConnected: () => get().connectionStatus === 'connected',

    getAssetPolicy: (category) => {
      const adapter = getPlatformAdapter();
      if (adapter.kind === 'server') return 'remote-only';
      return get().storageConfig.rules[category]?.policy || 'local-only';
    },

    refreshStoragePolicy: async () => {
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      if (!api?.storagePolicyGet) return;
      try {
        const state = await api.storagePolicyGet();
        set({
          storageConfig: state.config,
          effectiveDirs: state.effectiveDirs,
          safeStorageAvailable: state.safeStorageAvailable
        });
      } catch {
        // keep defaults
      }
    },

    initRemoteState: async () => {
      const adapter = getPlatformAdapter();
      if (adapter.kind === 'server') {
        set({ activeWorkspaceScope: 'remote' });
        await verifyCurrentConnection();
        if (get().connectionStatus === 'connected') {
          await get().syncThemesAsset();
          await get().refreshUserTemplates();
        }
        set({ initialized: true });
        return;
      }

      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      if (api?.storagePolicyGet) {
        await get().refreshStoragePolicy();
      }
      if (api?.remoteListProfiles) {
        try {
          const list = await api.remoteListProfiles();
          set({
            profiles: list.servers,
            activeServerId: list.activeServerId
          });
        } catch {
          // ignore
        }
      }

      await verifyCurrentConnection();
      // Default workspace scope respects user's mindmaps policy on startup when connected
      if (get().connectionStatus === 'connected') {
        const mindmapPolicy = get().storageConfig.rules.mindmaps.policy;
        if (mindmapPolicy === 'remote-only') {
          set({ activeWorkspaceScope: 'remote' });
        }
        await get().syncThemesAsset();
        await get().refreshUserTemplates();
      } else {
        await get().syncThemesAsset();
        await get().refreshUserTemplates();
      }
      set({ initialized: true });
    },

    setActiveWorkspaceScope: (scope) => {
      const adapter = getPlatformAdapter();
      if (adapter.kind === 'server') {
        set({ activeWorkspaceScope: 'remote' });
        return;
      }
      if (scope === 'remote' && get().connectionStatus !== 'connected') {
        return;
      }
      set({ activeWorkspaceScope: scope });
    },

    setActiveRemoteSpaceId: (spaceId) => {
      const clean = spaceId?.trim() || null;
      const prev = get().activeRemoteSpaceId;
      if (prev === clean) return;
      const client = resolveRawClient();
      client?.setActiveSpaceId(clean);
      set({
        activeRemoteSpaceId: clean,
        presenceByPath: {},
        remoteDocUpdateNotice: null
      });
      if (get().connectionStatus === 'connected') {
        get().stopLiveSyncSubscription();
        get().startLiveSyncSubscription();
      }
      broadcastWindowSync({ domain: 'workspace-refresh' });
    },

    probeServer: async (url) => {
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      if (api?.remoteProbeServer) {
        return api.remoteProbeServer(url);
      }
      const start = Date.now();
      try {
        const clean = url.trim().replace(/\/+$/, '');
        const res = await fetch(`${clean}/api/health`);
        const latencyMs = Date.now() - start;
        if (!res.ok) return { ok: false, latencyMs, error: `HTTP ${res.status}` };
        const health = (await res.json()) as RemoteHealthInfo;
        return { ok: Boolean(health.ok), latencyMs, health };
      } catch (err) {
        return {
          ok: false,
          latencyMs: Date.now() - start,
          error: err instanceof Error ? err.message : String(err)
        };
      }
    },

    connectDesktopServer: async (input) => {
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      if (!api?.remoteSaveProfile || !api.remoteRequest) {
        return { ok: false, error: '当前运行环境不支持桌面端远程连接' };
      }

      const probe = await get().probeServer(input.url);
      if (!probe.ok || !probe.health) {
        return { ok: false, error: probe.error || '无法连接自部署服务器' };
      }

      const cleanUrl = input.url.trim().replace(/\/+$/, '');
      const tempClient = new RemoteServerClient({
        baseUrl: cleanUrl,
        transport: createElectronIpcTransport({ baseUrl: cleanUrl })
      });

      try {
        let tokenToSave: string | null = null;
        let user: RemotePublicUser | undefined;
        let migratedLegacyFiles: number | undefined;

        if (input.action === 'setup') {
          const session = await tempClient.setupAdmin({
            username: input.username || '',
            password: input.password || '',
            displayName: input.displayName,
            deviceName: 'MindFlowy Desktop'
          });
          tokenToSave = session.token;
          user = session.user;
          migratedLegacyFiles = session.migratedLegacyFiles;
        } else if (input.action === 'login') {
          const result = await tempClient.login({
            username: input.username || '',
            password: input.password || '',
            deviceName: 'MindFlowy Desktop'
          });
          if (isTwoFactorChallenge(result)) {
            return {
              ok: false,
              requires2FA: true,
              challengeToken: result.challengeToken,
              username: result.user.username
            };
          }
          tokenToSave = result.token;
          user = result.user;
        } else if (input.action === 'register') {
          const session = await tempClient.register({
            username: input.username || '',
            password: input.password || '',
            displayName: input.displayName,
            deviceName: 'MindFlowy Desktop',
            ...(input.inviteCode ? { inviteCode: input.inviteCode } : {})
          });
          tokenToSave = session.token;
          user = session.user;
        } else if (input.action === 'token') {
          const verified = await tempClient.verifyToken(input.token || '');
          if (!verified.ok) {
            return { ok: false, error: '访问口令验证失败' };
          }
          tokenToSave = input.token || '';
          user = verified.user;
        }

        const saved = await api.remoteSaveProfile({
          id: input.id,
          name: input.name || new URL(cleanUrl).host,
          url: cleanUrl,
          authMode: probe.health.authMode,
          username: user?.username,
          displayName: user?.displayName,
          role: user?.role,
          token: tokenToSave,
          setActive: true
        });

        cachedClient = null;
        cachedClientKey = '';
        set({
          profiles: saved.servers,
          activeServerId: saved.activeServerId
        });

        await verifyCurrentConnection();
        await get().syncAllEnabledAssets();
        broadcastWindowSync({ domain: 'remote-server-refresh' });
        return { ok: true, migratedLegacyFiles };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err)
        };
      }
    },

    completeDesktopTwoFactor: async (input) => {
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      if (!api?.remoteSaveProfile || !api.remoteRequest) {
        return { ok: false, error: '当前运行环境不支持桌面端远程连接' };
      }
      const cleanUrl = input.url.trim().replace(/\/+$/, '');
      const tempClient = new RemoteServerClient({
        baseUrl: cleanUrl,
        transport: createElectronIpcTransport({ baseUrl: cleanUrl })
      });
      try {
        const session = await tempClient.completeTwoFactorLogin({
          challengeToken: input.challengeToken,
          code: input.code,
          deviceName: 'MindFlowy Desktop'
        });
        const saved = await api.remoteSaveProfile({
          id: input.id,
          name: input.name || new URL(cleanUrl).host,
          url: cleanUrl,
          authMode: 'multi-user',
          username: session.user.username,
          displayName: session.user.displayName,
          role: session.user.role,
          token: session.token,
          setActive: true
        });
        cachedClient = null;
        cachedClientKey = '';
        set({ profiles: saved.servers, activeServerId: saved.activeServerId });
        await verifyCurrentConnection();
        await get().syncAllEnabledAssets();
        broadcastWindowSync({ domain: 'remote-server-refresh' });
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    completeDesktopSsoExchange: async (input) => {
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      if (!api?.remoteSaveProfile || !api.remoteRequest) {
        return { ok: false, error: '当前运行环境不支持桌面端远程连接' };
      }
      const cleanUrl = input.url.trim().replace(/\/+$/, '');
      const tempClient = new RemoteServerClient({
        baseUrl: cleanUrl,
        transport: createElectronIpcTransport({ baseUrl: cleanUrl })
      });
      try {
        const result = await tempClient.exchangeSsoTicket({
          ticket: input.ticket,
          deviceName: 'MindFlowy Desktop (SSO)'
        });
        if (isTwoFactorChallenge(result)) {
          return {
            ok: false,
            requires2FA: true,
            challengeToken: result.challengeToken,
            username: result.user.username
          };
        }
        const existing = get().profiles.find(
          (p) => p.url.replace(/\/+$/, '').toLowerCase() === cleanUrl.toLowerCase()
        );
        const saved = await api.remoteSaveProfile({
          id: input.id || existing?.id,
          name: input.name || existing?.name || new URL(cleanUrl).host,
          url: cleanUrl,
          authMode: 'multi-user',
          username: result.user.username,
          displayName: result.user.displayName,
          role: result.user.role,
          token: result.token,
          setActive: true
        });
        cachedClient = null;
        cachedClientKey = '';
        set({ profiles: saved.servers, activeServerId: saved.activeServerId });
        await verifyCurrentConnection();
        await get().syncAllEnabledAssets();
        broadcastWindowSync({ domain: 'remote-server-refresh' });
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    switchActiveServer: async (serverId) => {
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      if (!api?.remoteSetActiveProfile) return;
      const res = await api.remoteSetActiveProfile(serverId);
      cachedClient = null;
      cachedClientKey = '';
      set({
        profiles: res.servers,
        activeServerId: res.activeServerId,
        activeRemoteSpaceId: null,
        teamSpaces: [],
        userSessions: [],
        adminUsers: [],
        adminInvites: []
      });
      await verifyCurrentConnection();
      if (get().connectionStatus !== 'connected') {
        set({ activeWorkspaceScope: 'local' });
      }
      broadcastWindowSync({ domain: 'remote-server-refresh' });
    },

    deleteServerProfile: async (serverId) => {
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      if (!api?.remoteDeleteProfile) return;
      const res = await api.remoteDeleteProfile(serverId);
      cachedClient = null;
      cachedClientKey = '';
      set({
        profiles: res.servers,
        activeServerId: res.activeServerId,
        activeRemoteSpaceId: null,
        teamSpaces: [],
        userSessions: [],
        adminUsers: [],
        adminInvites: []
      });
      await verifyCurrentConnection();
      if (get().connectionStatus !== 'connected') {
        set({ activeWorkspaceScope: 'local' });
      }
      broadcastWindowSync({ domain: 'remote-server-refresh' });
    },

    logoutActiveServer: async () => {
      const adapter = getPlatformAdapter();
      const client = resolveRawClient();
      try {
        await client?.logout();
      } catch {
        // best-effort server revocation
      }

      if (adapter instanceof ServerPlatformAdapter) {
        adapter.setAccessToken('');
        adapter.setAuthRequired(true);
        adapter.getRemoteClient().setActiveSpaceId(null);
        set({
          connectionStatus: 'auth_required',
          currentUser: null,
          spaceUsage: null,
          activeRemoteSpaceId: null,
          teamSpaces: [],
          userSessions: [],
          adminUsers: [],
          adminInvites: []
        });
        return;
      }

      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      const active = get().getActiveProfile();
      if (api?.remoteSaveProfile && active) {
        const res = await api.remoteSaveProfile({
          id: active.id,
          name: active.name,
          url: active.url,
          token: null
        });
        set({
          profiles: res.servers,
          activeServerId: res.activeServerId,
          connectionStatus: 'auth_required',
          currentUser: null,
          spaceUsage: null,
          activeWorkspaceScope: 'local',
          activeRemoteSpaceId: null,
          teamSpaces: [],
          userSessions: [],
          adminUsers: [],
          adminInvites: []
        });
        broadcastWindowSync({ domain: 'remote-server-refresh' });
      }
    },

    changeActivePassword: async (currentPassword, newPassword) => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      await client.changePassword(currentPassword, newPassword);
    },

    updateMyProfile: async (displayName) => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      const user = await client.updateProfile(displayName);
      set({ currentUser: user });
      broadcastWindowSync({ domain: 'remote-server-refresh' });
    },

    beginMyTotpSetup: async () => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      return client.beginTotpSetup();
    },

    enableMyTotp: async (code) => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      const res = await client.enableTotp(code);
      set({ currentUser: res.user });
      broadcastWindowSync({ domain: 'remote-server-refresh' });
      return res.recoveryCodes;
    },

    disableMyTotp: async (currentPassword, code) => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      const user = await client.disableTotp({ currentPassword, code });
      set({ currentUser: user });
      broadcastWindowSync({ domain: 'remote-server-refresh' });
    },

    refreshMySessions: async () => {
      const client = get().getConnectedClient();
      if (!client) return;
      set({ sessionsLoading: true });
      try {
        const sessions = await client.listMySessions();
        set({ userSessions: sessions });
      } finally {
        set({ sessionsLoading: false });
      }
    },

    revokeMySession: async (sessionId) => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      await client.revokeMySession(sessionId);
      await get().refreshMySessions();
    },

    revokeOtherMySessions: async () => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      const count = await client.revokeOtherSessions();
      await get().refreshMySessions();
      return count;
    },

    webSetupAdmin: async (input) => {
      const adapter = getPlatformAdapter();
      if (!(adapter instanceof ServerPlatformAdapter)) {
        return { ok: false, error: '当前非自部署 Web 环境' };
      }
      try {
        const session = await adapter.getRemoteClient().setupAdmin({
          ...input,
          deviceName: 'MindFlowy Web'
        });
        adapter.setAccessToken(session.token);
        adapter.updateHealthInfo({
          authMode: 'multi-user',
          authRequired: false,
          setupRequired: false,
          registrationEnabled: adapter.isRegistrationEnabled()
        });
        await verifyCurrentConnection();
        await get().syncThemesAsset();
        await get().refreshUserTemplates();
        return { ok: true, migratedLegacyFiles: session.migratedLegacyFiles };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    webLogin: async (input) => {
      const adapter = getPlatformAdapter();
      if (!(adapter instanceof ServerPlatformAdapter)) {
        return { ok: false, error: '当前非自部署 Web 环境' };
      }
      try {
        const result = await adapter.getRemoteClient().login({
          ...input,
          deviceName: 'MindFlowy Web'
        });
        if (isTwoFactorChallenge(result)) {
          set({
            pendingWebTwoFactor: {
              challengeToken: result.challengeToken,
              username: result.user.username,
              displayName: result.user.displayName
            }
          });
          return {
            ok: false,
            requires2FA: true,
            challengeToken: result.challengeToken
          };
        }
        set({ pendingWebTwoFactor: null });
        adapter.setAccessToken(result.token);
        adapter.setAuthRequired(false);
        await verifyCurrentConnection();
        await get().syncThemesAsset();
        await get().refreshUserTemplates();
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    webCompleteTwoFactor: async (challengeToken, code) => {
      const adapter = getPlatformAdapter();
      if (!(adapter instanceof ServerPlatformAdapter)) {
        return { ok: false, error: '当前非自部署 Web 环境' };
      }
      try {
        const session = await adapter.getRemoteClient().completeTwoFactorLogin({
          challengeToken,
          code,
          deviceName: 'MindFlowy Web'
        });
        set({ pendingWebTwoFactor: null });
        adapter.setAccessToken(session.token);
        adapter.setAuthRequired(false);
        await verifyCurrentConnection();
        await get().syncThemesAsset();
        await get().refreshUserTemplates();
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    webCompleteSsoTicket: async (ticket) => {
      const adapter = getPlatformAdapter();
      if (!(adapter instanceof ServerPlatformAdapter)) {
        return { ok: false, error: '当前非自部署 Web 环境' };
      }
      try {
        const result = await adapter.getRemoteClient().exchangeSsoTicket({
          ticket,
          deviceName: 'MindFlowy Web (SSO)'
        });
        if (isTwoFactorChallenge(result)) {
          set({
            pendingWebTwoFactor: {
              challengeToken: result.challengeToken,
              username: result.user.username,
              displayName: result.user.displayName
            }
          });
          return {
            ok: false,
            requires2FA: true,
            challengeToken: result.challengeToken
          };
        }
        set({ pendingWebTwoFactor: null });
        adapter.setAccessToken(result.token);
        adapter.setAuthRequired(false);
        await verifyCurrentConnection();
        await get().syncThemesAsset();
        await get().refreshUserTemplates();
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    clearPendingWebTwoFactor: () => set({ pendingWebTwoFactor: null }),

    webRegister: async (input) => {
      const adapter = getPlatformAdapter();
      if (!(adapter instanceof ServerPlatformAdapter)) {
        return { ok: false, error: '当前非自部署 Web 环境' };
      }
      try {
        const session = await adapter.getRemoteClient().register({
          ...input,
          deviceName: 'MindFlowy Web'
        });
        adapter.setAccessToken(session.token);
        adapter.setAuthRequired(false);
        await verifyCurrentConnection();
        await get().syncThemesAsset();
        await get().refreshUserTemplates();
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    webUnlockWithToken: async (token) => {
      const adapter = getPlatformAdapter();
      if (!(adapter instanceof ServerPlatformAdapter)) return false;
      const ok = await adapter.verifyServerAuth(token);
      if (ok) {
        await verifyCurrentConnection();
        await get().syncThemesAsset();
        await get().refreshUserTemplates();
      }
      return ok;
    },

    refreshAdminUsers: async () => {
      const client = get().getConnectedClient();
      if (!client || get().currentUser?.role !== 'admin') return;
      set({ adminLoading: true });
      try {
        const users = await client.listAdminUsers();
        set({ adminUsers: users });
      } finally {
        set({ adminLoading: false });
      }
    },

    createAdminUser: async (input) => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      await client.createAdminUser(input);
      await get().refreshAdminUsers();
    },

    updateAdminUser: async (userId, patch) => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      await client.updateAdminUser(userId, patch);
      await get().refreshAdminUsers();
    },

    deleteAdminUser: async (userId, purgeSpace = false) => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      await client.deleteAdminUser(userId, purgeSpace);
      await get().refreshAdminUsers();
    },

    refreshAdminInvites: async () => {
      const client = get().getConnectedClient();
      if (!client || get().currentUser?.role !== 'admin') return;
      set({ invitesLoading: true });
      try {
        const invites = await client.listAdminInvites();
        set({ adminInvites: invites });
      } finally {
        set({ invitesLoading: false });
      }
    },

    createAdminInvite: async (input) => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      const invite = await client.createAdminInvite(input);
      await get().refreshAdminInvites();
      return invite;
    },

    revokeAdminInvite: async (inviteId) => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      await client.revokeAdminInvite(inviteId);
      await get().refreshAdminInvites();
    },

    refreshAdminOidc: async () => {
      const client = get().getConnectedClient();
      if (!client || get().currentUser?.role !== 'admin') return;
      set({ oidcLoading: true });
      try {
        const cfg = await client.getAdminOidcConfig();
        set({ adminOidcConfig: cfg });
      } finally {
        set({ oidcLoading: false });
      }
    },

    saveAdminOidc: async (patch) => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      const cfg = await client.saveAdminOidcConfig(patch);
      set({ adminOidcConfig: cfg });
      await verifyCurrentConnection();
      return cfg;
    },

    refreshAdminAuditLogs: async (filters) => {
      const client = get().getConnectedClient();
      if (!client || get().currentUser?.role !== 'admin') return;
      set({ auditLoading: true });
      try {
        const res = await client.queryAdminAuditLogs(filters);
        set({ adminAuditLogs: res.entries, auditTotal: res.total });
      } finally {
        set({ auditLoading: false });
      }
    },

    refreshTeamSpaces: async () => {
      const client = get().getConnectedClient();
      if (!client || get().serverHealth?.authMode !== 'multi-user') {
        set({ teamSpaces: [] });
        return;
      }
      set({ teamSpacesLoading: true });
      try {
        const spaces = await client.listTeamSpaces();
        const activeId = get().activeRemoteSpaceId;
        const stillExists = !activeId || spaces.some((s) => s.id === activeId);
        if (!stillExists) {
          client.setActiveSpaceId(null);
        }
        set({
          teamSpaces: spaces,
          ...(stillExists ? {} : { activeRemoteSpaceId: null })
        });
      } finally {
        set({ teamSpacesLoading: false });
      }
    },

    createTeamSpace: async (input) => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      const space = await client.createTeamSpace(input);
      await get().refreshTeamSpaces();
      broadcastWindowSync({ domain: 'remote-server-refresh' });
      return space;
    },

    updateTeamSpace: async (spaceId, patch) => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      const space = await client.updateTeamSpace(spaceId, patch);
      await get().refreshTeamSpaces();
      broadcastWindowSync({ domain: 'remote-server-refresh' });
      return space;
    },

    deleteTeamSpace: async (spaceId) => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      await client.deleteTeamSpace(spaceId);
      if (get().activeRemoteSpaceId === spaceId) {
        get().setActiveRemoteSpaceId(null);
      }
      await get().refreshTeamSpaces();
      broadcastWindowSync({ domain: 'remote-server-refresh' });
    },

    addTeamSpaceMember: async (spaceId, input) => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      const space = await client.addTeamSpaceMember(spaceId, input);
      await get().refreshTeamSpaces();
      return space;
    },

    updateTeamSpaceMemberRole: async (spaceId, userId, role) => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      const space = await client.updateTeamSpaceMemberRole(spaceId, userId, role);
      await get().refreshTeamSpaces();
      return space;
    },

    removeTeamSpaceMember: async (spaceId, userId) => {
      const client = get().getConnectedClient();
      if (!client) throw new Error('尚未连接到自部署服务器');
      const space = await client.removeTeamSpaceMember(spaceId, userId);
      const isSelf = userId === get().currentUser?.id;
      if (isSelf && get().activeRemoteSpaceId === spaceId) {
        get().setActiveRemoteSpaceId(null);
      }
      await get().refreshTeamSpaces();
      return space;
    },

    listUserDirectory: async (query) => {
      const client = get().getConnectedClient();
      if (!client) return [];
      return client.listUserDirectory(query);
    },

    updateAssetPolicy: async (category, policy) => {
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      if (api?.storagePolicyUpdate) {
        const next = await api.storagePolicyUpdate({ [category]: { policy } });
        set({
          storageConfig: next.config,
          effectiveDirs: next.effectiveDirs,
          safeStorageAvailable: next.safeStorageAvailable
        });
      } else {
        set((s) => ({
          storageConfig: {
            rules: {
              ...s.storageConfig.rules,
              [category]: { ...s.storageConfig.rules[category], policy }
            }
          }
        }));
      }

      if (category === 'mindmaps' && policy === 'remote-only' && get().isRemoteConnected()) {
        set({ activeWorkspaceScope: 'remote' });
      } else if (category === 'mindmaps' && policy === 'local-only') {
        set({ activeWorkspaceScope: 'local' });
      }

      broadcastWindowSync({ domain: 'storage-policy-refresh' });
      await get().syncAssetCategory(category);
    },

    chooseAssetLocalDir: async (category) => {
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      if (!api?.storagePolicyChooseDir) return false;
      const next = await api.storagePolicyChooseDir(category);
      if (!next) return false;
      set({
        storageConfig: next.config,
        effectiveDirs: next.effectiveDirs,
        safeStorageAvailable: next.safeStorageAvailable
      });
      broadcastWindowSync({ domain: 'storage-policy-refresh' });
      if (category === 'mindmaps') {
        broadcastWindowSync({ domain: 'workspace-refresh' });
      } else {
        await get().syncAssetCategory(category);
      }
      return true;
    },

    resetAssetLocalDir: async (category) => {
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      if (!api?.storagePolicyUpdate) return;
      const next = await api.storagePolicyUpdate({ [category]: { localDir: '' } });
      set({
        storageConfig: next.config,
        effectiveDirs: next.effectiveDirs,
        safeStorageAvailable: next.safeStorageAvailable
      });
      broadcastWindowSync({ domain: 'storage-policy-refresh' });
    },

    openAssetLocalDir: async (category) => {
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      await api?.storagePolicyOpenDir?.(category);
    },

    // Asset 1: Markers
    syncMarkersAsset: async (currentGroups) => {
      const policy = get().getAssetPolicy('markers');
      const client = get().getConnectedClient();
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;

      const parseGroups = (raw: string | null): CustomMarkerGroup[] => {
        if (!raw) return [];
        try {
          const parsed = JSON.parse(raw) as CustomMarkerGroup[];
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      };

      let localGroups: CustomMarkerGroup[] = [];
      if (policy !== 'remote-only') {
        const rawLocal = api?.storagePolicyReadJson
          ? await api.storagePolicyReadJson('markers')
          : await getPlatformAdapter().loadCustomMarkers();
        localGroups = parseGroups(rawLocal);
      }

      let remoteGroups: CustomMarkerGroup[] = [];
      if (client && policy !== 'local-only') {
        try {
          remoteGroups = parseGroups(await client.getMarkers());
        } catch {
          // keep local if remote fails
        }
      }

      if (policy === 'remote-only' && client) {
        set((s) => ({ lastSyncAt: { ...s.lastSyncAt, markers: new Date().toISOString() } }));
        return remoteGroups.length > 0 ? remoteGroups : null;
      }

      if (policy === 'sync' && client) {
        const merged = mergeMarkerGroups(
          localGroups.length > 0 ? localGroups : currentGroups,
          remoteGroups
        );
        const serialized = JSON.stringify(merged, null, 2);
        if (api?.storagePolicyWriteJson) {
          await api.storagePolicyWriteJson('markers', serialized).catch(() => {});
        }
        await client.putMarkers(serialized).catch(() => {});
        set((s) => ({ lastSyncAt: { ...s.lastSyncAt, markers: new Date().toISOString() } }));
        return merged.length > 0 ? merged : null;
      }

      return localGroups.length > 0 ? localGroups : null;
    },

    persistMarkersAsset: async (groups) => {
      const policy = get().getAssetPolicy('markers');
      const client = get().getConnectedClient();
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      const serialized = JSON.stringify(groups, null, 2);

      if (policy !== 'remote-only') {
        if (api?.storagePolicyWriteJson) {
          await api.storagePolicyWriteJson('markers', serialized);
        } else {
          await getPlatformAdapter().saveCustomMarkers(serialized);
        }
      }
      if (client && policy !== 'local-only') {
        await client.putMarkers(serialized).catch(() => {});
        set((s) => ({ lastSyncAt: { ...s.lastSyncAt, markers: new Date().toISOString() } }));
      }
    },

    // Asset 2: Themes
    syncThemesAsset: async () => {
      const policy = get().getAssetPolicy('themes');
      const client = get().getConnectedClient();
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;

      const parseThemes = (raw: string | null): ThemeConfig[] => {
        if (!raw) return [];
        try {
          const parsed = JSON.parse(raw) as ThemeConfig[];
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      };

      let localThemes = getUserThemes();
      if (policy !== 'remote-only' && api?.storagePolicyReadJson) {
        const fromDisk = parseThemes(await api.storagePolicyReadJson('themes'));
        if (fromDisk.length > 0) {
          localThemes = mergeUserThemeLists(fromDisk, localThemes);
        }
      }

      let remoteThemes: ThemeConfig[] = [];
      if (client && policy !== 'local-only') {
        try {
          remoteThemes = parseThemes(await client.getThemes());
        } catch {
          // ignore
        }
      }

      let finalThemes = localThemes;
      if (policy === 'remote-only' && client) {
        finalThemes = remoteThemes;
      } else if (policy === 'sync' && client) {
        finalThemes = mergeUserThemeLists(localThemes, remoteThemes);
        const serialized = JSON.stringify(finalThemes, null, 2);
        if (api?.storagePolicyWriteJson) {
          await api.storagePolicyWriteJson('themes', serialized).catch(() => {});
        }
        await client.putThemes(serialized).catch(() => {});
        set((s) => ({ lastSyncAt: { ...s.lastSyncAt, themes: new Date().toISOString() } }));
      } else if (policy === 'local-only' && api?.storagePolicyWriteJson && finalThemes.length > 0) {
        await api.storagePolicyWriteJson('themes', JSON.stringify(finalThemes, null, 2)).catch(() => {});
      }

      replaceUserThemes(finalThemes);
      return finalThemes;
    },

    persistThemesAsset: async (themes) => {
      replaceUserThemes(themes);
      const policy = get().getAssetPolicy('themes');
      const client = get().getConnectedClient();
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      const serialized = JSON.stringify(themes, null, 2);

      if (policy !== 'remote-only' && api?.storagePolicyWriteJson) {
        await api.storagePolicyWriteJson('themes', serialized).catch(() => {});
      }
      if (client && policy !== 'local-only') {
        await client.putThemes(serialized).catch(() => {});
        set((s) => ({ lastSyncAt: { ...s.lastSyncAt, themes: new Date().toISOString() } }));
      }
    },

    // Asset 3: Custom Templates
    refreshUserTemplates: async () => {
      const policy = get().getAssetPolicy('templates');
      const client = get().getConnectedClient();
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;

      const localList =
        policy !== 'remote-only' && api?.storagePolicyListTemplates
          ? await api.storagePolicyListTemplates().catch(() => [])
          : [];
      const remoteList =
        client && policy !== 'local-only'
          ? await client.listTemplates().catch(() => [])
          : [];

      const byName = new Map<string, UnifiedUserTemplate>();

      if (policy === 'sync' && client && api?.storagePolicyReadTemplate && api.storagePolicyWriteTemplate) {
        const localMap = new Map(localList.map((t) => [t.name, t]));
        const remoteMap = new Map(remoteList.map((t) => [t.name, t]));

        // Upload local-only templates to remote
        for (const [name, meta] of localMap.entries()) {
          if (!remoteMap.has(name)) {
            const xml = await api.storagePolicyReadTemplate(name).catch(() => null);
            if (xml) {
              const uploaded = await client.putTemplate(name, xml).catch(() => null);
              if (uploaded) remoteMap.set(name, uploaded);
            }
          }
          byName.set(name, { ...meta, source: remoteMap.has(name) ? 'synced' : 'local' });
        }

        // Download remote-only templates to user-chosen local dir
        for (const [name, meta] of remoteMap.entries()) {
          if (!localMap.has(name)) {
            const xml = await client.readTemplate(name).catch(() => '');
            if (xml) {
              await api.storagePolicyWriteTemplate(name, xml).catch(() => {});
            }
          }
          byName.set(name, {
            name: meta.name,
            title: meta.title,
            size: meta.size,
            updatedAt: meta.updatedAt,
            source: 'synced'
          });
        }
        set((s) => ({ lastSyncAt: { ...s.lastSyncAt, templates: new Date().toISOString() } }));
      } else {
        for (const t of localList) {
          byName.set(t.name, { ...t, source: 'local' });
        }
        for (const t of remoteList) {
          byName.set(t.name, {
            name: t.name,
            title: t.title,
            size: t.size,
            updatedAt: t.updatedAt,
            source: byName.has(t.name) ? 'synced' : 'remote'
          });
        }
      }

      const list = Array.from(byName.values()).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt)
      );
      set({ userTemplates: list });
      return list;
    },

    saveUserTemplate: async (title, xmlContent) => {
      const cleanTitle = title.trim().replace(/[/\\:*?"<>|]/g, '_') || '自定义模板';
      const fileName = cleanTitle.toLowerCase().endsWith('.mm') ? cleanTitle : `${cleanTitle}.mm`;
      const policy = get().getAssetPolicy('templates');
      const client = get().getConnectedClient();
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;

      let wroteAny = false;
      if (policy !== 'remote-only' && api?.storagePolicyWriteTemplate) {
        await api.storagePolicyWriteTemplate(fileName, xmlContent);
        wroteAny = true;
      }
      if (client && policy !== 'local-only') {
        await client.putTemplate(fileName, xmlContent);
        wroteAny = true;
      }
      if (wroteAny) {
        await get().refreshUserTemplates();
      }
      return wroteAny;
    },

    readUserTemplateXml: async (name) => {
      const policy = get().getAssetPolicy('templates');
      const client = get().getConnectedClient();
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;

      if (policy !== 'remote-only' && api?.storagePolicyReadTemplate) {
        const local = await api.storagePolicyReadTemplate(name).catch(() => null);
        if (local) return local;
      }
      if (client && policy !== 'local-only') {
        return client.readTemplate(name).catch(() => null);
      }
      return null;
    },

    deleteUserTemplate: async (name) => {
      const policy = get().getAssetPolicy('templates');
      const client = get().getConnectedClient();
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;

      if (policy !== 'remote-only' && api?.storagePolicyDeleteTemplate) {
        await api.storagePolicyDeleteTemplate(name).catch(() => {});
      }
      if (client && policy !== 'local-only') {
        await client.deleteTemplate(name).catch(() => {});
      }
      await get().refreshUserTemplates();
    },

    // Asset 4: Version History Snapshots
    loadSyncedSnapshots: async (fallbackLocal) => {
      const policy = get().getAssetPolicy('history');
      const client = get().getConnectedClient();
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;

      let localList: VersionSnapshot[] = fallbackLocal;
      if (policy !== 'remote-only' && api?.storagePolicyListSnapshots) {
        const fromDisk = await api.storagePolicyListSnapshots().catch(() => []);
        if (fromDisk.length > 0) {
          localList = mergeSnapshots(fromDisk, fallbackLocal);
        }
      }

      let remoteList: VersionSnapshot[] = [];
      if (client && policy !== 'local-only') {
        try {
          const metas = await client.listSnapshots();
          const fetched = await Promise.all(
            metas.slice(0, 25).map((m) => client.readSnapshot(m.id).catch(() => null))
          );
          remoteList = fetched.filter((x): x is VersionSnapshot => Boolean(x));
        } catch {
          // ignore
        }
      }

      if (policy === 'remote-only' && client) {
        set((s) => ({ lastSyncAt: { ...s.lastSyncAt, history: new Date().toISOString() } }));
        return remoteList;
      }
      if (policy === 'sync' && client) {
        const merged = mergeSnapshots(localList, remoteList);
        if (api?.storagePolicySaveSnapshot) {
          const localIds = new Set(localList.map((x) => x.id));
          for (const snap of remoteList) {
            if (!localIds.has(snap.id)) {
              await api.storagePolicySaveSnapshot(snap).catch(() => {});
            }
          }
        }
        const remoteIds = new Set(remoteList.map((x) => x.id));
        for (const snap of localList.slice(0, 15)) {
          if (!remoteIds.has(snap.id)) {
            await client.createSnapshot(snap).catch(() => {});
          }
        }
        set((s) => ({ lastSyncAt: { ...s.lastSyncAt, history: new Date().toISOString() } }));
        return merged;
      }
      return localList;
    },

    persistSnapshotAsset: async (snap) => {
      const policy = get().getAssetPolicy('history');
      const client = get().getConnectedClient();
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;

      if (policy !== 'remote-only' && api?.storagePolicySaveSnapshot) {
        await api.storagePolicySaveSnapshot(snap).catch(() => {});
      }
      if (client && policy !== 'local-only') {
        await client.createSnapshot(snap).catch(() => {});
        set((s) => ({ lastSyncAt: { ...s.lastSyncAt, history: new Date().toISOString() } }));
      }
    },

    deleteSnapshotAsset: async (id) => {
      const policy = get().getAssetPolicy('history');
      const client = get().getConnectedClient();
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;

      if (policy !== 'remote-only' && api?.storagePolicyDeleteSnapshot) {
        await api.storagePolicyDeleteSnapshot(id).catch(() => {});
      }
      if (client && policy !== 'local-only') {
        await client.deleteSnapshot(id).catch(() => {});
      }
    },

    clearSnapshotAssets: async () => {
      const policy = get().getAssetPolicy('history');
      const client = get().getConnectedClient();
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;

      if (policy !== 'remote-only' && api?.storagePolicyClearSnapshots) {
        await api.storagePolicyClearSnapshots().catch(() => {});
      }
      if (client && policy !== 'local-only') {
        const metas = await client.listSnapshots().catch(() => []);
        for (const m of metas) {
          await client.deleteSnapshot(m.id).catch(() => {});
        }
      }
    },

    syncAssetCategory: async (category) => {
      set((s) => ({ syncingAssets: { ...s.syncingAssets, [category]: true } }));
      try {
        if (category === 'themes') {
          await get().syncThemesAsset();
        } else if (category === 'templates') {
          await get().refreshUserTemplates();
        } else if (category === 'markers') {
          broadcastWindowSync({ domain: 'markers-reload' });
        } else if (category === 'mindmaps') {
          if (get().getAssetPolicy('mindmaps') === 'sync' && get().isRemoteConnected()) {
            await get().runMindmapsBidirectionalSync();
          }
          broadcastWindowSync({ domain: 'workspace-refresh' });
        } else if (category === 'history') {
          broadcastWindowSync({ domain: 'workspace-refresh' });
        }
      } finally {
        set((s) => ({ syncingAssets: { ...s.syncingAssets, [category]: false } }));
      }
    },

    syncAllEnabledAssets: async () => {
      const categories: AssetCategory[] = ['mindmaps', 'markers', 'themes', 'templates', 'history'];
      for (const cat of categories) {
        const p = get().getAssetPolicy(cat);
        if (p === 'sync' || p === 'remote-only') {
          await get().syncAssetCategory(cat);
        }
      }
    },

    runMindmapsBidirectionalSync: async () => {
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      const { activeServerId, connectionStatus } = get();
      if (!api?.syncRunMindmaps || !activeServerId || connectionStatus !== 'connected') {
        return null;
      }
      const client = get().getConnectedClient();
      set({ mindmapSyncing: true });
      try {
        const summary = await api.syncRunMindmaps(activeServerId, client?.clientId);
        if (!summary.skipped) {
          set((s) => ({
            lastMindmapSync: summary,
            lastSyncAt: { ...s.lastSyncAt, mindmaps: summary.syncedAt }
          }));
          broadcastWindowSync({ domain: 'workspace-refresh' });
        }
        return summary;
      } finally {
        set({ mindmapSyncing: false });
      }
    },

    startLiveSyncSubscription: () => {
      const client = get().getConnectedClient();
      if (!client) return;

      const adapter = getPlatformAdapter();
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      const activeSpaceId = get().activeRemoteSpaceId;

      if (adapter.kind === 'electron' && api?.remoteEventsStart && client.serverId) {
        void api.remoteEventsStart(client.serverId, client.clientId, activeSpaceId);
        return;
      }

      if (adapter instanceof ServerPlatformAdapter) {
        const nextKey = `${client.clientId}:${activeSpaceId || ''}`;
        if (webSseRunning && webSseActiveKey === nextKey) return;
        if (webSseRunning) {
          get().stopLiveSyncSubscription();
        }
        webSseRunning = true;
        webSseActiveKey = nextKey;

        const connectWebSse = async (retryDelayMs = 2000) => {
          if (!webSseRunning || webSseActiveKey !== nextKey || get().connectionStatus !== 'connected') {
            if (webSseActiveKey === nextKey) webSseRunning = false;
            return;
          }
          const controller = new AbortController();
          webSseAbortController = controller;
          try {
            const token = adapter.getAccessToken();
            const qs = new URLSearchParams({ clientId: client.clientId });
            if (activeSpaceId) qs.set('spaceId', activeSpaceId);
            const res = await fetch(`/api/events?${qs.toString()}`, {
              method: 'GET',
              headers: {
                Accept: 'text/event-stream',
                'X-MindFlowy-Client-Id': client.clientId,
                ...(activeSpaceId ? { 'X-MindFlowy-Space-Id': activeSpaceId } : {}),
                ...(token ? { Authorization: `Bearer ${token}` } : {})
              },
              signal: controller.signal
            });
            if (!res.ok || !res.body) {
              if (res.status === 401 || res.status === 403) {
                webSseRunning = false;
                set({ sseConnected: false });
                return;
              }
              throw new Error(`SSE HTTP ${res.status}`);
            }

            retryDelayMs = 2000;
            const reader = res.body.getReader();
            const decoder = new TextDecoder('utf-8');
            let buffer = '';

            while (webSseRunning && webSseActiveKey === nextKey) {
              const { value, done } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split(/\r?\n/);
              buffer = lines.pop() ?? '';

              for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith('data:')) continue;
                const payloadText = trimmed.slice(5).trim();
                if (!payloadText) continue;
                try {
                  const ev = JSON.parse(payloadText) as RemoteSyncEvent;
                  if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('mf:remote-event', { detail: ev }));
                  }
                } catch {
                  // ignore malformed event
                }
              }
            }
          } catch {
            // retry with backoff
          } finally {
            if (webSseAbortController === controller) {
              webSseAbortController = null;
            }
          }

          if (webSseRunning && webSseActiveKey === nextKey && get().connectionStatus === 'connected') {
            set({ sseConnected: false });
            const nextDelay = Math.min(20_000, retryDelayMs * 2);
            webSseReconnectTimer = setTimeout(() => {
              void connectWebSse(nextDelay);
            }, retryDelayMs);
          }
        };

        void connectWebSse(2000);
      }
    },

    stopLiveSyncSubscription: () => {
      webSseRunning = false;
      webSseActiveKey = '';
      if (webSseReconnectTimer) {
        clearTimeout(webSseReconnectTimer);
        webSseReconnectTimer = null;
      }
      if (webSseAbortController) {
        webSseAbortController.abort();
        webSseAbortController = null;
      }
      const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
      void api?.remoteEventsStop?.();
      set({ sseConnected: false, presenceByPath: {}, remoteDocUpdateNotice: null });
    },

    handleIncomingSyncEvent: (ev, callbacks) => {
      const client = get().getConnectedClient();
      const myClientId = client?.clientId;
      const activeSpaceId = get().activeRemoteSpaceId;

      if (ev.type === 'connected') {
        const grouped: Record<string, RemoteDocumentPresence[]> = {};
        for (const p of ev.presence || []) {
          if (!grouped[p.filePath]) grouped[p.filePath] = [];
          grouped[p.filePath].push(p);
        }
        set({ sseConnected: true, presenceByPath: grouped });
        return;
      }

      if (ev.type === 'presence-updated' && ev.path) {
        set((s) => ({
          presenceByPath: {
            ...s.presenceByPath,
            [ev.path!]: ev.presence || []
          }
        }));
        return;
      }

      // Ignore events triggered by this exact client instance
      if (myClientId && ev.actorClientId && ev.actorClientId === myClientId) {
        return;
      }

      if (
        ev.type === 'file-updated' ||
        ev.type === 'file-deleted' ||
        ev.type === 'file-renamed' ||
        ev.type === 'folder-created'
      ) {
        const sameSpace = (callbacks?.openDocSpaceId || null) === (activeSpaceId || null);
        if (
          ev.type === 'file-updated' &&
          ev.path &&
          sameSpace &&
          callbacks?.openDocScope === 'remote' &&
          callbacks.openDocPath === ev.path &&
          (!ev.etag || ev.etag !== callbacks.openDocEtag)
        ) {
          set({
            remoteDocUpdateNotice: {
              filePath: ev.path,
              spaceId: activeSpaceId,
              etag: ev.etag,
              timestamp: ev.timestamp
            }
          });
        }
        callbacks?.onWorkspaceChanged?.();
        return;
      }

      if (ev.type === 'asset-updated' && ev.assetCategory) {
        callbacks?.onAssetChanged?.(ev.assetCategory);
      }
    },

    dismissRemoteDocUpdateNotice: () => set({ remoteDocUpdateNotice: null }),

    sendPresenceHeartbeat: async (filePath, active, spaceId) => {
      const client = get().getConnectedClient();
      if (!client || !filePath) return;
      const adapter = getPlatformAdapter();
      const deviceName =
        adapter.kind === 'electron' ? 'MindFlowy Desktop' : 'MindFlowy Web';
      try {
        await client.heartbeatPresence({
          filePath,
          deviceName,
          active,
          spaceId: spaceId !== undefined ? spaceId : get().activeRemoteSpaceId
        });
      } catch {
        // ignore transient network errors
      }
    }
  };
});
