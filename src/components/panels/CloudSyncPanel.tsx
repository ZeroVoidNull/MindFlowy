import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  Download,
  Eye,
  EyeOff,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  Loader2,
  PlugZap,
  RefreshCw,
  Upload
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { isImeComposingKeyEvent } from '../../hooks/useKeyboardShortcuts';
import type { GitCommitEntry, GitSyncStatus } from '../../core/sync/gitSyncTypes';
import type { WebDavConfig, WebDavTestResult } from '../../core/sync/webdavClient';
import type { WebDavSyncResult } from '../../core/sync/webdavSyncEngine';
import { getPlatformAdapter } from '../../platform';
import { useUIStore } from '../../store/useUIStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { dispatchMainWindowAction } from '../../window/windowSync';
import { useModalWindowContext } from '../common/ModalWindowContext';

const WEBDAV_CONFIG_KEY = 'mf_webdav_config_v1';
const WEBDAV_LAST_SYNC_KEY = 'mf_webdav_last_sync_v1';

interface StoredWebDavSummary {
  ok: boolean;
  syncedAt: string;
  uploadedCount: number;
  downloadedCount: number;
  deletedCount: number;
  conflictsCount: number;
  errors: string[];
}

const DEFAULT_WEBDAV_CONFIG: WebDavConfig = {
  url: '',
  username: '',
  password: '',
  remotePath: '/MindFlowy',
  enabled: false
};

function readStoredWebDavConfig(): WebDavConfig {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_WEBDAV_CONFIG };
    const raw = localStorage.getItem(WEBDAV_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_WEBDAV_CONFIG };
    const parsed = JSON.parse(raw) as Partial<WebDavConfig>;
    return {
      url: typeof parsed.url === 'string' ? parsed.url : '',
      username: typeof parsed.username === 'string' ? parsed.username : '',
      password: typeof parsed.password === 'string' ? parsed.password : '',
      remotePath: typeof parsed.remotePath === 'string' ? parsed.remotePath : '/MindFlowy',
      enabled: Boolean(parsed.enabled),
      autoSyncMinutes:
        typeof parsed.autoSyncMinutes === 'number' ? parsed.autoSyncMinutes : undefined
    };
  } catch {
    return { ...DEFAULT_WEBDAV_CONFIG };
  }
}

function writeStoredWebDavConfig(config: WebDavConfig): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WEBDAV_CONFIG_KEY, JSON.stringify(config));
    }
  } catch {
    // ignore storage errors
  }
}

function readStoredWebDavSummary(): StoredWebDavSummary | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(WEBDAV_LAST_SYNC_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredWebDavSummary;
    if (parsed && typeof parsed.syncedAt === 'string') return parsed;
    return null;
  } catch {
    return null;
  }
}

function writeStoredWebDavSummary(summary: StoredWebDavSummary): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WEBDAV_LAST_SYNC_KEY, JSON.stringify(summary));
    }
  } catch {
    // ignore storage errors
  }
}

