import type { PlatformAdapter } from './adapter';
import { BrowserLocalPlatformAdapter } from './browserLocalAdapter';
import { ElectronPlatformAdapter } from './electronAdapter';
import type { RemoteHealthInfo, RemoteServerClient } from './remoteServerClient';
import { ServerPlatformAdapter } from './serverAdapter';

let activeAdapter: PlatformAdapter = new BrowserLocalPlatformAdapter();
let desktopRemoteClientProvider: (() => RemoteServerClient | null) | null = null;

export async function initPlatformAdapter(): Promise<PlatformAdapter> {
  if (typeof window !== 'undefined' && window.electronAPI) {
    const plat = await window.electronAPI.getPlatform();
    activeAdapter = new ElectronPlatformAdapter(window.electronAPI, plat);
    return activeAdapter;
  }

  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    try {
      const res = await fetch('/api/health');
      if (res.ok) {
        const info = (await res.json()) as Partial<RemoteHealthInfo>;
        if (info.ok && info.mode === 'self-hosted') {
          activeAdapter = new ServerPlatformAdapter(info);
          return activeAdapter;
        }
      }
    } catch {
      // Not backed by MindFlowy server -> fall back to static browser local adapter
    }
  }

  activeAdapter = new BrowserLocalPlatformAdapter();
  return activeAdapter;
}

export function getPlatformAdapter(): PlatformAdapter {
  return activeAdapter;
}

export function registerDesktopRemoteClientProvider(
  getter: () => RemoteServerClient | null
): void {
  desktopRemoteClientProvider = getter;
}

export function getActiveRemoteClient(): RemoteServerClient | null {
  if (activeAdapter instanceof ServerPlatformAdapter) {
    return activeAdapter.getRemoteClient();
  }
  return desktopRemoteClientProvider ? desktopRemoteClientProvider() : null;
}
