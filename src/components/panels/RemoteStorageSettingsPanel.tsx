import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Edit3,
  FileText,
  FolderCog,
  FolderOpen,
  KeyRound,
  Laptop,
  Loader2,
  LogIn,
  LogOut,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Ticket,
  Trash2,
  UserCheck,
  UserPlus,
  Users
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { isImeComposingKeyEvent } from '../../hooks/useKeyboardShortcuts';
import type {
  AssetCategory,
  AssetSyncPolicy,
  RemoteAdminUserItem,
  RemoteHealthInfo,
  RemoteUserPermissions
} from '../../platform/remoteServerClient';
import { useMarkerStore } from '../../store/useMarkerStore';
import { useRemoteServerStore } from '../../store/useRemoteServerStore';
import { useUIStore } from '../../store/useUIStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { FluidSegmentedControl } from '../common/FluidSegmentedControl';
import { SelectControl } from '../common/SelectControl';
import { SwitchControl } from '../common/SwitchControl';
import {
  AdminAuditLogTab,
  AdminOidcSettingsTab,
  UserTwoFactorPanel
} from './AdminSecurityPanels';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function formatShortDir(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/^\/Users\/[^/]+(?=\/|$)/, '~')
    .replace(/^\/home\/[^/]+(?=\/|$)/, '~')
    .replace(/^[A-Za-z]:\\Users\\[^\\]+(?=\\|$)/, '~');
}

const ASSET_CATEGORIES: AssetCategory[] = ['mindmaps', 'markers', 'themes', 'templates', 'history'];

export interface RemoteStorageSettingsPanelProps {
  mode?: 'account' | 'storage' | 'all';
}

