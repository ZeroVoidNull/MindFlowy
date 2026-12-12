import type { PlatformAdapter } from './adapter';
import { BrowserLocalPlatformAdapter } from './browserLocalAdapter';
import { ElectronPlatformAdapter } from './electronAdapter';
import { ServerPlatformAdapter } from './serverAdapter';

let activeAdapter: PlatformAdapter = new BrowserLocalPlatformAdapter();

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
        const info = (await res.json()) as { ok?: boolean; mode?: string; authRequired?: boolean };
        if (info.ok && info.mode === 'self-hosted') {
          activeAdapter = new ServerPlatformAdapter(Boolean(info.authRequired));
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
