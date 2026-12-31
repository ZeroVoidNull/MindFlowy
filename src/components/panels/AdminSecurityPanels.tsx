import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileText,
  KeyRound,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { isImeComposingKeyEvent } from '../../hooks/useKeyboardShortcuts';
import type { RemoteTotpSetupResult } from '../../platform/remoteServerClient';
import { triggerBrowserDownload } from '../../platform/browserLocalAdapter';
import { useRemoteServerStore } from '../../store/useRemoteServerStore';
import { useUIStore } from '../../store/useUIStore';
import { SelectControl } from '../common/SelectControl';
import { SwitchControl } from '../common/SwitchControl';

export const UserTwoFactorPanel: React.FC = () => {
  const { t } = useI18n();
  const showToast = useUIStore((s) => s.showToast);
  const currentUser = useRemoteServerStore((s) => s.currentUser);
  const beginMyTotpSetup = useRemoteServerStore((s) => s.beginMyTotpSetup);
  const enableMyTotp = useRemoteServerStore((s) => s.enableMyTotp);
  const disableMyTotp = useRemoteServerStore((s) => s.disableMyTotp);

  const [setupData, setSetupData] = useState<RemoteTotpSetupResult | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disablePwd, setDisablePwd] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [busy, setBusy] = useState(false);

  if (!currentUser) return null;

  const isEnabled = Boolean(currentUser.totpEnabled);

  return (
    <div
      className="pt-2.5 border-t space-y-2.5 text-[12px]"
      style={{ borderColor: 'var(--wb-border)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold">
          {isEnabled ? (
            <ShieldCheck size={14} style={{ color: 'var(--wb-success)' }} />
          ) : (
            <ShieldAlert size={14} style={{ color: 'var(--wb-text-muted)' }} />
          )}
          <span>{t('security.twoFactorPanelTitle')}</span>
          <span
            className="text-[10.5px] px-1.5 py-[1px] rounded-chip font-medium"
            style={{
              background: isEnabled ? 'rgba(16, 185, 129, 0.14)' : 'var(--wb-surface-muted)',
              color: isEnabled ? 'var(--wb-success)' : 'var(--wb-text-muted)'
            }}
          >
            {isEnabled ? t('security.twoFactorEnabledBadge') : t('security.twoFactorDisabledBadge')}
          </span>
        </div>

        {!isEnabled && !setupData && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setRecoveryCodes(null);
              try {
                const res = await beginMyTotpSetup();
                setSetupData(res);
              } catch (err) {
                showToast(err instanceof Error ? err.message : t('toasts.serverLoadFailed'));
              } finally {
                setBusy(false);
              }
            }}
            className="wb-primary-btn h-7 px-3 rounded-ctl text-[11.5px] font-medium disabled:opacity-50"
          >
            {t('security.twoFactorStartSetupBtn')}
          </button>
        )}
      </div>

      {/* Setup Step: Show Secret + otpauth URI + Verify 6-digit code */}
      {!isEnabled && setupData && (
        <div
          className="p-3 rounded-ctl border space-y-2.5"
          style={{ borderColor: 'var(--wb-accent)', background: 'var(--wb-surface)' }}
        >
          <p className="text-[11.5px]" style={{ color: 'var(--wb-text-secondary)' }}>
            {t('security.twoFactorSetupHint')}
          </p>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px]" style={{ color: 'var(--wb-text-muted)' }}>
                {t('security.twoFactorSecretLabel')}
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(setupData.secret);
                  showToast(t('security.secretCopiedToast'));
                }}
                className="wb-secondary-btn h-6 px-2 rounded-ctl text-[11px] flex items-center gap-1"
              >
                <Copy size={11} />
                <span>{t('common.copy')}</span>
              </button>
            </div>
            <div
              className="px-2.5 py-1.5 rounded-ctl font-mono text-[12px] select-all break-all border"
              style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
            >
              {setupData.secret}
            </div>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(setupData.otpauthUri);
                showToast(t('security.otpUriCopiedToast'));
              }}
              className="wb-btn h-6 px-2 rounded-ctl text-[11px] underline opacity-80"
            >
              {t('security.copyOtpAuthUriBtn')}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              value={verifyCode}
              onChange={(e) => setVerifyCode(e.target.value)}
              placeholder={t('security.twoFactorCodePlaceholder')}
              className="wb-input flex-1 min-w-[140px] h-8 px-2.5 text-[13px] font-mono tracking-widest"
            />
            <button
              type="button"
              onClick={() => {
                setSetupData(null);
                setVerifyCode('');
              }}
              className="wb-secondary-btn h-8 px-2.5 rounded-ctl text-[11.5px]"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              disabled={busy || verifyCode.trim().length < 6}
              onClick={async () => {
                setBusy(true);
                try {
                  const codes = await enableMyTotp(verifyCode.trim());
                  setRecoveryCodes(codes);
                  setSetupData(null);
                  setVerifyCode('');
                  showToast(t('security.twoFactorEnabledToast'));
                } catch (err) {
                  showToast(err instanceof Error ? err.message : t('security.twoFactorInvalid'));
                } finally {
                  setBusy(false);
                }
              }}
              className="wb-primary-btn h-8 px-3 rounded-ctl text-[12px] font-medium disabled:opacity-45"
            >
              {t('security.twoFactorConfirmEnableBtn')}
            </button>
          </div>
        </div>
      )}

      {/* One-time Recovery Codes Display right after enabling */}
      {recoveryCodes && recoveryCodes.length > 0 && (
        <div
          className="p-3 rounded-ctl border space-y-2"
          style={{
            borderColor: 'rgba(245, 158, 11, 0.45)',
            background: 'rgba(245, 158, 11, 0.08)'
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[12px]" style={{ color: '#d97706' }}>
              {t('security.recoveryCodesTitle')}
            </span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(recoveryCodes.join('\n'));
                showToast(t('security.recoveryCodesCopied'));
              }}
              className="wb-secondary-btn h-6 px-2 rounded-ctl text-[11px] flex items-center gap-1"
            >
              <Copy size={11} />
              <span>{t('common.copy')}</span>
            </button>
          </div>
          <p className="text-[11px]" style={{ color: 'var(--wb-text-secondary)' }}>
            {t('security.recoveryCodesHint')}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 font-mono text-[11.5px]">
            {recoveryCodes.map((c) => (
              <div
                key={c}
                className="px-2 py-1 rounded-ctl text-center border select-all"
                style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-surface)' }}
              >
                {c}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Disable 2FA Form */}
      {isEnabled && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
          <input
            type="password"
            value={disablePwd}
            onChange={(e) => setDisablePwd(e.target.value)}
            placeholder={t('remote.currentPassword')}
            className="wb-input h-8 px-2.5 text-[12px]"
          />
          <input
            value={disableCode}
            onChange={(e) => setDisableCode(e.target.value)}
            placeholder={t('security.twoFactorCodePlaceholder')}
            className="wb-input h-8 px-2.5 text-[12px] font-mono"
          />
          <button
            type="button"
            disabled={busy || !disableCode.trim()}
            onClick={async () => {
              setBusy(true);
              try {
                await disableMyTotp(disablePwd || undefined, disableCode.trim());
                setDisablePwd('');
                setDisableCode('');
                setRecoveryCodes(null);
                showToast(t('security.twoFactorDisabledToast'));
              } catch (err) {
                showToast(err instanceof Error ? err.message : t('security.twoFactorInvalid'));
              } finally {
                setBusy(false);
              }
            }}
            className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12px] font-medium disabled:opacity-45"
            style={{ color: 'var(--wb-danger)' }}
          >
            {t('security.twoFactorDisableBtn')}
          </button>
        </div>
      )}
    </div>
  );
};

