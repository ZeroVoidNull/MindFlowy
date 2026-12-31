import React, { useEffect, useState } from 'react';
import {
  Cloud,
  FileText,
  KeyRound,
  Lock,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { isImeComposingKeyEvent } from '../../hooks/useKeyboardShortcuts';
import { getPlatformAdapter } from '../../platform';
import type { ServerFileInfo } from '../../platform/adapter';
import { useAIStore } from '../../store/useAIStore';
import { useMarkerStore } from '../../store/useMarkerStore';
import { useRemoteServerStore } from '../../store/useRemoteServerStore';
import { useUIStore } from '../../store/useUIStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';

export const ServerFilesDrawer: React.FC = () => {
  const { t, formatDate } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const closeModal = useUIStore((s) => s.closeModal);
  const openModal = useUIStore((s) => s.openModal);
  const showToast = useUIStore((s) => s.showToast);

  const openWorkbookFromBytes = useWorkbookStore((s) => s.openWorkbookFromBytes);
  const loadFromPlatform = useMarkerStore((s) => s.loadFromPlatform);
  const refreshWorkspace = useWorkspaceStore((s) => s.refreshWorkspace);
  const refreshSnapshots = useWorkspaceStore((s) => s.refreshSnapshots);

  const serverHealth = useRemoteServerStore((s) => s.serverHealth);
  const pendingWebTwoFactor = useRemoteServerStore((s) => s.pendingWebTwoFactor);
  const clearPendingWebTwoFactor = useRemoteServerStore((s) => s.clearPendingWebTwoFactor);
  const webSetupAdmin = useRemoteServerStore((s) => s.webSetupAdmin);
  const webLogin = useRemoteServerStore((s) => s.webLogin);
  const webCompleteTwoFactor = useRemoteServerStore((s) => s.webCompleteTwoFactor);
  const webRegister = useRemoteServerStore((s) => s.webRegister);
  const webUnlockWithToken = useRemoteServerStore((s) => s.webUnlockWithToken);

  const [files, setFiles] = useState<ServerFileInfo[]>([]);
  const [loading, setLoading] = useState(false);

  const [tokenInput, setTokenInput] = useState('');
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');

  const refreshFiles = async () => {
    const adapter = getPlatformAdapter();
    if (!adapter.listServerFiles) return;
    setLoading(true);
    try {
      const list = await adapter.listServerFiles();
      setFiles(list);
    } catch (err) {
      if (adapter.isAuthRequired?.()) {
        openModal('authModal');
      } else {
        showToast(err instanceof Error ? err.message : t('toasts.serverLoadFailed'));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeModal === 'serverFiles') {
      void refreshFiles();
    }
    if (activeModal === 'authModal') {
      setAuthError('');
      setAuthTab('login');
    }
  }, [activeModal]);

  const onAfterAuthSuccess = async (migratedCount?: number) => {
    setAuthError('');
    setPassword('');
    setConfirmPassword('');
    setInviteCode('');
    setTotpCode('');
    setTokenInput('');
    closeModal();
    await Promise.all([
      loadFromPlatform(),
      refreshWorkspace(),
      refreshSnapshots(),
      useAIStore.getState().loadServerAIConfig()
    ]);
    if (migratedCount && migratedCount > 0) {
      showToast(t('remote.legacyMigrated', { count: migratedCount }));
    } else {
      showToast(t('toasts.authSuccess'));
    }
  };

  const handleTokenUnlock = async () => {
    setSubmitting(true);
    setAuthError('');
    try {
      const ok = await webUnlockWithToken(tokenInput);
      if (ok) {
        await onAfterAuthSuccess();
      } else {
        setAuthError(t('authModal.error'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleMultiUserSubmit = async (isSetup: boolean) => {
    setAuthError('');
    if ((isSetup || authTab === 'register') && password !== confirmPassword) {
      setAuthError(t('remote.passwordMismatch'));
      return;
    }
    setSubmitting(true);
    try {
      if (isSetup) {
        const res = await webSetupAdmin({ username, password, displayName });
        if (res.ok) await onAfterAuthSuccess(res.migratedLegacyFiles);
        else setAuthError(res.error || t('authModal.error'));
      } else if (authTab === 'register') {
        const res = await webRegister({
          username,
          password,
          displayName,
          ...(inviteCode.trim() ? { inviteCode: inviteCode.trim() } : {})
        });
        if (res.ok) await onAfterAuthSuccess();
        else setAuthError(res.error || t('authModal.error'));
      } else {
        const res = await webLogin({ username, password });
        if (res.ok) await onAfterAuthSuccess();
        else if (res.requires2FA) {
          setTotpCode('');
          setAuthError('');
        } else {
          setAuthError(res.error || t('authModal.error'));
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleTwoFactorSubmit = async () => {
    if (!pendingWebTwoFactor) return;
    setAuthError('');
    setSubmitting(true);
    try {
      const res = await webCompleteTwoFactor(pendingWebTwoFactor.challengeToken, totpCode.trim());
      if (res.ok) {
        await onAfterAuthSuccess();
      } else {
        setAuthError(res.error || t('security.twoFactorInvalid'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (activeModal === 'authModal') {
    const adapter = getPlatformAdapter();
    const authMode = serverHealth?.authMode || adapter.getAuthMode?.() || 'token';
    const setupRequired = serverHealth?.setupRequired ?? adapter.isSetupRequired?.() ?? false;
    const registrationEnabled =
      serverHealth?.registrationEnabled ?? adapter.isRegistrationEnabled?.() ?? false;

    if (authMode === 'multi-user') {
      if (pendingWebTwoFactor) {
        return (
          <ModalShell
            modalId="authModal"
            ariaLabel={t('security.twoFactorTitle')}
            closeOnBackdrop={false}
            draggable
            resizable={false}
            maxWidthClass="max-w-sm"
          >
            <ModalHeader
              icon={<KeyRound size={16} />}
              title={t('security.twoFactorTitle')}
              subtitle={t('security.twoFactorSubtitle', {
                user: pendingWebTwoFactor.displayName || pendingWebTwoFactor.username
              })}
            />
            <form
              className="p-5 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void handleTwoFactorSubmit();
              }}
            >
              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: 'var(--wb-text-secondary)' }}>
                  {t('security.twoFactorCodeLabel')}
                </label>
                <input
                  autoFocus
                  autoComplete="one-time-code"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder={t('security.twoFactorCodePlaceholder')}
                  className="wb-input w-full h-9 px-2.5 text-[14px] font-mono tracking-widest"
                  required
                />
              </div>
              {authError && (
                <div className="text-[12.5px]" style={{ color: 'var(--wb-danger)' }}>
                  {authError}
                </div>
              )}
              <div className="pt-2 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    clearPendingWebTwoFactor();
                    setTotpCode('');
                    setAuthError('');
                  }}
                  className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12px]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting || !totpCode.trim()}
                  className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium disabled:opacity-50"
                >
                  {submitting ? t('remote.connecting') : t('security.twoFactorVerifyBtn')}
                </button>
              </div>
            </form>
          </ModalShell>
        );
      }

      const isSetup = setupRequired;
      const canShowRegister =
        !isSetup && (registrationEnabled || serverHealth?.inviteRegistrationSupported !== false);
      const isRegister = canShowRegister && authTab === 'register';
      const oidcEnabled = !isSetup && Boolean(serverHealth?.oidc?.enabled);
      const oidcProviderName = serverHealth?.oidc?.providerName || 'SSO';
      return (
        <ModalShell
          modalId="authModal"
          ariaLabel={isSetup ? t('remote.setupAdminTitle') : t('remote.loginTitle')}
          closeOnBackdrop={false}
          draggable
          resizable={false}
          maxWidthClass="max-w-md"
        >
          <ModalHeader
            icon={isSetup ? <ShieldCheck size={16} /> : isRegister ? <UserPlus size={16} /> : <Lock size={16} />}
            title={isSetup ? t('remote.setupAdminTitle') : t('remote.loginTitle')}
            subtitle={isSetup ? t('remote.setupAdminSubtitle') : t('remote.loginSubtitle')}
          />

          <form
            className="p-5 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void handleMultiUserSubmit(isSetup);
            }}
          >
            {canShowRegister && (
              <div className="flex items-center gap-1.5 pb-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('login');
                    setAuthError('');
                  }}
                  className={`wb-btn h-7 px-3 rounded-ctl text-[12px] font-medium ${
                    authTab === 'login' ? 'wb-segmented-pill-active' : ''
                  }`}
                >
                  {t('remote.loginTab')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('register');
                    setAuthError('');
                  }}
                  className={`wb-btn h-7 px-3 rounded-ctl text-[12px] font-medium ${
                    authTab === 'register' ? 'wb-segmented-pill-active' : ''
                  }`}
                >
                  {registrationEnabled ? t('remote.registerTab') : t('identity.inviteRegisterTab')}
                </button>
              </div>
            )}

            <div>
              <label className="text-[12px] font-medium block mb-1" style={{ color: 'var(--wb-text-secondary)' }}>
                {t('remote.usernameLabel')}
              </label>
              <input
                autoFocus
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={t('remote.usernamePlaceholder')}
                className="wb-input w-full h-9 px-2.5 text-[13px]"
                required
              />
            </div>

            {(isSetup || isRegister) && (
              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: 'var(--wb-text-secondary)' }}>
                  {t('remote.displayNameLabel')}
                </label>
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={t('remote.displayNamePlaceholder')}
                  className="wb-input w-full h-9 px-2.5 text-[13px]"
                />
              </div>
            )}

            <div>
              <label className="text-[12px] font-medium block mb-1" style={{ color: 'var(--wb-text-secondary)' }}>
                {t('remote.passwordLabel')}
              </label>
              <input
                type="password"
                autoComplete={isSetup || isRegister ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('remote.passwordPlaceholder')}
                className="wb-input w-full h-9 px-2.5 text-[13px]"
                required
              />
            </div>

            {(isSetup || isRegister) && (
              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: 'var(--wb-text-secondary)' }}>
                  {t('remote.confirmPasswordLabel')}
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder={t('remote.passwordPlaceholder')}
                  className="wb-input w-full h-9 px-2.5 text-[13px]"
                  required
                />
              </div>
            )}

            {isRegister && (
              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: 'var(--wb-text-secondary)' }}>
                  {registrationEnabled
                    ? t('identity.inviteCodeOptionalLabel')
                    : t('identity.inviteCodeRequiredLabel')}
                </label>
                <input
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder={t('identity.inviteCodePlaceholder')}
                  className="wb-input w-full h-9 px-2.5 text-[13px] font-mono uppercase"
                  required={!registrationEnabled}
                />
              </div>
            )}

            {authError && (
              <div className="text-[12.5px]" style={{ color: 'var(--wb-danger)' }}>
                {authError}
              </div>
            )}

            <div className="pt-2 flex flex-col gap-2">
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submitting}
                  className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium disabled:opacity-50"
                >
                  {submitting
                    ? t('remote.connecting')
                    : isSetup
                      ? t('remote.setupAdminBtn')
                      : isRegister
                        ? t('remote.registerBtn')
                        : t('remote.loginBtn')}
                </button>
              </div>

              {oidcEnabled && !isRegister && (
                <>
                  <div className="flex items-center gap-2 my-1">
                    <div className="flex-1 h-px" style={{ background: 'var(--wb-border)' }} />
                    <span className="text-[11px]" style={{ color: 'var(--wb-text-muted)' }}>
                      {t('security.orDivider')}
                    </span>
                    <div className="flex-1 h-px" style={{ background: 'var(--wb-border)' }} />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof window !== 'undefined') {
                        window.location.href = '/api/auth/oidc/start?mode=web';
                      }
                    }}
                    className="wb-secondary-btn w-full h-9 px-3 rounded-ctl text-[12.5px] font-medium flex items-center justify-center gap-2"
                  >
                    <LogIn size={14} />
                    <span>{t('security.ssoLoginBtn', { provider: oidcProviderName })}</span>
                  </button>
                </>
              )}
            </div>
          </form>
        </ModalShell>
      );
    }

    return (
      <ModalShell
        modalId="authModal"
        ariaLabel={t('authModal.title')}
        closeOnBackdrop={false}
        draggable
        resizable={false}
        maxWidthClass="max-w-sm"
      >
        <ModalHeader
          icon={<Lock size={16} />}
          title={t('authModal.title')}
          subtitle={t('authModal.subtitle')}
        />
        <div className="p-5 space-y-3">
          <input
            type="password"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            onKeyDown={(e) => {
              if (isImeComposingKeyEvent(e)) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                void handleTokenUnlock();
              }
            }}
            placeholder={t('authModal.placeholder')}
            className="wb-input w-full h-8 px-2.5 text-[13px]"
          />
          {authError && (
            <div className="text-[12.5px]" style={{ color: 'var(--wb-danger)' }}>
              {authError}
            </div>
          )}
        </div>
        <ModalFooter className="justify-end">
          <button
            disabled={submitting}
            onClick={() => void handleTokenUnlock()}
            className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium disabled:opacity-50"
          >
            {t('authModal.unlock')}
          </button>
        </ModalFooter>
      </ModalShell>
    );
  }

  if (activeModal !== 'serverFiles') return null;

  return (
    <ModalShell
      modalId="serverFiles"
      ariaLabel={t('serverFiles.title')}
      onClose={closeModal}
      resizable
      minSize={{ width: 420, height: 360 }}
      maxWidthClass="max-w-lg"
      heightClass="max-h-[82vh]"
    >
      <ModalHeader
        icon={<Cloud size={16} />}
        title={t('serverFiles.title')}
        subtitle={t('serverFiles.subtitle')}
        onClose={closeModal}
        actions={
          <button
            onClick={() => void refreshFiles()}
            className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
            style={{ color: 'var(--wb-text-secondary)' }}
            title={t('common.refresh')}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto p-5 space-y-2">
        {files.map((f) => (
          <div
            key={f.name}
            onClick={async () => {
              const adapter = getPlatformAdapter();
              if (adapter.readWorkspaceFile) {
                const res = await adapter.readWorkspaceFile(f.name);
                await openWorkbookFromBytes(res.data, res.fileName, res.filePath || f.name, {
                  scope: 'remote',
                  etag: res.etag
                });
                closeModal();
              } else {
                const bytes = await adapter.readServerFile?.(f.name);
                if (bytes) {
                  await openWorkbookFromBytes(bytes, f.name, f.name, { scope: 'remote', etag: f.etag });
                  closeModal();
                }
              }
            }}
            className="wb-btn p-3 rounded-card border flex items-center justify-between gap-3 cursor-pointer"
            style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <FileText size={16} style={{ color: 'var(--wb-accent)' }} className="shrink-0" />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold truncate">{f.name}</div>
                <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                  {(f.size / 1024).toFixed(1)} KB · {formatDate(f.updatedAt, true)}
                </div>
              </div>
            </div>
            <button
              onClick={async (e) => {
                e.stopPropagation();
                await getPlatformAdapter().deleteServerFile?.(f.name);
                void refreshFiles();
                showToast(t('toasts.deletedSimple', { name: f.name }));
              }}
              className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
              style={{ color: 'var(--wb-danger)' }}
              title={t('common.delete')}
            >
              <Trash2 size={14} />
            </button>
          </div>
        ))}
        {files.length === 0 && !loading && (
          <div className="text-center py-10 text-[12.5px]" style={{ color: 'var(--wb-text-muted)' }}>
            {t('serverFiles.empty')}
          </div>
        )}
      </div>
    </ModalShell>
  );
};