export const RemoteStorageSettingsPanel: React.FC<RemoteStorageSettingsPanelProps> = ({
  mode = 'all'
}) => {
  const { t, formatDate } = useI18n();
  const platformKind = useUIStore((s) => s.platformKind);
  const accountFeaturesEnabled = useUIStore((s) => s.accountFeaturesEnabled);
  const setAccountFeaturesEnabled = useUIStore((s) => s.setAccountFeaturesEnabled);
  const openModal = useUIStore((s) => s.openModal);
  const closeModal = useUIStore((s) => s.closeModal);
  const showToast = useUIStore((s) => s.showToast);

  const profiles = useRemoteServerStore((s) => s.profiles);
  const activeServerId = useRemoteServerStore((s) => s.activeServerId);
  const connectionStatus = useRemoteServerStore((s) => s.connectionStatus);
  const connectionError = useRemoteServerStore((s) => s.connectionError);
  const latencyMs = useRemoteServerStore((s) => s.latencyMs);
  const serverHealth = useRemoteServerStore((s) => s.serverHealth);
  const currentUser = useRemoteServerStore((s) => s.currentUser);
  const spaceUsage = useRemoteServerStore((s) => s.spaceUsage);
  const safeStorageAvailable = useRemoteServerStore((s) => s.safeStorageAvailable);

  const storageConfig = useRemoteServerStore((s) => s.storageConfig);
  const effectiveDirs = useRemoteServerStore((s) => s.effectiveDirs);
  const syncingAssets = useRemoteServerStore((s) => s.syncingAssets);
  const lastMindmapSync = useRemoteServerStore((s) => s.lastMindmapSync);
  const sseConnected = useRemoteServerStore((s) => s.sseConnected);

  const userSessions = useRemoteServerStore((s) => s.userSessions);
  const sessionsLoading = useRemoteServerStore((s) => s.sessionsLoading);
  const teamSpaces = useRemoteServerStore((s) => s.teamSpaces);
  const activeRemoteSpaceId = useRemoteServerStore((s) => s.activeRemoteSpaceId);
  const adminUsers = useRemoteServerStore((s) => s.adminUsers);
  const adminLoading = useRemoteServerStore((s) => s.adminLoading);
  const adminInvites = useRemoteServerStore((s) => s.adminInvites);
  const invitesLoading = useRemoteServerStore((s) => s.invitesLoading);

  const probeServer = useRemoteServerStore((s) => s.probeServer);
  const connectDesktopServer = useRemoteServerStore((s) => s.connectDesktopServer);
  const completeDesktopTwoFactor = useRemoteServerStore((s) => s.completeDesktopTwoFactor);
  const completeDesktopSsoExchange = useRemoteServerStore((s) => s.completeDesktopSsoExchange);
  const switchActiveServer = useRemoteServerStore((s) => s.switchActiveServer);
  const deleteServerProfile = useRemoteServerStore((s) => s.deleteServerProfile);
  const logoutActiveServer = useRemoteServerStore((s) => s.logoutActiveServer);
  const changeActivePassword = useRemoteServerStore((s) => s.changeActivePassword);
  const updateMyProfile = useRemoteServerStore((s) => s.updateMyProfile);
  const refreshMySessions = useRemoteServerStore((s) => s.refreshMySessions);
  const revokeMySession = useRemoteServerStore((s) => s.revokeMySession);
  const revokeOtherMySessions = useRemoteServerStore((s) => s.revokeOtherMySessions);

  const setActiveWorkspaceScope = useRemoteServerStore((s) => s.setActiveWorkspaceScope);
  const setActiveRemoteSpaceId = useRemoteServerStore((s) => s.setActiveRemoteSpaceId);
  const refreshTeamSpaces = useRemoteServerStore((s) => s.refreshTeamSpaces);

  const refreshAdminUsers = useRemoteServerStore((s) => s.refreshAdminUsers);
  const createAdminUser = useRemoteServerStore((s) => s.createAdminUser);
  const updateAdminUser = useRemoteServerStore((s) => s.updateAdminUser);
  const deleteAdminUser = useRemoteServerStore((s) => s.deleteAdminUser);
  const refreshAdminInvites = useRemoteServerStore((s) => s.refreshAdminInvites);
  const createAdminInvite = useRemoteServerStore((s) => s.createAdminInvite);
  const revokeAdminInvite = useRemoteServerStore((s) => s.revokeAdminInvite);

  const updateAssetPolicy = useRemoteServerStore((s) => s.updateAssetPolicy);
  const chooseAssetLocalDir = useRemoteServerStore((s) => s.chooseAssetLocalDir);
  const resetAssetLocalDir = useRemoteServerStore((s) => s.resetAssetLocalDir);
  const openAssetLocalDir = useRemoteServerStore((s) => s.openAssetLocalDir);
  const syncAssetCategory = useRemoteServerStore((s) => s.syncAssetCategory);
  const syncAllEnabledAssets = useRemoteServerStore((s) => s.syncAllEnabledAssets);

  const refreshWorkspace = useWorkspaceStore((s) => s.refreshWorkspace);
  const refreshSnapshots = useWorkspaceStore((s) => s.refreshSnapshots);
  const loadMarkersFromPlatform = useMarkerStore((s) => s.loadFromPlatform);

  const isElectron = platformKind === 'electron';
  const isServerWeb = platformKind === 'server';

  // Connection form state (Electron)
  const [serverName, setServerName] = useState('');
  const [serverUrl, setServerUrl] = useState('http://localhost:3000');
  const [probing, setProbing] = useState(false);
  const [probedHealth, setProbedHealth] = useState<RemoteHealthInfo | null>(null);
  const [probedLatency, setProbedLatency] = useState<number | null>(null);
  const [probeError, setProbeError] = useState('');

  const [authAction, setAuthAction] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState('');
  const [desktop2faChallenge, setDesktop2faChallenge] = useState<{
    challengeToken: string;
    username: string;
  } | null>(null);
  const [desktop2faCode, setDesktop2faCode] = useState('');
  const [showSsoTicketInput, setShowSsoTicketInput] = useState(false);
  const [ssoTicketDraft, setSsoTicketDraft] = useState('');

  // Account inline profile / password / 2FA / sessions state
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileNameDraft, setProfileNameDraft] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [showChangePwd, setShowChangePwd] = useState(false);
  const [curPwd, setCurPwd] = useState('');
  const [nextPwd, setNextPwd] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);
  const [showTwoFactor, setShowTwoFactor] = useState(false);
  const [showSessions, setShowSessions] = useState(false);

  // Admin panel tab & state
  const [adminTab, setAdminTab] = useState<'users' | 'invites' | 'sso' | 'audit'>('users');
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newUserPwd, setNewUserPwd] = useState('');
  const [newUserRole, setNewUserRole] = useState<'member' | 'admin'>('member');
  const [newUserQuotaMb, setNewUserQuotaMb] = useState('');
  const [newUserPerms, setNewUserPerms] = useState<RemoteUserPermissions>({
    canUseAI: true,
    canShare: true,
    canCreateSpaces: true
  });
  const [adminBusy, setAdminBusy] = useState(false);
  const [resetPwdTarget, setResetPwdTarget] = useState<string | null>(null);
  const [resetPwdDraft, setResetPwdDraft] = useState('');
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editUserDisplayName, setEditUserDisplayName] = useState('');
  const [editUserRole, setEditUserRole] = useState<'member' | 'admin'>('member');
  const [editUserQuotaMb, setEditUserQuotaMb] = useState('');
  const [editUserPerms, setEditUserPerms] = useState<RemoteUserPermissions>({
    canUseAI: true,
    canShare: true,
    canCreateSpaces: true
  });
  const [purgeOnDelete, setPurgeOnDelete] = useState(false);

  // Admin invite creation state
  const [invRole, setInvRole] = useState<'member' | 'admin'>('member');
  const [invMaxUses, setInvMaxUses] = useState('1');
  const [invExpiresHours, setInvExpiresHours] = useState('168');
  const [invQuotaMb, setInvQuotaMb] = useState('');
  const [invNote, setInvNote] = useState('');
  const [invPerms, setInvPerms] = useState<RemoteUserPermissions>({
    canUseAI: true,
    canShare: true,
    canCreateSpaces: true
  });

  useEffect(() => {
    if (connectionStatus === 'connected' && serverHealth?.authMode === 'multi-user') {
      void refreshTeamSpaces();
      if (currentUser?.role === 'admin') {
        void refreshAdminUsers();
        void refreshAdminInvites();
      }
    }
  }, [
    connectionStatus,
    serverHealth?.authMode,
    currentUser?.role,
    activeServerId,
    refreshAdminUsers,
    refreshAdminInvites,
    refreshTeamSpaces
  ]);

  if (!isElectron && !isServerWeb) return null;

  const statusColor =
    connectionStatus === 'connected'
      ? 'var(--wb-success)'
      : connectionStatus === 'auth_required'
        ? '#f59e0b'
        : connectionStatus === 'error'
          ? 'var(--wb-danger)'
          : 'var(--wb-text-muted)';

  const statusLabel =
    connectionStatus === 'connected'
      ? t('remote.statusConnected')
      : connectionStatus === 'connecting'
        ? t('remote.statusConnecting')
        : connectionStatus === 'auth_required'
          ? t('remote.statusAuthRequired')
          : connectionStatus === 'error'
            ? t('remote.statusError')
            : t('remote.statusDisconnected');

  const modeLabel = (mode?: string) =>
    mode === 'multi-user'
      ? t('remote.modeMultiUser')
      : mode === 'token'
        ? t('remote.modeToken')
        : t('remote.modeNone');

  const categoryLabel = (cat: AssetCategory): string => {
    switch (cat) {
      case 'mindmaps':
        return t('storagePolicy.catMindmaps');
      case 'markers':
        return t('storagePolicy.catMarkers');
      case 'themes':
        return t('storagePolicy.catThemes');
      case 'templates':
        return t('storagePolicy.catTemplates');
      case 'history':
        return t('storagePolicy.catHistory');
    }
  };

  const handleProbe = async () => {
    setProbing(true);
    setProbeError('');
    setConnectError('');
    try {
      const res = await probeServer(serverUrl);
      if (res.ok && res.health) {
        setProbedHealth(res.health);
        setProbedLatency(res.latencyMs);
        setAuthAction('login');
      } else {
        setProbedHealth(null);
        setProbedLatency(null);
        setProbeError(res.error || t('remote.errProbeFailed'));
      }
    } finally {
      setProbing(false);
    }
  };

  const handleDesktopConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnectError('');
    let health = probedHealth;
    if (!health) {
      const res = await probeServer(serverUrl);
      if (!res.ok || !res.health) {
        setConnectError(res.error || t('remote.errConnectServer'));
        return;
      }
      health = res.health;
      setProbedHealth(health);
      setProbedLatency(res.latencyMs);
    }

    const canRegister =
      health.authMode === 'multi-user' &&
      !health.setupRequired &&
      (health.registrationEnabled || health.inviteRegistrationSupported !== false);

    const action: 'login' | 'setup' | 'register' | 'token' | 'none' =
      health.authMode === 'none'
        ? 'none'
        : health.authMode === 'token'
          ? 'token'
          : health.setupRequired
            ? 'setup'
            : authAction === 'register' && canRegister
              ? 'register'
              : 'login';

    if ((action === 'setup' || action === 'register') && password !== confirmPassword) {
      setConnectError(t('remote.passwordMismatch'));
      return;
    }

    setConnecting(true);
    try {
      const res = await connectDesktopServer({
        name: serverName.trim() || new URL(serverUrl.trim()).host,
        url: serverUrl.trim(),
        action,
        username: username.trim(),
        displayName: displayName.trim() || undefined,
        password,
        token: accessToken.trim(),
        ...(action === 'register' && inviteCodeInput.trim()
          ? { inviteCode: inviteCodeInput.trim() }
          : {})
      });

      if (!res.ok) {
        if (res.requires2FA && res.challengeToken) {
          setDesktop2faChallenge({
            challengeToken: res.challengeToken,
            username: res.username || username.trim()
          });
          setDesktop2faCode('');
          return;
        }
        setConnectError(res.error || t('remote.errConnectFailed'));
        return;
      }

      setDesktop2faChallenge(null);
      setDesktop2faCode('');
      setPassword('');
      setConfirmPassword('');
      setInviteCodeInput('');
      setAccessToken('');
      setProbedHealth(null);
      await Promise.all([
        loadMarkersFromPlatform(),
        refreshWorkspace(),
        refreshSnapshots()
      ]);
      if (res.migratedLegacyFiles && res.migratedLegacyFiles > 0) {
        showToast(t('remote.legacyMigrated', { count: res.migratedLegacyFiles }));
      } else {
        showToast(t('remote.connectedSuccess'));
      }
    } finally {
      setConnecting(false);
    }
  };

  const handleChangePassword = async () => {
    setPwdSaving(true);
    try {
      await changeActivePassword(curPwd, nextPwd);
      setCurPwd('');
      setNextPwd('');
      setShowChangePwd(false);
      showToast(t('remote.passwordUpdated'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('remote.errChangePassword'));
    } finally {
      setPwdSaving(false);
    }
  };

  const handleCreateAdminUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminBusy(true);
    try {
      const mb = Number(newUserQuotaMb);
      const quotaBytes = Number.isFinite(mb) && mb > 0 ? Math.round(mb * 1024 * 1024) : null;
      await createAdminUser({
        username: newUsername.trim(),
        displayName: newDisplayName.trim() || undefined,
        password: newUserPwd,
        role: newUserRole,
        permissions: newUserPerms,
        quotaBytes
      });
      showToast(t('remote.adminUserCreated', { username: newUsername.trim() }));
      setNewUsername('');
      setNewDisplayName('');
      setNewUserPwd('');
      setNewUserRole('member');
      setNewUserQuotaMb('');
      setNewUserPerms({ canUseAI: true, canShare: true, canCreateSpaces: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('remote.errCreateAccount'));
    } finally {
      setAdminBusy(false);
    }
  };

  const openEditAdminUser = (u: RemoteAdminUserItem) => {
    if (editingUserId === u.id) {
      setEditingUserId(null);
      return;
    }
    setEditingUserId(u.id);
    setResetPwdTarget(null);
    setEditUserDisplayName(u.displayName);
    setEditUserRole(u.role);
    setEditUserQuotaMb(
      u.quotaBytes && u.quotaBytes > 0 ? String(Math.round(u.quotaBytes / (1024 * 1024))) : ''
    );
    setEditUserPerms({
      canUseAI: u.permissions?.canUseAI !== false,
      canShare: u.permissions?.canShare !== false,
      canCreateSpaces: u.permissions?.canCreateSpaces !== false
    });
  };

  const handleSaveAdminUserEdit = async (u: RemoteAdminUserItem) => {
    setAdminBusy(true);
    try {
      const mb = Number(editUserQuotaMb);
      const quotaBytes =
        editUserQuotaMb.trim() === '' || !Number.isFinite(mb) || mb <= 0
          ? null
          : Math.round(mb * 1024 * 1024);
      await updateAdminUser(u.id, {
        displayName: editUserDisplayName.trim() || u.username,
        role: editUserRole,
        quotaBytes,
        permissions: editUserPerms
      });
      setEditingUserId(null);
      showToast(t('identity.userUpdatedToast', { username: u.username }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('remote.errUpdateFailed'));
    } finally {
      setAdminBusy(false);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminBusy(true);
    try {
      const maxUses = Math.max(1, parseInt(invMaxUses, 10) || 1);
      const expiresInHours = Math.max(0, parseInt(invExpiresHours, 10) || 0);
      const mb = Number(invQuotaMb);
      const quotaBytes = Number.isFinite(mb) && mb > 0 ? Math.round(mb * 1024 * 1024) : null;
      const created = await createAdminInvite({
        role: invRole,
        maxUses,
        ...(expiresInHours > 0 ? { expiresInHours } : {}),
        quotaBytes,
        permissions: invPerms,
        note: invNote.trim() || undefined
      });
      void navigator.clipboard?.writeText(created.code);
      setInvNote('');
      showToast(t('identity.inviteCreatedCopied', { code: created.code }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('remote.errCreateInvite'));
    } finally {
      setAdminBusy(false);
    }
  };

  const showAccountCards = mode === 'account' || mode === 'all';
  const showStorageCard = mode === 'storage' || mode === 'all';
  const desktopAccountDisabled = isElectron && !accountFeaturesEnabled;
  const serverWebNoAccount = isServerWeb && serverHealth?.authMode === 'none';
  const activeProfile = profiles.find((p) => p.id === activeServerId);
  const effectiveServerOrigin = isServerWeb
    ? typeof window !== 'undefined'
      ? window.location.origin
      : ''
    : (activeProfile?.url || serverUrl || '').replace(/\/+$/, '');

  return (
    <>
      {/* Desktop Optional Account & Cloud Master Switch */}
      {showAccountCards && isElectron && (
        <div className="wb-card rounded-card p-4 flex flex-col gap-2.5 overflow-hidden">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <h4 className="text-[14px] font-semibold flex items-center gap-2">
                <UserCheck size={15} style={{ color: 'var(--wb-accent)' }} />
                <span>{t('accountToggle.title')}</span>
              </h4>
              <p className="text-[12px] mt-0.5" style={{ color: 'var(--wb-text-muted)' }}>
                {t('accountToggle.desc')}
              </p>
            </div>
            <SwitchControl
              checked={accountFeaturesEnabled}
              onChange={(next) => {
                setAccountFeaturesEnabled(next);
                if (!next) {
                  setActiveWorkspaceScope('local');
                  void refreshWorkspace();
                } else {
                  void refreshWorkspace();
                }
              }}
              ariaLabel={t('accountToggle.title')}
            />
          </div>
          {!accountFeaturesEnabled && (
            <div
              className="px-3 py-2 rounded-ctl text-[12px] border"
              style={{
                borderColor: 'var(--wb-border)',
                background: 'var(--wb-well)',
                color: 'var(--wb-text-secondary)'
              }}
            >
              {t('accountToggle.localOnlyHint')}
            </div>
          )}
        </div>
      )}

      {/* Self-Hosted Web No-Account Single-User Mode Notice */}
      {showAccountCards && serverWebNoAccount && (
        <div className="wb-card rounded-card p-4 flex flex-col gap-2 overflow-hidden">
          <h4 className="text-[14px] font-semibold flex items-center gap-2">
            <UserCheck size={15} style={{ color: 'var(--wb-text-secondary)' }} />
            <span>{t('accountToggle.serverNoAccountTitle')}</span>
          </h4>
          <p className="text-[12px]" style={{ color: 'var(--wb-text-muted)' }}>
            {t('accountToggle.serverNoAccountDesc')}
          </p>
        </div>
      )}

      {/* Card 1: Self-Hosted Connection & Account */}
      {showAccountCards && !desktopAccountDisabled && !serverWebNoAccount && (
      <div className="wb-card rounded-card p-4 flex flex-col gap-3.5 overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h4 className="text-[14px] font-semibold flex items-center gap-2">
              <Cloud size={15} style={{ color: 'var(--wb-accent)' }} />
              <span>{t('remote.sectionTitle')}</span>
            </h4>
            <p className="text-[12px] mt-0.5" style={{ color: 'var(--wb-text-muted)' }}>
              {t('remote.sectionDesc')}
            </p>
          </div>

          <span
            className="text-[11.5px] font-medium px-2 py-0.5 rounded-chip border flex items-center gap-1.5 shrink-0"
            style={{
              borderColor: 'var(--wb-border)',
              background: 'var(--wb-well)',
              color: statusColor
            }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ background: statusColor }}
            />
            <span>{statusLabel}</span>
            {connectionStatus === 'connected' && sseConnected && (
              <span className="text-[10.5px] opacity-85">· {t('liveSync.sseBadge')}</span>
            )}
            {connectionStatus === 'connected' && latencyMs !== null && (
              <span className="font-mono opacity-80">· {latencyMs}ms</span>
            )}
          </span>
        </div>

        {/* Logged-in User Account Summary */}
        {connectionStatus === 'connected' && (
          <div
            className="p-3 rounded-card border space-y-2.5"
            style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  {editingProfile && currentUser ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        autoFocus
                        value={profileNameDraft}
                        onChange={(e) => setProfileNameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (isImeComposingKeyEvent(e)) return;
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            e.stopPropagation();
                            setEditingProfile(false);
                          }
                        }}
                        className="wb-input h-7 px-2 text-[12px] w-40"
                      />
                      <button
                        type="button"
                        disabled={profileSaving || !profileNameDraft.trim()}
                        onClick={async () => {
                          setProfileSaving(true);
                          try {
                            await updateMyProfile(profileNameDraft.trim());
                            setEditingProfile(false);
                            showToast(t('identity.profileUpdated'));
                          } catch (err) {
                            showToast(err instanceof Error ? err.message : t('remote.errSaveFailed'));
                          } finally {
                            setProfileSaving(false);
                          }
                        }}
                        className="wb-primary-btn h-7 px-2 rounded-ctl text-[11.5px] flex items-center gap-1 disabled:opacity-50"
                      >
                        <Check size={12} />
                        <span>{t('common.save')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingProfile(false)}
                        className="wb-secondary-btn h-7 px-2 rounded-ctl text-[11.5px]"
                      >
                        {t('common.cancel')}
                      </button>
                    </div>
                  ) : (
                    <>
                      <span className="text-[13px] font-semibold">
                        {currentUser
                          ? `${currentUser.displayName} (@${currentUser.username})`
                          : modeLabel(serverHealth?.authMode)}
                      </span>
                      {currentUser && (
                        <button
                          type="button"
                          onClick={() => {
                            setProfileNameDraft(currentUser.displayName);
                            setEditingProfile(true);
                          }}
                          className="wb-btn w-5 h-5 rounded-chip flex items-center justify-center opacity-70 hover:opacity-100"
                          title={t('identity.editDisplayName')}
                        >
                          <Edit3 size={11} />
                        </button>
                      )}
                    </>
                  )}
                  {currentUser && (
                    <>
                      <span
                        className="text-[10.5px] px-1.5 py-[1px] rounded-chip font-medium"
                        style={{
                          background: 'var(--wb-accent-soft)',
                          color: 'var(--wb-accent)'
                        }}
                      >
                        {currentUser.role === 'admin'
                          ? t('remote.roleAdmin')
                          : t('remote.roleMember')}
                      </span>
                      {currentUser.totpEnabled && (
                        <span
                          className="text-[10px] px-1.5 py-[1px] rounded-chip font-medium"
                          style={{
                            background: 'rgba(16, 185, 129, 0.14)',
                            color: 'var(--wb-success)'
                          }}
                        >
                          2FA
                        </span>
                      )}
                      {currentUser.ssoLinked && (
                        <span
                          className="text-[10px] px-1.5 py-[1px] rounded-chip font-medium"
                          style={{
                            background: 'var(--wb-surface-muted)',
                            color: 'var(--wb-text-secondary)'
                          }}
                        >
                          SSO
                        </span>
                      )}
                    </>
                  )}
                </div>
                {spaceUsage && (
                  <div className="text-[11.5px] mt-0.5 space-y-1" style={{ color: 'var(--wb-text-muted)' }}>
                    <div>
                      {t('remote.spaceStats', {
                        count: spaceUsage.fileCount,
                        size: formatBytes(spaceUsage.totalBytes)
                      })}
                      {currentUser?.quotaBytes
                        ? ` / ${formatBytes(currentUser.quotaBytes)}`
                        : ''}
                    </div>
                    {currentUser?.quotaBytes && currentUser.quotaBytes > 0 && (
                      <div
                        className="w-48 h-1.5 rounded-full overflow-hidden"
                        style={{ background: 'var(--wb-surface-muted)' }}
                      >
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.min(100, Math.round((spaceUsage.totalBytes / currentUser.quotaBytes) * 100))}%`,
                            background:
                              spaceUsage.totalBytes / currentUser.quotaBytes > 0.9
                                ? 'var(--wb-danger)'
                                : 'var(--wb-accent)'
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {currentUser && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowTwoFactor((v) => !v)}
                      className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12px] flex items-center gap-1"
                    >
                      <ShieldCheck size={12} />
                      <span>{t('security.twoFactorBtn')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !showSessions;
                        setShowSessions(next);
                        if (next) void refreshMySessions();
                      }}
                      className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12px] flex items-center gap-1"
                    >
                      <Laptop size={12} />
                      <span>{t('identity.sessionsBtn')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowChangePwd((v) => !v)}
                      className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12px] flex items-center gap-1"
                    >
                      <KeyRound size={12} />
                      <span>{t('remote.changePasswordBtn')}</span>
                    </button>
                  </>
                )}
                {serverHealth?.authMode !== 'none' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await logoutActiveServer();
                      showToast(t('remote.loggedOut'));
                      if (isServerWeb) {
                        closeModal();
                        openModal('authModal');
                      } else {
                        await refreshWorkspace();
                      }
                    }}
                    className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12px] flex items-center gap-1"
                    style={{ color: 'var(--wb-danger)' }}
                  >
                    <LogOut size={12} />
                    <span>{t('remote.logoutBtn')}</span>
                  </button>
                )}
              </div>
            </div>

            {/* TOTP 2FA Security Panel */}
            {showTwoFactor && currentUser && <UserTwoFactorPanel />}

            {/* Active Device Sessions Panel */}
            {showSessions && currentUser && (
              <div
                className="pt-2.5 border-t space-y-2"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold">
                    {t('identity.sessionsTitle')} ({userSessions.length})
                  </span>
                  <div className="flex items-center gap-1.5">
                    {userSessions.filter((s) => !s.isCurrent).length > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const count = await revokeOtherMySessions();
                            showToast(t('identity.revokedOthersToast', { count }));
                          } catch (err) {
                            showToast(err instanceof Error ? err.message : t('remote.errActionFailed'));
                          }
                        }}
                        className="wb-secondary-btn h-6 px-2 rounded-ctl text-[11px]"
                        style={{ color: 'var(--wb-danger)' }}
                      >
                        {t('identity.revokeOthersBtn')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void refreshMySessions()}
                      className="wb-btn w-6 h-6 rounded-ctl flex items-center justify-center"
                      title={t('common.refresh')}
                    >
                      <RefreshCw size={11} className={sessionsLoading ? 'animate-spin' : ''} />
                    </button>
                  </div>
                </div>
                <div className="space-y-1">
                  {userSessions.map((ses) => (
                    <div
                      key={ses.id}
                      className="px-2.5 py-1.5 rounded-ctl border flex items-center justify-between gap-2 text-[11.5px]"
                      style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-surface)' }}
                    >
                      <div className="min-w-0">
                        <div className="font-medium flex items-center gap-1.5">
                          <span className="truncate">{ses.deviceName}</span>
                          {ses.isCurrent && (
                            <span
                              className="text-[10px] px-1.5 py-[0.5px] rounded-chip"
                              style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
                            >
                              {t('identity.currentDeviceBadge')}
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                          {t('identity.sessionLastActive', { time: formatDate(ses.lastUsedAt) })}
                        </div>
                      </div>
                      {!ses.isCurrent && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await revokeMySession(ses.id);
                              showToast(t('identity.sessionRevokedToast'));
                            } catch (err) {
                              showToast(err instanceof Error ? err.message : t('remote.errRevokeSession'));
                            }
                          }}
                          className="wb-secondary-btn h-6 px-2 rounded-ctl text-[11px] shrink-0"
                          style={{ color: 'var(--wb-danger)' }}
                        >
                          {t('identity.revokeSessionBtn')}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {showChangePwd && currentUser && (
              <div
                className="pt-2.5 border-t grid grid-cols-1 sm:grid-cols-3 gap-2 items-center"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <input
                  type="password"
                  value={curPwd}
                  onChange={(e) => setCurPwd(e.target.value)}
                  placeholder={t('remote.currentPassword')}
                  className="wb-input h-8 px-2.5 text-[12px]"
                />
                <input
                  type="password"
                  value={nextPwd}
                  onChange={(e) => setNextPwd(e.target.value)}
                  placeholder={t('remote.newPassword')}
                  className="wb-input h-8 px-2.5 text-[12px]"
                />
                <button
                  type="button"
                  disabled={pwdSaving || !curPwd || nextPwd.length < 6}
                  onClick={() => void handleChangePassword()}
                  className="wb-primary-btn h-8 px-3 rounded-ctl text-[12px] font-medium disabled:opacity-45"
                >
                  {t('common.confirm')}
                </button>
              </div>
            )}
          </div>
        )}

        {connectionError && (
          <div className="text-[12px] flex items-center gap-1.5" style={{ color: 'var(--wb-danger)' }}>
            <AlertCircle size={14} className="shrink-0" />
            <span>{connectionError}</span>
          </div>
        )}

        {/* Electron Desktop: Saved Profiles & Add/Connect Form */}
        {isElectron && (
          <>
            {profiles.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t" style={{ borderColor: 'var(--wb-border)' }}>
                <div className="text-[12px] font-semibold" style={{ color: 'var(--wb-text-secondary)' }}>
                  {t('remote.savedProfiles')}
                </div>
                {profiles.map((p) => {
                  const isActive = p.id === activeServerId;
                  return (
                    <div
                      key={p.id}
                      className="px-3 py-2 rounded-ctl border flex items-center justify-between gap-2 text-[12px]"
                      style={{
                        borderColor: isActive ? 'var(--wb-accent)' : 'var(--wb-border)',
                        background: isActive ? 'var(--wb-accent-soft)' : 'var(--wb-well)'
                      }}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate flex items-center gap-1.5">
                          <span>{p.name}</span>
                          {p.username && (
                            <span className="font-normal opacity-75">@{p.username}</span>
                          )}
                          {isActive && (
                            <span
                              className="text-[10px] px-1.5 py-[1px] rounded-chip"
                              style={{ background: 'var(--wb-accent)', color: '#fff' }}
                            >
                              {t('remote.activeBadge')}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono truncate" style={{ color: 'var(--wb-text-muted)' }}>
                          {p.url}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {!isActive && (
                          <button
                            type="button"
                            onClick={async () => {
                              await switchActiveServer(p.id);
                              await Promise.all([
                                loadMarkersFromPlatform(),
                                refreshWorkspace(),
                                refreshSnapshots()
                              ]);
                            }}
                            className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[11.5px]"
                          >
                            {t('remote.switchBtn')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteServerProfile(p.id);
                            await refreshWorkspace();
                          }}
                          className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                          style={{ color: 'var(--wb-danger)' }}
                          title={t('common.delete')}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <form
              onSubmit={(e) => void handleDesktopConnect(e)}
              className="pt-3 border-t space-y-2.5"
              style={{ borderColor: 'var(--wb-border)' }}
            >
              <div className="text-[12.5px] font-semibold">{t('remote.addServerTitle')}</div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <div className="sm:col-span-4">
                  <label className="text-[11.5px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('remote.serverNameLabel')}
                  </label>
                  <input
                    value={serverName}
                    onChange={(e) => setServerName(e.target.value)}
                    placeholder={t('remote.serverNamePlaceholder')}
                    className="wb-input w-full h-8 px-2.5 text-[12.5px]"
                  />
                </div>
                <div className="sm:col-span-8">
                  <label className="text-[11.5px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('remote.serverUrlLabel')}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      value={serverUrl}
                      onChange={(e) => {
                        setServerUrl(e.target.value);
                        setProbedHealth(null);
                      }}
                      placeholder={t('remote.serverUrlPlaceholder')}
                      className="wb-input flex-1 h-8 px-2.5 text-[12.5px] font-mono"
                      required
                    />
                    <button
                      type="button"
                      disabled={probing || !serverUrl.trim()}
                      onClick={() => void handleProbe()}
                      className="wb-secondary-btn h-8 px-2.5 rounded-ctl text-[12px] flex items-center gap-1 shrink-0 disabled:opacity-50"
                    >
                      {probing ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <PlugZap size={13} />
                      )}
                      <span>{probing ? t('remote.probing') : t('remote.probeBtn')}</span>
                    </button>
                  </div>
                </div>
              </div>

              {probedHealth && (
                <div
                  className="text-[12px] flex items-center gap-1.5"
                  style={{ color: 'var(--wb-success)' }}
                >
                  <CheckCircle2 size={14} />
                  <span>
                    {t('remote.probeOk', {
                      ms: probedLatency ?? 0,
                      mode: modeLabel(probedHealth.authMode)
                    })}
                  </span>
                </div>
              )}

              {probeError && (
                <div className="text-[12px] flex items-center gap-1.5" style={{ color: 'var(--wb-danger)' }}>
                  <AlertCircle size={14} />
                  <span>{probeError}</span>
                </div>
              )}

              {/* Auth Fields based on probed server authMode */}
              {probedHealth?.authMode === 'token' && (
                <div>
                  <label className="text-[11.5px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('remote.tokenLabel')}
                  </label>
                  <input
                    type="password"
                    value={accessToken}
                    onChange={(e) => setAccessToken(e.target.value)}
                    placeholder={t('authModal.placeholder')}
                    className="wb-input w-full h-8 px-2.5 text-[12.5px]"
                    required
                  />
                </div>
              )}

              {(!probedHealth || probedHealth.authMode === 'multi-user') && (
                <div className="space-y-2">
                  {probedHealth?.setupRequired && (
                    <div
                      className="p-2.5 rounded-ctl border text-[12px] flex items-center gap-2"
                      style={{
                        borderColor: 'var(--wb-accent)',
                        background: 'var(--wb-accent-soft)',
                        color: 'var(--wb-accent)'
                      }}
                    >
                      <ShieldCheck size={14} className="shrink-0" />
                      <span>{t('remote.setupAdminSubtitle')}</span>
                    </div>
                  )}

                  {probedHealth &&
                    !probedHealth.setupRequired &&
                    (probedHealth.registrationEnabled ||
                      probedHealth.inviteRegistrationSupported !== false) && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAuthAction('login')}
                        className={`wb-btn h-7 px-2.5 rounded-ctl text-[11.5px] font-medium ${
                          authAction === 'login' ? 'wb-segmented-pill-active' : ''
                        }`}
                      >
                        {t('remote.loginTab')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuthAction('register')}
                        className={`wb-btn h-7 px-2.5 rounded-ctl text-[11.5px] font-medium ${
                          authAction === 'register' ? 'wb-segmented-pill-active' : ''
                        }`}
                      >
                        {probedHealth.registrationEnabled
                          ? t('remote.registerTab')
                          : t('identity.inviteRegisterTab')}
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11.5px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
                        {t('remote.usernameLabel')}
                      </label>
                      <input
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder={t('remote.usernamePlaceholder')}
                        className="wb-input w-full h-8 px-2.5 text-[12.5px]"
                        required
                      />
                    </div>
                    <div>
                      <label className="text-[11.5px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
                        {t('remote.passwordLabel')}
                      </label>
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={t('remote.passwordPlaceholder')}
                        className="wb-input w-full h-8 px-2.5 text-[12.5px]"
                        required
                      />
                    </div>
                  </div>

                  {(probedHealth?.setupRequired ||
                    (authAction === 'register' &&
                      probedHealth &&
                      (probedHealth.registrationEnabled ||
                        probedHealth.inviteRegistrationSupported !== false))) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11.5px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
                          {t('remote.displayNameLabel')}
                        </label>
                        <input
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder={t('remote.displayNamePlaceholder')}
                          className="wb-input w-full h-8 px-2.5 text-[12.5px]"
                        />
                      </div>
                      <div>
                        <label className="text-[11.5px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
                          {t('remote.confirmPasswordLabel')}
                        </label>
                        <input
                          type="password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder={t('remote.passwordPlaceholder')}
                          className="wb-input w-full h-8 px-2.5 text-[12.5px]"
                          required
                        />
                      </div>
                      {!probedHealth?.setupRequired && authAction === 'register' && (
                        <div className="sm:col-span-2">
                          <label className="text-[11.5px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
                            {probedHealth?.registrationEnabled
                              ? t('identity.inviteCodeOptionalLabel')
                              : t('identity.inviteCodeRequiredLabel')}
                          </label>
                          <input
                            value={inviteCodeInput}
                            onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
                            placeholder={t('identity.inviteCodePlaceholder')}
                            className="wb-input w-full h-8 px-2.5 text-[12.5px] font-mono uppercase"
                            required={!probedHealth?.registrationEnabled}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {desktop2faChallenge && (
                <div
                  className="p-3 rounded-ctl border space-y-2"
                  style={{ borderColor: 'var(--wb-accent)', background: 'var(--wb-accent-soft)' }}
                >
                  <div className="text-[12px] font-semibold flex items-center gap-1.5">
                    <ShieldCheck size={14} style={{ color: 'var(--wb-accent)' }} />
                    <span>
                      {t('security.twoFactorSubtitle', { user: desktop2faChallenge.username })}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      autoFocus
                      value={desktop2faCode}
                      onChange={(e) => setDesktop2faCode(e.target.value)}
                      placeholder={t('security.twoFactorCodePlaceholder')}
                      className="wb-input flex-1 min-w-[150px] h-8 px-2.5 text-[13px] font-mono tracking-widest"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setDesktop2faChallenge(null);
                        setDesktop2faCode('');
                      }}
                      className="wb-secondary-btn h-8 px-2.5 rounded-ctl text-[12px]"
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={connecting || !desktop2faCode.trim()}
                      onClick={async () => {
                        setConnecting(true);
                        setConnectError('');
                        try {
                          const res = await completeDesktopTwoFactor({
                            name: serverName.trim() || new URL(serverUrl.trim()).host,
                            url: serverUrl.trim(),
                            challengeToken: desktop2faChallenge.challengeToken,
                            code: desktop2faCode.trim()
                          });
                          if (!res.ok) {
                            setConnectError(res.error || t('security.twoFactorInvalid'));
                            return;
                          }
                          setDesktop2faChallenge(null);
                          setDesktop2faCode('');
                          setPassword('');
                          setProbedHealth(null);
                          await Promise.all([
                            loadMarkersFromPlatform(),
                            refreshWorkspace(),
                            refreshSnapshots()
                          ]);
                          showToast(t('remote.connectedSuccess'));
                        } finally {
                          setConnecting(false);
                        }
                      }}
                      className="wb-primary-btn h-8 px-3 rounded-ctl text-[12px] font-medium disabled:opacity-45"
                    >
                      {t('security.twoFactorVerifyBtn')}
                    </button>
                  </div>
                </div>
              )}

              {/* Desktop OIDC / SSO Login */}
              {probedHealth?.authMode === 'multi-user' &&
                !probedHealth.setupRequired &&
                probedHealth.oidc?.enabled && (
                  <div
                    className="p-2.5 rounded-ctl border space-y-2"
                    style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const cleanBase = serverUrl.trim().replace(/\/+$/, '');
                          const startUrl = `${cleanBase}/api/auth/oidc/start?mode=desktop`;
                          void window.electronAPI?.openExternalUrl?.(startUrl);
                          setShowSsoTicketInput(true);
                        }}
                        className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12px] font-medium flex items-center gap-1.5"
                      >
                        <LogIn size={13} />
                        <span>
                          {t('security.ssoLoginBtn', {
                            provider: probedHealth.oidc.providerName || 'SSO'
                          })}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowSsoTicketInput((v) => !v)}
                        className="wb-btn h-7 px-2 rounded-ctl text-[11px] opacity-80"
                      >
                        {t('security.ssoManualTicketToggle')}
                      </button>
                    </div>
                    {showSsoTicketInput && (
                      <div className="flex items-center gap-1.5">
                        <input
                          value={ssoTicketDraft}
                          onChange={(e) => setSsoTicketDraft(e.target.value)}
                          placeholder={t('security.ssoTicketPlaceholder')}
                          className="wb-input flex-1 h-7 px-2 text-[11.5px] font-mono"
                        />
                        <button
                          type="button"
                          disabled={connecting || !ssoTicketDraft.trim()}
                          onClick={async () => {
                            setConnecting(true);
                            setConnectError('');
                            try {
                              const res = await completeDesktopSsoExchange({
                                name: serverName.trim() || new URL(serverUrl.trim()).host,
                                url: serverUrl.trim(),
                                ticket: ssoTicketDraft.trim()
                              });
                              if (res.ok) {
                                setSsoTicketDraft('');
                                setShowSsoTicketInput(false);
                                setProbedHealth(null);
                                await Promise.all([
                                  loadMarkersFromPlatform(),
                                  refreshWorkspace(),
                                  refreshSnapshots()
                                ]);
                                showToast(t('remote.connectedSuccess'));
                              } else if (res.requires2FA && res.challengeToken) {
                                setDesktop2faChallenge({
                                  challengeToken: res.challengeToken,
                                  username: res.username || 'SSO'
                                });
                                setSsoTicketDraft('');
                              } else {
                                setConnectError(res.error || t('remote.errSsoFailed'));
                              }
                            } finally {
                              setConnecting(false);
                            }
                          }}
                          className="wb-primary-btn h-7 px-2.5 rounded-ctl text-[11.5px] disabled:opacity-45"
                        >
                          {t('common.confirm')}
                        </button>
                      </div>
                    )}
                  </div>
                )}

              {connectError && (
                <div className="text-[12px] flex items-center gap-1.5" style={{ color: 'var(--wb-danger)' }}>
                  <AlertCircle size={14} className="shrink-0" />
                  <span>{connectError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11.5px] flex items-center gap-1" style={{ color: 'var(--wb-text-muted)' }}>
                  <Shield size={12} />
                  <span>
                    {safeStorageAvailable
                      ? t('remote.keychainEncrypted')
                      : t('remote.keychainFallback')}
                  </span>
                </span>
                <button
                  type="submit"
                  disabled={connecting}
                  className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium disabled:opacity-50"
                >
                  {connecting
                    ? t('remote.connecting')
                    : probedHealth?.setupRequired
                      ? t('remote.setupAdminBtn')
                      : t('remote.connectBtn')}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
      )}

      {/* Card 1.5: Team Shared Spaces Quick Panel */}
      {showAccountCards &&
        !desktopAccountDisabled &&
        !serverWebNoAccount &&
        connectionStatus === 'connected' &&
        serverHealth?.authMode === 'multi-user' &&
        currentUser && (
        <div className="wb-card rounded-card p-4 flex flex-col gap-3 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-[14px] font-semibold flex items-center gap-2">
                <Users size={15} style={{ color: 'var(--wb-accent)' }} />
                <span>{t('teamSpaces.cardTitle')}</span>
              </h4>
              <p className="text-[12px] mt-0.5" style={{ color: 'var(--wb-text-muted)' }}>
                {t('teamSpaces.cardDesc')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => openModal('teamSpaces')}
              className="wb-primary-btn h-7 px-3 rounded-ctl text-[12px] font-medium flex items-center gap-1.5 shrink-0"
            >
              <Users size={12} />
              <span>{t('teamSpaces.manageBtn')}</span>
            </button>
          </div>

          {teamSpaces.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-2 border-t" style={{ borderColor: 'var(--wb-border)' }}>
              <button
                type="button"
                onClick={async () => {
                  if (isElectron) setActiveWorkspaceScope('remote');
                  setActiveRemoteSpaceId(null);
                  await refreshWorkspace();
                  showToast(t('teamSpaces.switchedToPersonal'));
                }}
                className="wb-btn h-7 px-2.5 rounded-ctl border text-[12px]"
                style={{
                  borderColor: !activeRemoteSpaceId ? 'var(--wb-accent)' : 'var(--wb-border)',
                  background: !activeRemoteSpaceId ? 'var(--wb-accent-soft)' : 'var(--wb-well)',
                  color: !activeRemoteSpaceId ? 'var(--wb-accent)' : 'var(--wb-text)'
                }}
              >
                {t('teamSpaces.personalSpace')}
              </button>
              {teamSpaces.map((sp) => {
                const isAct = sp.id === activeRemoteSpaceId;
                return (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={async () => {
                      if (isElectron) setActiveWorkspaceScope('remote');
                      setActiveRemoteSpaceId(sp.id);
                      await refreshWorkspace();
                      showToast(t('teamSpaces.switchedToSpace', { name: sp.name }));
                    }}
                    className="wb-btn h-7 px-2.5 rounded-ctl border text-[12px] flex items-center gap-1.5"
                    style={{
                      borderColor: isAct ? 'var(--wb-accent)' : 'var(--wb-border)',
                      background: isAct ? 'var(--wb-accent-soft)' : 'var(--wb-well)',
                      color: isAct ? 'var(--wb-accent)' : 'var(--wb-text)'
                    }}
                  >
                    <span>{sp.name}</span>
                    {!sp.canWrite && (
                      <span className="text-[10px] opacity-75">({t('teamSpaces.readOnlyBadge')})</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Card 2: Admin User, Permissions, Invites, SSO & Audit Log Management */}
      {showAccountCards &&
        !desktopAccountDisabled &&
        !serverWebNoAccount &&
        connectionStatus === 'connected' &&
        currentUser?.role === 'admin' && (
        <div className="wb-card rounded-card p-4 flex flex-col gap-3.5 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-[14px] font-semibold flex items-center gap-2">
                <Users size={15} style={{ color: 'var(--wb-text-secondary)' }} />
                <span>{t('remote.adminTitle')}</span>
              </h4>
              <p className="text-[12px] mt-0.5" style={{ color: 'var(--wb-text-muted)' }}>
                {t('remote.adminDesc')}
              </p>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <FluidSegmentedControl
                variant="rounded"
                size="sm"
                accentActive
                value={adminTab}
                onChange={(v) => setAdminTab(v as 'users' | 'invites' | 'sso' | 'audit')}
                ariaLabel={t('remote.adminTitle')}
                options={[
                  { id: 'users', label: t('identity.adminTabUsers'), icon: <Users size={12} /> },
                  { id: 'invites', label: t('identity.adminTabInvites'), icon: <Ticket size={12} /> },
                  { id: 'sso', label: t('security.adminTabSso'), icon: <KeyRound size={12} /> },
                  { id: 'audit', label: t('security.adminTabAudit'), icon: <FileText size={12} /> }
                ]}
              />
              <button
                type="button"
                onClick={() => {
                  void refreshAdminUsers();
                  void refreshAdminInvites();
                }}
                className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                title={t('common.refresh')}
              >
                <RefreshCw
                  size={14}
                  className={adminLoading || invitesLoading ? 'animate-spin' : ''}
                />
              </button>
            </div>
          </div>

          {adminTab === 'users' ? (
            <>
              <div className="space-y-1.5">
                {adminUsers.map((u) => {
                  const isSelf = u.id === currentUser.id;
                  const isEditingThis = editingUserId === u.id;
                  const perms = u.permissions || {
                    canUseAI: true,
                    canShare: true,
                    canCreateSpaces: true
                  };
                  return (
                    <div
                      key={u.id}
                      className="p-2.5 rounded-ctl border space-y-2 text-[12px]"
                      style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap font-semibold">
                            <span>{u.displayName}</span>
                            <span className="font-mono font-normal opacity-75">@{u.username}</span>
                            <span
                              className="text-[10.5px] px-1.5 py-[1px] rounded-chip font-medium"
                              style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
                            >
                              {u.role === 'admin' ? t('remote.roleAdmin') : t('remote.roleMember')}
                            </span>
                            {u.disabled && (
                              <span
                                className="text-[10.5px] px-1.5 py-[1px] rounded-chip font-medium"
                                style={{ background: 'var(--wb-danger-soft)', color: 'var(--wb-danger)' }}
                              >
                                {t('remote.adminDisabledBadge')}
                              </span>
                            )}
                            {u.totpEnabled && (
                              <span
                                className="text-[10px] px-1.5 py-[1px] rounded-chip font-medium"
                                style={{ background: 'rgba(16, 185, 129, 0.14)', color: 'var(--wb-success)' }}
                              >
                                2FA
                              </span>
                            )}
                            {u.ssoLinked && (
                              <span
                                className="text-[10px] px-1.5 py-[1px] rounded-chip"
                                style={{ background: 'var(--wb-surface-muted)', color: 'var(--wb-text-secondary)' }}
                              >
                                SSO
                              </span>
                            )}
                            {u.role !== 'admin' && !perms.canUseAI && (
                              <span
                                className="text-[10px] px-1.5 py-[1px] rounded-chip"
                                style={{ background: 'var(--wb-surface-muted)', color: 'var(--wb-text-muted)' }}
                              >
                                {t('identity.noAIBadge')}
                              </span>
                            )}
                            {u.role !== 'admin' && !perms.canShare && (
                              <span
                                className="text-[10px] px-1.5 py-[1px] rounded-chip"
                                style={{ background: 'var(--wb-surface-muted)', color: 'var(--wb-text-muted)' }}
                              >
                                {t('identity.noShareBadge')}
                              </span>
                            )}
                            {u.role !== 'admin' && !perms.canCreateSpaces && (
                              <span
                                className="text-[10px] px-1.5 py-[1px] rounded-chip"
                                style={{ background: 'var(--wb-surface-muted)', color: 'var(--wb-text-muted)' }}
                              >
                                {t('identity.noSpacesBadge')}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] mt-0.5" style={{ color: 'var(--wb-text-muted)' }}>
                            {t('remote.spaceStats', {
                              count: u.spaceUsage.fileCount,
                              size: formatBytes(u.spaceUsage.totalBytes)
                            })}
                            {u.quotaBytes
                              ? ` · ${t('identity.quotaLabel', { size: formatBytes(u.quotaBytes) })}`
                              : ` · ${t('identity.quotaUnlimited')}`}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditAdminUser(u)}
                            className="wb-secondary-btn h-7 px-2 rounded-ctl text-[11.5px] flex items-center gap-1"
                          >
                            <SlidersHorizontal size={11} />
                            <span>{t('identity.editIdentityBtn')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingUserId(null);
                              setResetPwdTarget((prev) => (prev === u.id ? null : u.id));
                              setResetPwdDraft('');
                            }}
                            className="wb-secondary-btn h-7 px-2 rounded-ctl text-[11.5px]"
                          >
                            {t('remote.adminResetPwd')}
                          </button>
                          {u.totpEnabled && !isSelf && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await updateAdminUser(u.id, { resetTotp: true });
                                  showToast(t('security.adminReset2faDone', { username: u.username }));
                                } catch (err) {
                                  showToast(err instanceof Error ? err.message : t('remote.errResetFailed'));
                                }
                              }}
                              className="wb-secondary-btn h-7 px-2 rounded-ctl text-[11.5px]"
                            >
                              {t('security.adminReset2faBtn')}
                            </button>
                          )}
                          {!isSelf && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await updateAdminUser(u.id, { disabled: !u.disabled });
                                  } catch (err) {
                                    showToast(err instanceof Error ? err.message : t('remote.errActionFailed'));
                                  }
                                }}
                                className="wb-secondary-btn h-7 px-2 rounded-ctl text-[11.5px]"
                              >
                                {u.disabled ? t('remote.adminEnable') : t('remote.adminDisable')}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await deleteAdminUser(u.id, purgeOnDelete);
                                    showToast(t('remote.adminUserDeleted', { username: u.username }));
                                  } catch (err) {
                                    showToast(err instanceof Error ? err.message : t('remote.errDeleteFailed'));
                                  }
                                }}
                                className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                                style={{ color: 'var(--wb-danger)' }}
                                title={t('remote.adminDeleteUser')}
                              >
                                <Trash2 size={13} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Expandable Identity, Role, Quota & Permissions Editor */}
                      {isEditingThis && (
                        <div
                          className="pt-2 border-t space-y-2"
                          style={{ borderColor: 'var(--wb-border)' }}
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <input
                              value={editUserDisplayName}
                              onChange={(e) => setEditUserDisplayName(e.target.value)}
                              placeholder={t('remote.displayNamePlaceholder')}
                              className="wb-input h-7 px-2 text-[12px]"
                            />
                            <SelectControl
                              value={editUserRole}
                              onChange={(val) => setEditUserRole(val as 'member' | 'admin')}
                              className="h-7 text-[12px] w-full"
                              options={[
                                { value: 'member', label: t('remote.roleMember') },
                                { value: 'admin', label: t('remote.roleAdmin') }
                              ]}
                            />
                            <input
                              type="number"
                              min={0}
                              value={editUserQuotaMb}
                              onChange={(e) => setEditUserQuotaMb(e.target.value)}
                              placeholder={t('identity.quotaMbPlaceholder')}
                              className="wb-input h-7 px-2 text-[12px]"
                            />
                          </div>
                          {editUserRole !== 'admin' && (
                            <div className="flex flex-wrap items-center gap-3 text-[11.5px]">
                              <label className="flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editUserPerms.canUseAI}
                                  onChange={(e) =>
                                    setEditUserPerms((p) => ({ ...p, canUseAI: e.target.checked }))
                                  }
                                />
                                <span>{t('identity.permUseAI')}</span>
                              </label>
                              <label className="flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editUserPerms.canShare}
                                  onChange={(e) =>
                                    setEditUserPerms((p) => ({ ...p, canShare: e.target.checked }))
                                  }
                                />
                                <span>{t('identity.permShare')}</span>
                              </label>
                              <label className="flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editUserPerms.canCreateSpaces}
                                  onChange={(e) =>
                                    setEditUserPerms((p) => ({
                                      ...p,
                                      canCreateSpaces: e.target.checked
                                    }))
                                  }
                                />
                                <span>{t('identity.permCreateSpaces')}</span>
                              </label>
                            </div>
                          )}
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingUserId(null)}
                              className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[11.5px]"
                            >
                              {t('common.cancel')}
                            </button>
                            <button
                              type="button"
                              disabled={adminBusy}
                              onClick={() => void handleSaveAdminUserEdit(u)}
                              className="wb-primary-btn h-7 px-3 rounded-ctl text-[11.5px] font-medium disabled:opacity-45"
                            >
                              {t('common.save')}
                            </button>
                          </div>
                        </div>
                      )}

                      {resetPwdTarget === u.id && (
                        <div className="flex items-center gap-2 pt-1.5 border-t" style={{ borderColor: 'var(--wb-border)' }}>
                          <input
                            type="password"
                            value={resetPwdDraft}
                            onChange={(e) => setResetPwdDraft(e.target.value)}
                            placeholder={t('remote.adminResetPwdPlaceholder')}
                            className="wb-input flex-1 h-7 px-2 text-[12px]"
                          />
                          <button
                            type="button"
                            disabled={resetPwdDraft.length < 6}
                            onClick={async () => {
                              try {
                                await updateAdminUser(u.id, { newPassword: resetPwdDraft });
                                setResetPwdTarget(null);
                                setResetPwdDraft('');
                                showToast(t('remote.adminResetPwdDone', { username: u.username }));
                              } catch (err) {
                                showToast(err instanceof Error ? err.message : t('remote.errResetFailed'));
                              }
                            }}
                            className="wb-primary-btn h-7 px-2.5 rounded-ctl text-[11.5px] disabled:opacity-45"
                          >
                            {t('common.confirm')}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <label className="flex items-center gap-2 text-[11.5px] cursor-pointer" style={{ color: 'var(--wb-text-muted)' }}>
                <input
                  type="checkbox"
                  checked={purgeOnDelete}
                  onChange={(e) => setPurgeOnDelete(e.target.checked)}
                />
                <span>{t('remote.adminPurgeSpace')}</span>
              </label>

              {/* Create User Form */}
              <form
                onSubmit={(e) => void handleCreateAdminUser(e)}
                className="pt-3 border-t space-y-2"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="text-[12.5px] font-semibold flex items-center gap-1.5">
                  <UserPlus size={14} />
                  <span>{t('remote.adminCreateTitle')}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder={t('remote.usernamePlaceholder')}
                    className="wb-input h-8 px-2.5 text-[12px]"
                    required
                  />
                  <input
                    value={newDisplayName}
                    onChange={(e) => setNewDisplayName(e.target.value)}
                    placeholder={t('remote.displayNamePlaceholder')}
                    className="wb-input h-8 px-2.5 text-[12px]"
                  />
                  <input
                    type="password"
                    value={newUserPwd}
                    onChange={(e) => setNewUserPwd(e.target.value)}
                    placeholder={t('remote.passwordPlaceholder')}
                    className="wb-input h-8 px-2.5 text-[12px]"
                    required
                  />
                  <div className="flex items-center gap-1.5">
                    <SelectControl
                      value={newUserRole}
                      onChange={(val) => setNewUserRole(val as 'member' | 'admin')}
                      className="h-8 text-[12px] flex-1 min-w-0"
                      options={[
                        { value: 'member', label: t('remote.roleMember') },
                        { value: 'admin', label: t('remote.roleAdmin') }
                      ]}
                    />
                    <button
                      type="submit"
                      disabled={adminBusy}
                      className="wb-primary-btn h-8 px-3 rounded-ctl text-[12px] font-medium shrink-0 disabled:opacity-50"
                    >
                      {t('remote.adminCreateBtn')}
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11.5px]">
                  <input
                    type="number"
                    min={0}
                    value={newUserQuotaMb}
                    onChange={(e) => setNewUserQuotaMb(e.target.value)}
                    placeholder={t('identity.quotaMbPlaceholder')}
                    className="wb-input h-7 px-2 text-[11.5px] w-40"
                  />
                  {newUserRole !== 'admin' && (
                    <>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newUserPerms.canUseAI}
                          onChange={(e) =>
                            setNewUserPerms((p) => ({ ...p, canUseAI: e.target.checked }))
                          }
                        />
                        <span>{t('identity.permUseAI')}</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newUserPerms.canShare}
                          onChange={(e) =>
                            setNewUserPerms((p) => ({ ...p, canShare: e.target.checked }))
                          }
                        />
                        <span>{t('identity.permShare')}</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newUserPerms.canCreateSpaces}
                          onChange={(e) =>
                            setNewUserPerms((p) => ({ ...p, canCreateSpaces: e.target.checked }))
                          }
                        />
                        <span>{t('identity.permCreateSpaces')}</span>
                      </label>
                    </>
                  )}
                </div>
              </form>
            </>
          ) : adminTab === 'invites' ? (
            /* Invite Codes Management Tab */
            <div className="space-y-3">
              <form
                onSubmit={(e) => void handleCreateInvite(e)}
                className="p-3 rounded-card border space-y-2"
                style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
              >
                <div className="text-[12.5px] font-semibold flex items-center gap-1.5">
                  <Ticket size={14} />
                  <span>{t('identity.inviteCreateTitle')}</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <SelectControl
                    value={invRole}
                    onChange={(val) => setInvRole(val as 'member' | 'admin')}
                    className="h-8 text-[12px] w-full"
                    options={[
                      { value: 'member', label: t('remote.roleMember') },
                      { value: 'admin', label: t('remote.roleAdmin') }
                    ]}
                  />
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={invMaxUses}
                    onChange={(e) => setInvMaxUses(e.target.value)}
                    placeholder={t('identity.inviteMaxUsesPlaceholder')}
                    className="wb-input h-8 px-2 text-[12px]"
                    title={t('identity.inviteMaxUsesPlaceholder')}
                  />
                  <SelectControl
                    value={invExpiresHours}
                    onChange={(val) => setInvExpiresHours(val)}
                    className="h-8 text-[12px] w-full"
                    options={[
                      { value: '24', label: t('identity.inviteExp24h') },
                      { value: '168', label: t('identity.inviteExp7d') },
                      { value: '720', label: t('identity.inviteExp30d') },
                      { value: '0', label: t('identity.inviteExpNever') }
                    ]}
                  />
                  <input
                    type="number"
                    min={0}
                    value={invQuotaMb}
                    onChange={(e) => setInvQuotaMb(e.target.value)}
                    placeholder={t('identity.quotaMbPlaceholder')}
                    className="wb-input h-8 px-2 text-[12px]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={invNote}
                    onChange={(e) => setInvNote(e.target.value)}
                    placeholder={t('identity.inviteNotePlaceholder')}
                    className="wb-input flex-1 min-w-[160px] h-8 px-2.5 text-[12px]"
                  />
                  <button
                    type="submit"
                    disabled={adminBusy}
                    className="wb-primary-btn h-8 px-3 rounded-ctl text-[12px] font-medium shrink-0 disabled:opacity-50"
                  >
                    {t('identity.inviteCreateBtn')}
                  </button>
                </div>
                {invRole !== 'admin' && (
                  <div className="flex flex-wrap items-center gap-3 text-[11.5px]">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={invPerms.canUseAI}
                        onChange={(e) =>
                          setInvPerms((p) => ({ ...p, canUseAI: e.target.checked }))
                        }
                      />
                      <span>{t('identity.permUseAI')}</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={invPerms.canShare}
                        onChange={(e) =>
                          setInvPerms((p) => ({ ...p, canShare: e.target.checked }))
                        }
                      />
                      <span>{t('identity.permShare')}</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={invPerms.canCreateSpaces}
                        onChange={(e) =>
                          setInvPerms((p) => ({ ...p, canCreateSpaces: e.target.checked }))
                        }
                      />
                      <span>{t('identity.permCreateSpaces')}</span>
                    </label>
                  </div>
                )}
              </form>

              {adminInvites.length === 0 ? (
                <div className="text-[12px] py-4 text-center" style={{ color: 'var(--wb-text-muted)' }}>
                  {t('identity.inviteEmpty')}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {adminInvites.map((inv) => {
                    const isExpired =
                      Boolean(inv.expiresAt) && Date.parse(inv.expiresAt!) <= Date.now();
                    const isExhausted = inv.usedCount >= inv.maxUses;
                    const inactive = inv.revoked || isExpired || isExhausted;
                    return (
                      <div
                        key={inv.id}
                        className="px-3 py-2 rounded-ctl border flex flex-wrap items-center justify-between gap-2 text-[12px]"
                        style={{
                          borderColor: 'var(--wb-border)',
                          background: 'var(--wb-well)',
                          opacity: inactive ? 0.65 : 1
                        }}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono font-semibold">{inv.code}</span>
                            <span
                              className="text-[10px] px-1.5 py-[1px] rounded-chip"
                              style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
                            >
                              {inv.role === 'admin' ? t('remote.roleAdmin') : t('remote.roleMember')}
                            </span>
                            <span className="text-[11px]" style={{ color: 'var(--wb-text-muted)' }}>
                              {inv.usedCount}/{inv.maxUses}
                            </span>
                            {inv.revoked && (
                              <span
                                className="text-[10px] px-1.5 py-[1px] rounded-chip"
                                style={{ background: 'var(--wb-danger-soft)', color: 'var(--wb-danger)' }}
                              >
                                {t('identity.inviteRevokedBadge')}
                              </span>
                            )}
                            {!inv.revoked && isExpired && (
                              <span className="text-[10px] px-1.5 py-[1px] rounded-chip" style={{ background: 'var(--wb-surface-muted)' }}>
                                {t('identity.inviteExpiredBadge')}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] mt-0.5" style={{ color: 'var(--wb-text-muted)' }}>
                            {inv.note ? `${inv.note} · ` : ''}
                            {inv.quotaBytes ? `${formatBytes(inv.quotaBytes)} · ` : ''}
                            {inv.expiresAt
                              ? t('identity.inviteExpiresAt', { time: formatDate(inv.expiresAt) })
                              : t('identity.inviteExpNever')}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {!inactive && (
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(inv.code);
                                showToast(t('identity.inviteCopiedToast'));
                              }}
                              className="wb-secondary-btn h-7 px-2 rounded-ctl text-[11.5px] flex items-center gap-1"
                            >
                              <Copy size={11} />
                              <span>{t('common.copy')}</span>
                            </button>
                          )}
                          {!inv.revoked && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await revokeAdminInvite(inv.id);
                                  showToast(t('identity.inviteRevokedToast'));
                                } catch (err) {
                                  showToast(err instanceof Error ? err.message : t('remote.errRevokeInvite'));
                                }
                              }}
                              className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                              style={{ color: 'var(--wb-danger)' }}
                              title={t('identity.inviteRevokeBtn')}
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : adminTab === 'sso' ? (
            <AdminOidcSettingsTab serverOrigin={effectiveServerOrigin} />
          ) : (
            <AdminAuditLogTab />
          )}
        </div>
      )}

      {/* Card 3: User-Chosen Local Storage Locations & Optional Cloud Sync Policy (Desktop) */}
      {showStorageCard && isElectron && (
        <div className="wb-card rounded-card p-4 flex flex-col gap-3.5 overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h4 className="text-[14px] font-semibold flex items-center gap-2">
                <FolderCog size={15} style={{ color: 'var(--wb-text-secondary)' }} />
                <span>
                  {accountFeaturesEnabled
                    ? t('storagePolicy.title')
                    : t('storagePolicy.localTitle')}
                </span>
              </h4>
              <p className="text-[12px] mt-0.5" style={{ color: 'var(--wb-text-muted)' }}>
                {accountFeaturesEnabled
                  ? t('storagePolicy.desc')
                  : t('storagePolicy.localDesc')}
              </p>
            </div>
            {accountFeaturesEnabled && connectionStatus === 'connected' && (
              <button
                type="button"
                onClick={async () => {
                  await syncAllEnabledAssets();
                  await Promise.all([
                    loadMarkersFromPlatform(),
                    refreshWorkspace(),
                    refreshSnapshots()
                  ]);
                  showToast(t('storagePolicy.syncDone'));
                }}
                className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12px] font-medium flex items-center gap-1.5 shrink-0"
              >
                <RefreshCw size={12} />
                <span>{t('storagePolicy.syncAll')}</span>
              </button>
            )}
          </div>

          <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: 'var(--wb-border)' }}>
            {ASSET_CATEGORIES.map((cat) => {
              const rule = storageConfig.rules[cat];
              const effectiveDir = effectiveDirs[cat] || '';
              const isCustomDir = Boolean(rule?.localDir);
              const isRemoteOnly = accountFeaturesEnabled && rule?.policy === 'remote-only';
              const isSyncing = Boolean(syncingAssets[cat]);

              return (
                <div
                  key={cat}
                  className="p-3 rounded-card border space-y-2"
                  style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold">{categoryLabel(cat)}</span>
                    {accountFeaturesEnabled && (
                      <FluidSegmentedControl
                        variant="rounded"
                        size="sm"
                        accentActive
                        value={rule?.policy || 'local-only'}
                        onChange={async (nextPolicy) => {
                          await updateAssetPolicy(cat, nextPolicy as AssetSyncPolicy);
                          if (cat === 'markers') await loadMarkersFromPlatform();
                          if (cat === 'mindmaps') await refreshWorkspace();
                          if (cat === 'history') await refreshSnapshots();
                        }}
                        ariaLabel={categoryLabel(cat)}
                        options={[
                          { id: 'local-only', label: t('storagePolicy.policyLocal') },
                          { id: 'remote-only', label: t('storagePolicy.policyRemote') },
                          { id: 'sync', label: t('storagePolicy.policySync') }
                        ]}
                      />
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                    <div
                      className="min-w-0 flex-1 font-mono truncate"
                      style={{ color: 'var(--wb-text-muted)' }}
                      title={isRemoteOnly ? t('storagePolicy.remoteOnlyHint') : effectiveDir}
                    >
                      {isRemoteOnly
                        ? t('storagePolicy.remoteOnlyHint')
                        : formatShortDir(effectiveDir)}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {!isRemoteOnly && (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await chooseAssetLocalDir(cat);
                              if (ok) {
                                if (cat === 'mindmaps') await refreshWorkspace();
                                if (cat === 'markers') await loadMarkersFromPlatform();
                                if (cat === 'history') await refreshSnapshots();
                                showToast(t('storagePolicy.dirUpdated'));
                              }
                            }}
                            className="wb-secondary-btn h-7 px-2 rounded-ctl text-[11.5px] flex items-center gap-1"
                          >
                            <FolderCog size={12} />
                            <span>{t('storagePolicy.chooseDir')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void openAssetLocalDir(cat)}
                            className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                            title={t('storagePolicy.openDir')}
                          >
                            <FolderOpen size={13} />
                          </button>
                          {isCustomDir && (
                            <button
                              type="button"
                              onClick={async () => {
                                await resetAssetLocalDir(cat);
                                if (cat === 'mindmaps') await refreshWorkspace();
                                showToast(t('storagePolicy.dirUpdated'));
                              }}
                              className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                              title={t('storagePolicy.resetDir')}
                            >
                              <RotateCcw size={12} />
                            </button>
                          )}
                        </>
                      )}

                      {accountFeaturesEnabled &&
                        cat === 'mindmaps' &&
                        lastMindmapSync &&
                        rule?.policy === 'sync' && (
                        <span
                          className="text-[11px] font-mono px-1.5 py-[1px] rounded-chip"
                          style={{
                            background: 'var(--wb-accent-soft)',
                            color: 'var(--wb-accent)'
                          }}
                        >
                          ↑{lastMindmapSync.uploaded.length} ↓{lastMindmapSync.downloaded.length}
                          {lastMindmapSync.conflicts.length > 0
                            ? ` !${lastMindmapSync.conflicts.length}`
                            : ''}
                        </span>
                      )}
                      {accountFeaturesEnabled &&
                        connectionStatus === 'connected' &&
                        rule?.policy !== 'local-only' && (
                        <button
                          type="button"
                          disabled={isSyncing}
                          onClick={async () => {
                            await syncAssetCategory(cat);
                            if (cat === 'markers') await loadMarkersFromPlatform();
                            if (cat === 'mindmaps') await refreshWorkspace();
                            if (cat === 'history') await refreshSnapshots();
                            showToast(t('storagePolicy.syncDone'));
                          }}
                          className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                          title={t('storagePolicy.syncNow')}
                        >
                          <RefreshCw size={12} className={isSyncing ? 'animate-spin' : ''} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
};