export const CloudSyncPanel: React.FC = () => {
  const { t, formatDate } = useI18n();
  const { isStandaloneWindow } = useModalWindowContext();
  const platformKind = useUIStore((s) => s.platformKind);
  const showToast = useUIStore((s) => s.showToast);
  const openGitSidebar = useUIStore((s) => s.openGitSidebar);
  const closeAllModals = useUIStore((s) => s.closeAllModals);
  const refreshWorkspace = useWorkspaceStore((s) => s.refreshWorkspace);

  // WebDAV state
  const [webdavConfig, setWebdavConfig] = useState<WebDavConfig>(() => readStoredWebDavConfig());
  const [showPassword, setShowPassword] = useState(false);
  const [testingWebDav, setTestingWebDav] = useState(false);
  const [webdavTestResult, setWebdavTestResult] = useState<WebDavTestResult | null>(null);
  const [syncingWebDav, setSyncingWebDav] = useState(false);
  const [lastWebDavSummary, setLastWebDavSummary] = useState<StoredWebDavSummary | null>(() =>
    readStoredWebDavSummary()
  );

  // Git state (Desktop)
  const [gitStatus, setGitStatus] = useState<GitSyncStatus | null>(null);
  const [gitCommits, setGitCommits] = useState<GitCommitEntry[]>([]);
  const [gitLoading, setGitLoading] = useState(false);
  const [gitBusyAction, setGitBusyAction] = useState<'init' | 'pull' | 'commit' | null>(null);
  const [commitMessage, setCommitMessage] = useState('');
  const [gitFeedback, setGitFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const updateWebdavField = <K extends keyof WebDavConfig>(key: K, value: WebDavConfig[K]) => {
    setWebdavConfig((prev) => {
      const next = { ...prev, [key]: value };
      writeStoredWebDavConfig(next);
      return next;
    });
  };

  const loadGitState = useCallback(async () => {
    const adapter = getPlatformAdapter();
    if (adapter.kind !== 'electron' || !adapter.gitStatus) return;
    setGitLoading(true);
    try {
      const status = await adapter.gitStatus();
      setGitStatus(status);
      if (status.isRepo && adapter.gitLog) {
        const commits = await adapter.gitLog(8);
        setGitCommits(commits);
      } else {
        setGitCommits([]);
      }
    } catch (err) {
      setGitFeedback({
        ok: false,
        text: t('cloudSync.gitOpFailed', {
          error: err instanceof Error ? err.message : String(err)
        })
      });
    } finally {
      setGitLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (platformKind === 'electron') {
      void loadGitState();
    }
  }, [platformKind, loadGitState]);

  const handleWebDavTest = async () => {
    if (!webdavConfig.url.trim()) {
      setWebdavTestResult({
        ok: false,
        latencyMs: 0,
        error: t('cloudSync.webdavUrlRequired')
      });
      return;
    }
    const adapter = getPlatformAdapter();
    if (!adapter.testWebDavConnection) return;
    setTestingWebDav(true);
    setWebdavTestResult(null);
    try {
      const res = await adapter.testWebDavConnection(webdavConfig);
      setWebdavTestResult(res);
    } catch (err) {
      setWebdavTestResult({
        ok: false,
        latencyMs: 0,
        error: err instanceof Error ? err.message : String(err)
      });
    } finally {
      setTestingWebDav(false);
    }
  };

  const handleWebDavSync = async () => {
    if (!webdavConfig.url.trim()) {
      setWebdavTestResult({
        ok: false,
        latencyMs: 0,
        error: t('cloudSync.webdavUrlRequired')
      });
      return;
    }
    const adapter = getPlatformAdapter();
    if (!adapter.syncWebDav) return;
    setSyncingWebDav(true);
    try {
      const res: WebDavSyncResult = await adapter.syncWebDav({
        ...webdavConfig,
        enabled: true
      });
      const summary: StoredWebDavSummary = {
        ok: res.ok,
        syncedAt: res.syncedAt,
        uploadedCount: res.uploaded.length,
        downloadedCount: res.downloaded.length,
        deletedCount: res.deleted.local.length + res.deleted.remote.length,
        conflictsCount: res.conflicts.length,
        errors: res.errors
      };
      setLastWebDavSummary(summary);
      writeStoredWebDavSummary(summary);
      if (res.ok) {
        showToast(
          t('cloudSync.webdavSyncDoneToast', {
            uploaded: summary.uploadedCount,
            downloaded: summary.downloadedCount,
            conflicts: summary.conflictsCount
          })
        );
      } else if (res.errors.length > 0) {
        showToast(t('cloudSync.webdavSyncFailed', { error: res.errors[0] }));
      }
      await refreshWorkspace();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const summary: StoredWebDavSummary = {
        ok: false,
        syncedAt: new Date().toISOString(),
        uploadedCount: 0,
        downloadedCount: 0,
        deletedCount: 0,
        conflictsCount: 0,
        errors: [msg]
      };
      setLastWebDavSummary(summary);
      writeStoredWebDavSummary(summary);
      showToast(t('cloudSync.webdavSyncFailed', { error: msg }));
    } finally {
      setSyncingWebDav(false);
    }
  };

  const handleGitInit = async () => {
    const adapter = getPlatformAdapter();
    if (!adapter.gitInit) return;
    setGitBusyAction('init');
    setGitFeedback(null);
    try {
      const res = await adapter.gitInit();
      if (res.ok) {
        setGitFeedback({ ok: true, text: t('cloudSync.gitInitSuccess') });
        showToast(t('cloudSync.gitInitSuccess'));
      } else {
        setGitFeedback({
          ok: false,
          text: t('cloudSync.gitOpFailed', { error: res.error || res.message })
        });
      }
      await loadGitState();
    } finally {
      setGitBusyAction(null);
    }
  };

  const handleGitPull = async () => {
    const adapter = getPlatformAdapter();
    if (!adapter.gitPull) return;
    setGitBusyAction('pull');
    setGitFeedback(null);
    try {
      const res = await adapter.gitPull();
      if (res.ok) {
        setGitFeedback({ ok: true, text: res.message || t('cloudSync.gitPullSuccess') });
        showToast(t('cloudSync.gitPullSuccess'));
        await refreshWorkspace();
      } else {
        setGitFeedback({
          ok: false,
          text: t('cloudSync.gitOpFailed', { error: res.error || res.message })
        });
      }
      await loadGitState();
    } finally {
      setGitBusyAction(null);
    }
  };

  const handleGitCommitAndPush = async () => {
    const trimmed = commitMessage.trim();
    if (!trimmed) {
      setGitFeedback({ ok: false, text: t('cloudSync.gitCommitEmpty') });
      return;
    }
    const adapter = getPlatformAdapter();
    if (!adapter.gitCommitAndPush) return;
    setGitBusyAction('commit');
    setGitFeedback(null);
    try {
      const res = await adapter.gitCommitAndPush({
        message: trimmed,
        push: Boolean(gitStatus?.remoteUrl)
      });
      if (res.ok) {
        setCommitMessage('');
        setGitFeedback({ ok: true, text: res.message });
        showToast(res.message);
      } else {
        setGitFeedback({
          ok: false,
          text: t('cloudSync.gitOpFailed', { error: res.error || res.message })
        });
      }
      await loadGitState();
    } finally {
      setGitBusyAction(null);
    }
  };

  const webdavSupported = Boolean(getPlatformAdapter().syncWebDav);

  return (
    <div className="flex flex-col gap-4">
      {/* WebDAV Sync Section */}
      <div className="wb-card rounded-card p-4 flex flex-col gap-3.5 overflow-hidden">
        <div className="flex flex-col gap-0.5">
          <h4 className="text-[14px] font-semibold flex items-center gap-2">
            <Cloud size={15} style={{ color: 'var(--wb-accent)' }} />
            <span>{t('cloudSync.webdavTitle')}</span>
          </h4>
          <p className="text-[12px]" style={{ color: 'var(--wb-text-muted)' }}>
            {t('cloudSync.webdavDesc')}
          </p>
        </div>

        <div
          className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t"
          style={{ borderColor: 'var(--wb-border)' }}
        >
          <div className="sm:col-span-2 flex flex-col">
            <label className="text-[12.5px] font-semibold block mb-1.5">
              {t('cloudSync.webdavUrlLabel')}
            </label>
            <input
              type="url"
              value={webdavConfig.url}
              onChange={(e) => updateWebdavField('url', e.target.value)}
              placeholder={t('cloudSync.webdavUrlPlaceholder')}
              className="wb-input w-full h-9 px-2.5 rounded-ctl text-[12.5px] font-mono"
            />
          </div>

          <div className="sm:col-span-2 flex flex-col">
            <label className="text-[12.5px] font-semibold block mb-1.5">
              {t('cloudSync.webdavRemotePathLabel')}
            </label>
            <input
              type="text"
              value={webdavConfig.remotePath}
              onChange={(e) => updateWebdavField('remotePath', e.target.value)}
              placeholder={t('cloudSync.webdavRemotePathPlaceholder')}
              className="wb-input w-full h-9 px-2.5 rounded-ctl text-[12.5px] font-mono"
            />
          </div>

          <div className="flex flex-col">
            <label className="text-[12.5px] font-semibold block mb-1.5">
              {t('cloudSync.webdavUsernameLabel')}
            </label>
            <input
              type="text"
              value={webdavConfig.username}
              onChange={(e) => updateWebdavField('username', e.target.value)}
              placeholder={t('cloudSync.webdavUsernamePlaceholder')}
              className="wb-input w-full h-9 px-2.5 rounded-ctl text-[12.5px]"
              autoComplete="username"
            />
          </div>

          <div className="flex flex-col">
            <label className="text-[12.5px] font-semibold block mb-1.5">
              {t('cloudSync.webdavPasswordLabel')}
            </label>
            <div className="wb-input flex items-center gap-2 h-9 px-2.5 rounded-ctl">
              <input
                type={showPassword ? 'text' : 'password'}
                value={webdavConfig.password}
                onChange={(e) => updateWebdavField('password', e.target.value)}
                placeholder={t('cloudSync.webdavPasswordPlaceholder')}
                className="flex-1 min-w-0 bg-transparent outline-none text-[12.5px] font-mono"
                style={{ color: 'var(--wb-text)' }}
                autoComplete="current-password"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="wb-btn p-1 rounded-chip shrink-0"
                style={{ color: 'var(--wb-text-muted)' }}
              >
                {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>
        </div>

        {platformKind !== 'electron' && (
          <p className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
            {t('cloudSync.webdavCorsHint')}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!webdavSupported || testingWebDav || syncingWebDav}
            onClick={handleWebDavTest}
            className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5 disabled:opacity-50"
          >
            {testingWebDav ? <Loader2 size={14} className="animate-spin" /> : <PlugZap size={14} />}
            <span>
              {testingWebDav ? t('cloudSync.webdavTesting') : t('cloudSync.webdavTestBtn')}
            </span>
          </button>

          <button
            type="button"
            disabled={!webdavSupported || syncingWebDav || testingWebDav}
            onClick={handleWebDavSync}
            className="wb-primary-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5 disabled:opacity-50"
          >
            {syncingWebDav ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <RefreshCw size={14} />
            )}
            <span>
              {syncingWebDav ? t('cloudSync.webdavSyncing') : t('cloudSync.webdavSyncNowBtn')}
            </span>
          </button>

          {webdavTestResult && (
            <span
              className="text-[12px] flex items-center gap-1.5 px-2.5 py-1 rounded-chip"
              style={{
                background: webdavTestResult.ok
                  ? 'rgba(16, 185, 129, 0.12)'
                  : 'rgba(239, 68, 68, 0.12)',
                color: webdavTestResult.ok ? '#10b981' : '#ef4444'
              }}
            >
              {webdavTestResult.ok ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
              <span>
                {webdavTestResult.ok
                  ? t('cloudSync.webdavTestOk', { ms: webdavTestResult.latencyMs })
                  : t('cloudSync.webdavTestFailed', {
                      error: webdavTestResult.error || 'Unknown error'
                    })}
              </span>
            </span>
          )}
        </div>

        {lastWebDavSummary && (
          <div
            className="p-3 rounded-ctl border flex flex-col gap-1 text-[12px]"
            style={{
              background: 'var(--wb-surface-muted)',
              borderColor: 'var(--wb-border)'
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium flex items-center gap-1.5">
                {lastWebDavSummary.ok ? (
                  <CheckCircle2 size={13} style={{ color: '#10b981' }} />
                ) : (
                  <AlertCircle size={13} style={{ color: '#ef4444' }} />
                )}
                <span>
                  {t('cloudSync.webdavLastSync', {
                    time: formatDate(lastWebDavSummary.syncedAt)
                  })}
                </span>
              </span>
              <span style={{ color: 'var(--wb-text-secondary)' }}>
                {t('cloudSync.webdavSummaryStats', {
                  uploaded: lastWebDavSummary.uploadedCount,
                  downloaded: lastWebDavSummary.downloadedCount,
                  deleted: lastWebDavSummary.deletedCount,
                  conflicts: lastWebDavSummary.conflictsCount
                })}
              </span>
            </div>
            {lastWebDavSummary.errors.length > 0 && (
              <div className="text-[11.5px] font-mono break-all" style={{ color: '#ef4444' }}>
                {lastWebDavSummary.errors.slice(0, 3).join(' | ')}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Workspace Git Sync Section (Desktop) */}
      <div className="wb-card rounded-card p-4 flex flex-col gap-3.5 overflow-hidden">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <h4 className="text-[14px] font-semibold flex items-center gap-2">
              <FolderGit2 size={15} style={{ color: 'var(--wb-accent)' }} />
              <span>{t('cloudSync.gitTitle')}</span>
            </h4>
            <p className="text-[12px]" style={{ color: 'var(--wb-text-muted)' }}>
              {t('cloudSync.gitDesc')}
            </p>
          </div>
          {platformKind === 'electron' && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (isStandaloneWindow) {
                    dispatchMainWindowAction({ type: 'sidebar:open-git', closeSettings: true });
                  } else {
                    closeAllModals();
                    openGitSidebar();
                  }
                }}
                className="wb-secondary-btn h-8 px-2.5 rounded-ctl text-[12px] font-medium flex items-center gap-1.5"
              >
                <GitBranch size={13} />
                <span>{t('cloudSync.openGitSidebarBtn')}</span>
              </button>
              <button
                type="button"
                disabled={gitLoading || gitBusyAction !== null}
                onClick={() => void loadGitState()}
                className="wb-secondary-btn h-8 px-2.5 rounded-ctl text-[12px] font-medium flex items-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                <RefreshCw size={13} className={gitLoading ? 'animate-spin' : ''} />
                <span>{t('cloudSync.gitRefreshBtn')}</span>
              </button>
            </div>
          )}
        </div>

        <div className="pt-3 border-t flex flex-col gap-3" style={{ borderColor: 'var(--wb-border)' }}>
          {platformKind !== 'electron' ? (
            <div className="text-[12px]" style={{ color: 'var(--wb-text-muted)' }}>
              {t('cloudSync.gitDesktopOnly')}
            </div>
          ) : gitLoading && !gitStatus ? (
            <div
              className="flex items-center gap-2 text-[12.5px]"
              style={{ color: 'var(--wb-text-muted)' }}
            >
              <Loader2 size={14} className="animate-spin" />
              <span>{t('common.loading')}</span>
            </div>
          ) : gitStatus && !gitStatus.gitAvailable ? (
            <div
              className="p-3 rounded-ctl border flex items-center gap-2 text-[12px]"
              style={{
                borderColor: 'rgba(239, 68, 68, 0.35)',
                background: 'rgba(239, 68, 68, 0.08)',
                color: '#ef4444'
              }}
            >
              <AlertCircle size={14} className="shrink-0" />
              <span>{t('cloudSync.gitUnavailable')}</span>
            </div>
          ) : gitStatus && !gitStatus.isRepo ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[12px] flex-1 min-w-[200px]" style={{ color: 'var(--wb-text-secondary)' }}>
                {t('cloudSync.gitNotRepoDesc')}
              </p>
              <button
                type="button"
                disabled={gitBusyAction !== null}
                onClick={handleGitInit}
                className="wb-primary-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                {gitBusyAction === 'init' ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <FolderGit2 size={14} />
                )}
                <span>{t('cloudSync.gitInitBtn')}</span>
              </button>
            </div>
          ) : gitStatus ? (
            <>
              {/* Branch, Remote & Working Tree Status */}
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <span
                  className="px-2.5 py-1 rounded-chip font-mono font-semibold flex items-center gap-1.5"
                  style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
                >
                  <GitBranch size={13} />
                  <span>
                    {t('cloudSync.gitBranchLabel')}: {gitStatus.branch || 'HEAD'}
                  </span>
                </span>

                <span
                  className="px-2.5 py-1 rounded-chip font-medium"
                  style={{
                    background: gitStatus.clean
                      ? 'rgba(16, 185, 129, 0.12)'
                      : 'rgba(245, 158, 11, 0.14)',
                    color: gitStatus.clean ? '#10b981' : '#d97706'
                  }}
                >
                  {gitStatus.clean
                    ? t('cloudSync.gitCleanBadge')
                    : t('cloudSync.gitDirtyCounts', {
                        staged: gitStatus.staged.length,
                        modified: gitStatus.modified.length,
                        untracked: gitStatus.untracked.length
                      })}
                </span>

                {(gitStatus.ahead > 0 || gitStatus.behind > 0) && (
                  <span
                    className="px-2.5 py-1 rounded-chip font-mono"
                    style={{
                      background: 'var(--wb-surface-muted)',
                      color: 'var(--wb-text-secondary)'
                    }}
                  >
                    {t('cloudSync.gitAheadBehind', {
                      ahead: gitStatus.ahead,
                      behind: gitStatus.behind
                    })}
                  </span>
                )}
              </div>

              <div className="text-[11.5px] font-mono truncate" style={{ color: 'var(--wb-text-muted)' }}>
                {t('cloudSync.gitRemoteLabel')}:{' '}
                {gitStatus.remoteUrl || t('cloudSync.gitNoRemote')}
              </div>

              {/* Pull & Commit/Push Controls */}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={commitMessage}
                  onChange={(e) => setCommitMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if (isImeComposingKeyEvent(e)) return;
                    if (e.key === 'Enter' && !gitBusyAction) {
                      e.preventDefault();
                      e.stopPropagation();
                      void handleGitCommitAndPush();
                    }
                  }}
                  placeholder={t('cloudSync.gitCommitPlaceholder')}
                  className="wb-input flex-1 min-w-[200px] h-9 px-2.5 rounded-ctl text-[12.5px]"
                />
                <button
                  type="button"
                  disabled={gitBusyAction !== null || !gitStatus.remoteUrl}
                  onClick={handleGitPull}
                  className="wb-secondary-btn h-9 px-3 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                >
                  {gitBusyAction === 'pull' ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Download size={14} />
                  )}
                  <span>
                    {gitBusyAction === 'pull'
                      ? t('cloudSync.gitPulling')
                      : t('cloudSync.gitPullBtn')}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={gitBusyAction !== null}
                  onClick={handleGitCommitAndPush}
                  className="wb-primary-btn h-9 px-3.5 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                >
                  {gitBusyAction === 'commit' ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Upload size={14} />
                  )}
                  <span>
                    {gitBusyAction === 'commit'
                      ? t('cloudSync.gitCommitting')
                      : gitStatus.remoteUrl
                        ? t('cloudSync.gitCommitPushBtn')
                        : t('cloudSync.gitCommitOnlyBtn')}
                  </span>
                </button>
              </div>

              {gitFeedback && (
                <div
                  className="text-[12px] flex items-center gap-1.5 px-2.5 py-1.5 rounded-ctl"
                  style={{
                    background: gitFeedback.ok
                      ? 'rgba(16, 185, 129, 0.1)'
                      : 'rgba(239, 68, 68, 0.1)',
                    color: gitFeedback.ok ? '#10b981' : '#ef4444'
                  }}
                >
                  {gitFeedback.ok ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
                  <span className="break-all">{gitFeedback.text}</span>
                </div>
              )}

              {/* Compact Recent Commits List */}
              <div className="flex flex-col gap-1.5 pt-1">
                <div
                  className="text-[12px] font-semibold flex items-center gap-1.5"
                  style={{ color: 'var(--wb-text-secondary)' }}
                >
                  <GitCommitHorizontal size={14} />
                  <span>{t('cloudSync.gitRecentCommits')}</span>
                </div>
                {gitCommits.length === 0 ? (
                  <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('cloudSync.gitNoCommits')}
                  </div>
                ) : (
                  <div
                    className="rounded-ctl border divide-y overflow-hidden"
                    style={{
                      borderColor: 'var(--wb-border)',
                      background: 'var(--wb-surface-muted)'
                    }}
                  >
                    {gitCommits.map((commit) => (
                      <div
                        key={commit.hash}
                        className="px-2.5 py-1.5 flex items-center gap-2 text-[12px]"
                        style={{ borderColor: 'var(--wb-border)' }}
                      >
                        <span
                          className="font-mono text-[11px] px-1.5 py-0.5 rounded-chip shrink-0"
                          style={{
                            background: 'var(--wb-accent-soft)',
                            color: 'var(--wb-accent)'
                          }}
                        >
                          {commit.shortHash}
                        </span>
                        <span className="flex-1 min-w-0 truncate font-medium">
                          {commit.message}
                        </span>
                        <span
                          className="text-[11px] shrink-0 hidden sm:inline"
                          style={{ color: 'var(--wb-text-muted)' }}
                        >
                          {commit.author}
                        </span>
                        <span
                          className="text-[11px] shrink-0 font-mono"
                          style={{ color: 'var(--wb-text-muted)' }}
                        >
                          {formatDate(commit.date)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