export const AdminOidcSettingsTab: React.FC<{ serverOrigin: string }> = ({ serverOrigin }) => {
  const { t } = useI18n();
  const showToast = useUIStore((s) => s.showToast);
  const adminOidcConfig = useRemoteServerStore((s) => s.adminOidcConfig);
  const refreshAdminOidc = useRemoteServerStore((s) => s.refreshAdminOidc);
  const saveAdminOidc = useRemoteServerStore((s) => s.saveAdminOidc);

  const [enabled, setEnabled] = useState(false);
  const [providerName, setProviderName] = useState('SSO');
  const [issuerUrl, setIssuerUrl] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [scopes, setScopes] = useState('openid profile email');
  const [autoProvision, setAutoProvision] = useState(true);
  const [defaultRole, setDefaultRole] = useState<'member' | 'admin'>('member');
  const [authEndpoint, setAuthEndpoint] = useState('');
  const [tokenEndpoint, setTokenEndpoint] = useState('');
  const [userinfoEndpoint, setUserinfoEndpoint] = useState('');
  const [adminGroupClaim, setAdminGroupClaim] = useState('');
  const [adminGroupValue, setAdminGroupValue] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void refreshAdminOidc();
  }, [refreshAdminOidc]);

  useEffect(() => {
    if (!adminOidcConfig) return;
    setEnabled(adminOidcConfig.enabled);
    setProviderName(adminOidcConfig.providerName || 'SSO');
    setIssuerUrl(adminOidcConfig.issuerUrl || '');
    setClientId(adminOidcConfig.clientId || '');
    setScopes(adminOidcConfig.scopes || 'openid profile email');
    setAutoProvision(adminOidcConfig.autoProvision);
    setDefaultRole(adminOidcConfig.defaultRole || 'member');
    setAuthEndpoint(adminOidcConfig.authorizationEndpoint || '');
    setTokenEndpoint(adminOidcConfig.tokenEndpoint || '');
    setUserinfoEndpoint(adminOidcConfig.userinfoEndpoint || '');
    setAdminGroupClaim(adminOidcConfig.adminGroupClaim || '');
    setAdminGroupValue(adminOidcConfig.adminGroupValue || '');
  }, [adminOidcConfig]);

  const callbackUrl = `${(serverOrigin || 'http://localhost:3000').replace(/\/+$/, '')}/api/auth/oidc/callback`;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveAdminOidc({
        enabled,
        providerName: providerName.trim() || 'SSO',
        issuerUrl: issuerUrl.trim(),
        clientId: clientId.trim(),
        ...(clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {}),
        scopes: scopes.trim() || 'openid profile email',
        autoProvision,
        defaultRole,
        authorizationEndpoint: authEndpoint.trim() || undefined,
        tokenEndpoint: tokenEndpoint.trim() || undefined,
        userinfoEndpoint: userinfoEndpoint.trim() || undefined,
        adminGroupClaim: adminGroupClaim.trim() || undefined,
        adminGroupValue: adminGroupValue.trim() || undefined
      });
      setClientSecret('');
      showToast(t('security.oidcSavedToast'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('toasts.serverLoadFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSave(e)} className="space-y-3 text-[12px]">
      <div
        className="p-3 rounded-ctl border flex items-center justify-between gap-3"
        style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
      >
        <div className="min-w-0">
          <div className="font-semibold flex items-center gap-1.5">
            <KeyRound size={13} />
            <span>{t('security.oidcEnableLabel')}</span>
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--wb-text-muted)' }}>
            {t('security.oidcEnableDesc')}
          </div>
        </div>
        <SwitchControl
          checked={enabled}
          onChange={setEnabled}
          ariaLabel={t('security.oidcEnableLabel')}
        />
      </div>

      {/* Callback URL helper */}
      <div
        className="px-3 py-2 rounded-ctl border flex flex-wrap items-center justify-between gap-2"
        style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
      >
        <div className="min-w-0 flex-1">
          <div className="text-[10.5px]" style={{ color: 'var(--wb-text-muted)' }}>
            {t('security.oidcCallbackLabel')}
          </div>
          <div className="font-mono text-[11.5px] truncate">{callbackUrl}</div>
        </div>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(callbackUrl);
            showToast(t('security.oidcCallbackCopied'));
          }}
          className="wb-secondary-btn h-6 px-2 rounded-ctl text-[11px] flex items-center gap-1 shrink-0"
        >
          <Copy size={11} />
          <span>{t('common.copy')}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label className="text-[11px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
            {t('security.oidcProviderNameLabel')}
          </label>
          <input
            value={providerName}
            onChange={(e) => setProviderName(e.target.value)}
            placeholder="Authentik / Authelia / Keycloak / GitHub"
            className="wb-input w-full h-8 px-2.5 text-[12px]"
          />
        </div>
        <div>
          <label className="text-[11px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
            {t('security.oidcIssuerLabel')}
          </label>
          <input
            value={issuerUrl}
            onChange={(e) => setIssuerUrl(e.target.value)}
            placeholder="https://auth.example.com/application/o/mindflowy/"
            className="wb-input w-full h-8 px-2.5 text-[12px] font-mono"
          />
        </div>
        <div>
          <label className="text-[11px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
            Client ID
          </label>
          <input
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            placeholder="mindflowy-client-id"
            className="wb-input w-full h-8 px-2.5 text-[12px] font-mono"
          />
        </div>
        <div>
          <label className="text-[11px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
            Client Secret{' '}
            {adminOidcConfig?.hasClientSecret ? `(${t('security.secretStoredHint')})` : ''}
          </label>
          <input
            type="password"
            value={clientSecret}
            onChange={(e) => setClientSecret(e.target.value)}
            placeholder={
              adminOidcConfig?.hasClientSecret
                ? t('security.secretKeepBlankHint')
                : 'client-secret'
            }
            className="wb-input w-full h-8 px-2.5 text-[12px] font-mono"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={autoProvision}
            onChange={(e) => setAutoProvision(e.target.checked)}
          />
          <span>{t('security.oidcAutoProvisionLabel')}</span>
        </label>
        <div className="flex items-center gap-2">
          <span className="text-[11px]" style={{ color: 'var(--wb-text-muted)' }}>
            {t('security.oidcDefaultRoleLabel')}
          </span>
          <SelectControl
            value={defaultRole}
            onChange={(val) => setDefaultRole(val as 'member' | 'admin')}
            className="h-7 text-[11.5px] min-w-[100px]"
            ariaLabel={t('security.oidcDefaultRoleLabel')}
            options={[
              { value: 'member', label: t('remote.roleMember') },
              { value: 'admin', label: t('remote.roleAdmin') }
            ]}
          />
        </div>
      </div>

      <button
        type="button"
        onClick={() => setShowAdvanced((v) => !v)}
        className="wb-btn h-6 px-2 rounded-ctl text-[11px] underline opacity-80"
      >
        {showAdvanced ? t('security.oidcHideAdvanced') : t('security.oidcShowAdvanced')}
      </button>

      {showAdvanced && (
        <div
          className="p-3 rounded-ctl border grid grid-cols-1 sm:grid-cols-2 gap-2"
          style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
        >
          <div>
            <label className="text-[11px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
              Scopes
            </label>
            <input
              value={scopes}
              onChange={(e) => setScopes(e.target.value)}
              className="wb-input w-full h-7 px-2 text-[11.5px] font-mono"
            />
          </div>
          <div>
            <label className="text-[11px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
              Authorization Endpoint
            </label>
            <input
              value={authEndpoint}
              onChange={(e) => setAuthEndpoint(e.target.value)}
              placeholder="Optional manual override"
              className="wb-input w-full h-7 px-2 text-[11.5px] font-mono"
            />
          </div>
          <div>
            <label className="text-[11px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
              Token Endpoint
            </label>
            <input
              value={tokenEndpoint}
              onChange={(e) => setTokenEndpoint(e.target.value)}
              placeholder="Optional manual override"
              className="wb-input w-full h-7 px-2 text-[11.5px] font-mono"
            />
          </div>
          <div>
            <label className="text-[11px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
              Userinfo Endpoint
            </label>
            <input
              value={userinfoEndpoint}
              onChange={(e) => setUserinfoEndpoint(e.target.value)}
              placeholder="Optional manual override"
              className="wb-input w-full h-7 px-2 text-[11.5px] font-mono"
            />
          </div>
          <div>
            <label className="text-[11px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
              {t('security.oidcAdminClaimLabel')}
            </label>
            <input
              value={adminGroupClaim}
              onChange={(e) => setAdminGroupClaim(e.target.value)}
              placeholder="groups"
              className="wb-input w-full h-7 px-2 text-[11.5px] font-mono"
            />
          </div>
          <div>
            <label className="text-[11px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
              {t('security.oidcAdminValueLabel')}
            </label>
            <input
              value={adminGroupValue}
              onChange={(e) => setAdminGroupValue(e.target.value)}
              placeholder="mindflowy-admins"
              className="wb-input w-full h-7 px-2 text-[11.5px] font-mono"
            />
          </div>
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="wb-primary-btn h-8 px-4 rounded-ctl text-[12px] font-medium disabled:opacity-50 flex items-center gap-1.5"
        >
          <CheckCircle2 size={13} />
          <span>{t('common.save')}</span>
        </button>
      </div>
    </form>
  );
};

