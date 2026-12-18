import { create } from 'zustand';
import {
  GITHUB_RELEASES_API,
  GITHUB_RELEASES_URL,
  parseGitHubRelease,
  type AppUpdateState
} from '../core/meta/githubUpdater';
import { APP_LICENSE_INFO } from '../core/meta/openSourceLicenses';

const AUTO_CHECK_PREF_KEY = 'mf_auto_check_updates';
const SKIPPED_VERSION_KEY = 'mf_skipped_update_version';

function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return fallback;
  } catch {
    return fallback;
  }
}

function readStringPref(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePref(key: string, value: string | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // ignore storage errors
  }
}

function detectWebPlatform(): string {
  if (typeof navigator === 'undefined') return 'web';
  const ua = `${navigator.platform || ''} ${navigator.userAgent || ''}`;
  if (/Mac|Darwin/i.test(ua)) return 'darwin';
  if (/Win/i.test(ua)) return 'win32';
  if (/Linux/i.test(ua)) return 'linux';
  return 'web';
}

const DEFAULT_UPDATE_STATE: AppUpdateState = {
  status: 'idle',
  currentVersion: APP_LICENSE_INFO.version,
  platform: detectWebPlatform(),
  arch: 'x64',
  canSelfDownload: false,
  latestRelease: null,
  downloadProgress: null,
  downloadedFilePath: null,
  lastCheckedAt: null,
  error: null
};

interface UpdateStoreState {
  updateState: AppUpdateState;
  autoCheckUpdates: boolean;
  skippedVersion: string | null;

  initUpdateListener: () => () => void;
  setAutoCheckUpdates: (enabled: boolean) => void;
  skipVersion: (version: string | null) => void;
  checkForUpdates: () => Promise<AppUpdateState>;
  downloadUpdate: () => Promise<AppUpdateState>;
  cancelDownload: () => Promise<void>;
  installUpdate: () => Promise<{ ok: boolean; error?: string; launchedPath?: string }>;
  revealDownloaded: () => Promise<void>;
  openReleasePage: () => Promise<void>;
}

export const useUpdateStore = create<UpdateStoreState>((set, get) => ({
  updateState: DEFAULT_UPDATE_STATE,
  autoCheckUpdates: readBoolPref(AUTO_CHECK_PREF_KEY, true),
  skippedVersion: readStringPref(SKIPPED_VERSION_KEY),

  initUpdateListener: () => {
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    if (!api?.updateGetState) {
      return () => {};
    }

    void api
      .updateGetState()
      .then((state) => {
        if (state) set({ updateState: state });
      })
      .catch(() => {});

    const unsub = api.onUpdateStateChanged?.((next) => {
      set({ updateState: next });
    });

    return () => {
      unsub?.();
    };
  },

  setAutoCheckUpdates: (enabled) => {
    writePref(AUTO_CHECK_PREF_KEY, enabled ? 'true' : 'false');
    set({ autoCheckUpdates: enabled });
  },

  skipVersion: (version) => {
    writePref(SKIPPED_VERSION_KEY, version);
    set({ skippedVersion: version });
  },

  checkForUpdates: async () => {
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    if (api?.updateCheck) {
      set((s) => ({
        updateState: { ...s.updateState, status: 'checking', error: null }
      }));
      try {
        const next = await api.updateCheck();
        set({ updateState: next });
        return next;
      } catch (err) {
        const fallback: AppUpdateState = {
          ...get().updateState,
          status: 'error',
          lastCheckedAt: new Date().toISOString(),
          error: err instanceof Error ? err.message : String(err)
        };
        set({ updateState: fallback });
        return fallback;
      }
    }

    // Web / self-hosted fallback: query GitHub Releases API directly
    const cur = get().updateState;
    set({
      updateState: { ...cur, status: 'checking', error: null }
    });
    try {
      const resp = await fetch(GITHUB_RELEASES_API, {
        headers: { Accept: 'application/vnd.github+json' }
      });
      const nowIso = new Date().toISOString();
      if (resp.status === 404) {
        const next: AppUpdateState = {
          ...get().updateState,
          status: 'up-to-date',
          latestRelease: null,
          lastCheckedAt: nowIso,
          error: null
        };
        set({ updateState: next });
        return next;
      }
      if (!resp.ok) {
        throw new Error(`GitHub API HTTP ${resp.status}`);
      }
      const raw: unknown = await resp.json();
      const parsed = parseGitHubRelease(raw, cur.currentVersion, cur.platform, cur.arch);
      const next: AppUpdateState = {
        ...get().updateState,
        status: parsed ? (parsed.hasUpdate ? 'available' : 'up-to-date') : 'error',
        latestRelease: parsed,
        lastCheckedAt: nowIso,
        error: parsed ? null : 'Invalid GitHub release payload.'
      };
      set({ updateState: next });
      return next;
    } catch (err) {
      const next: AppUpdateState = {
        ...get().updateState,
        status: 'error',
        lastCheckedAt: new Date().toISOString(),
        error: err instanceof Error ? err.message : String(err)
      };
      set({ updateState: next });
      return next;
    }
  },

  downloadUpdate: async () => {
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    if (api?.updateDownload) {
      const next = await api.updateDownload();
      set({ updateState: next });
      return next;
    }
    await get().openReleasePage();
    return get().updateState;
  },

  cancelDownload: async () => {
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    if (api?.updateCancelDownload) {
      const next = await api.updateCancelDownload();
      set({ updateState: next });
    }
  },

  installUpdate: async () => {
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    if (api?.updateInstall) {
      return await api.updateInstall();
    }
    await get().openReleasePage();
    return { ok: true };
  },

  revealDownloaded: async () => {
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    await api?.updateRevealDownloaded?.();
  },

  openReleasePage: async () => {
    const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
    if (api?.updateOpenReleasePage) {
      await api.updateOpenReleasePage();
      return;
    }
    const url = get().updateState.latestRelease?.htmlUrl || GITHUB_RELEASES_URL;
    if (typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }
}));