export const AdminAuditLogTab: React.FC = () => {
  const { t, formatDate } = useI18n();
  const adminAuditLogs = useRemoteServerStore((s) => s.adminAuditLogs);
  const auditTotal = useRemoteServerStore((s) => s.auditTotal);
  const auditLoading = useRemoteServerStore((s) => s.auditLoading);
  const refreshAdminAuditLogs = useRemoteServerStore((s) => s.refreshAdminAuditLogs);

  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'failure'>('all');
  const [query, setQuery] = useState('');

  const runQuery = () => {
    void refreshAdminAuditLogs({
      status: statusFilter === 'all' ? undefined : statusFilter,
      query: query.trim() || undefined,
      limit: 120
    });
  };

  useEffect(() => {
    void refreshAdminAuditLogs({
      status: statusFilter === 'all' ? undefined : statusFilter,
      query: query.trim() || undefined,
      limit: 120
    });
  }, [statusFilter, refreshAdminAuditLogs]);

  return (
    <div className="space-y-2.5 text-[12px]">
      <div className="flex flex-wrap items-center gap-2">
        <div className="wb-input flex-1 min-w-[160px] h-8 px-2 flex items-center gap-1.5">
          <Search size={13} style={{ color: 'var(--wb-text-muted)' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (isImeComposingKeyEvent(e)) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                runQuery();
              }
            }}
            placeholder={t('security.auditSearchPlaceholder')}
            className="bg-transparent outline-none flex-1 min-w-0 text-[12px]"
          />
        </div>
        <SelectControl
          value={statusFilter}
          onChange={(val) => setStatusFilter(val as 'all' | 'success' | 'failure')}
          className="h-8 text-[12px] min-w-[108px]"
          ariaLabel={t('security.auditStatusAll')}
          options={[
            { value: 'all', label: t('security.auditStatusAll') },
            { value: 'success', label: t('security.auditStatusSuccess') },
            { value: 'failure', label: t('security.auditStatusFailure') }
          ]}
        />
        <button
          type="button"
          onClick={runQuery}
          className="wb-secondary-btn h-8 px-2.5 rounded-ctl text-[11.5px] flex items-center gap-1"
        >
          <RefreshCw size={12} className={auditLoading ? 'animate-spin' : ''} />
          <span>{t('common.refresh')}</span>
        </button>
        <button
          type="button"
          disabled={adminAuditLogs.length === 0}
          onClick={() => {
            triggerBrowserDownload(
              `mindflowy-audit-${new Date().toISOString().slice(0, 10)}.json`,
              JSON.stringify(adminAuditLogs, null, 2),
              'application/json;charset=utf-8'
            );
          }}
          className="wb-secondary-btn h-8 px-2.5 rounded-ctl text-[11.5px] flex items-center gap-1 disabled:opacity-45"
        >
          <Download size={12} />
          <span>{t('security.auditExportBtn')}</span>
        </button>
      </div>

      <div className="text-[11px]" style={{ color: 'var(--wb-text-muted)' }}>
        {t('security.auditCountLabel', { shown: adminAuditLogs.length, total: auditTotal })}
      </div>

      {adminAuditLogs.length === 0 ? (
        <div className="py-6 text-center" style={{ color: 'var(--wb-text-muted)' }}>
          <FileText size={20} className="mx-auto mb-1.5 opacity-45" />
          <div>{t('security.auditEmpty')}</div>
        </div>
      ) : (
        <div className="max-h-[300px] overflow-y-auto space-y-1 pr-0.5">
          {adminAuditLogs.map((entry) => (
            <div
              key={entry.id}
              className="px-2.5 py-1.5 rounded-ctl border flex flex-wrap items-center justify-between gap-2 text-[11.5px]"
              style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{
                      background:
                        entry.status === 'success' ? 'var(--wb-success)' : 'var(--wb-danger)'
                    }}
                  />
                  <span className="font-mono font-semibold">{entry.action}</span>
                  {entry.actorUsername && (
                    <span className="font-mono opacity-80">@{entry.actorUsername}</span>
                  )}
                  {entry.targetLabel && (
                    <span className="opacity-75 truncate">→ {entry.targetLabel}</span>
                  )}
                  {entry.details && (
                    <span
                      className="text-[10.5px] px-1.5 py-[0.5px] rounded-chip"
                      style={{ background: 'var(--wb-surface-muted)', color: 'var(--wb-text-muted)' }}
                    >
                      {entry.details}
                    </span>
                  )}
                </div>
              </div>
              <div className="text-[10.5px] font-mono shrink-0" style={{ color: 'var(--wb-text-muted)' }}>
                {entry.actorIp ? `${entry.actorIp} · ` : ''}
                {formatDate(entry.timestamp)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
