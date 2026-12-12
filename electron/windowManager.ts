import { app, BrowserWindow, nativeTheme, screen } from 'electron';
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ElectronLocaleId } from './menu';

export type ElectronModalKind =
  | 'settings'
  | 'shortcuts'
  | 'licenses'
  | 'pluginManager'
  | 'markerStudio'
  | 'home';

interface ModalWindowSpec {
  defaultWidth: number;
  defaultHeight: number;
  minWidth: number;
  minHeight: number;
  titles: Record<ElectronLocaleId, string>;
}

const MODAL_WINDOW_SPECS: Record<ElectronModalKind, ModalWindowSpec> = {
  settings: {
    defaultWidth: 920,
    defaultHeight: 720,
    minWidth: 720,
    minHeight: 540,
    titles: {
      'zh-CN': '设置 — MindFlowy',
      en: 'Settings — MindFlowy',
      'zh-TW': '設定 — MindFlowy',
      ja: '設定 — MindFlowy'
    }
  },
  home: {
    defaultWidth: 1040,
    defaultHeight: 760,
    minWidth: 760,
    minHeight: 560,
    titles: {
      'zh-CN': '工作区主页 — MindFlowy',
      en: 'Workspace Home — MindFlowy',
      'zh-TW': '工作區首頁 — MindFlowy',
      ja: 'ワークスペースホーム — MindFlowy'
    }
  },
  licenses: {
    defaultWidth: 880,
    defaultHeight: 700,
    minWidth: 640,
    minHeight: 480,
    titles: {
      'zh-CN': '开源许可与协议 — MindFlowy',
      en: 'Open Source Licenses — MindFlowy',
      'zh-TW': '開源授權與協議 — MindFlowy',
      ja: 'オープンソースライセンス — MindFlowy'
    }
  },
  markerStudio: {
    defaultWidth: 820,
    defaultHeight: 640,
    minWidth: 680,
    minHeight: 520,
    titles: {
      'zh-CN': '自定义标记工作室 — MindFlowy',
      en: 'Custom Marker Studio — MindFlowy',
      'zh-TW': '自訂標記工作室 — MindFlowy',
      ja: 'カスタムマーカースタジオ — MindFlowy'
    }
  },
  pluginManager: {
    defaultWidth: 720,
    defaultHeight: 620,
    minWidth: 560,
    minHeight: 460,
    titles: {
      'zh-CN': '插件管理中心 — MindFlowy',
      en: 'Plugin Manager — MindFlowy',
      'zh-TW': '外掛管理中心 — MindFlowy',
      ja: 'プラグイン管理 — MindFlowy'
    }
  },
  shortcuts: {
    defaultWidth: 640,
    defaultHeight: 640,
    minWidth: 520,
    minHeight: 440,
    titles: {
      'zh-CN': '快捷键速查 — MindFlowy',
      en: 'Keyboard Shortcuts — MindFlowy',
      'zh-TW': '快捷鍵速查 — MindFlowy',
      ja: 'キーボードショートカット — MindFlowy'
    }
  }
};

export const MAC_WINDOW_TITLEBAR_OPTIONS = {
  titleBarStyle: 'hidden' as const,
  trafficLightPosition: { x: 18, y: 19 }
};

export function syncMacTrafficLightPosition(win: BrowserWindow): void {
  if (process.platform !== 'darwin' || win.isDestroyed()) return;
  if (typeof win.setWindowButtonPosition === 'function') {
    win.setWindowButtonPosition(MAC_WINDOW_TITLEBAR_OPTIONS.trafficLightPosition);
  }
}

export function isElectronModalKind(value: string): value is ElectronModalKind {
  return value in MODAL_WINDOW_SPECS;
}

interface StoredWindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
}

function getBoundsStorePath(): string {
  return path.join(app.getPath('userData'), 'window-bounds.json');
}

function loadBoundsStore(): Record<string, StoredWindowBounds> {
  try {
    const raw = readFileSync(getBoundsStorePath(), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, StoredWindowBounds>) : {};
  } catch {
    return {};
  }
}

function isRectVisibleOnAnyDisplay(bounds: { x: number; y: number; width: number; height: number }): boolean {
  const displays = screen.getAllDisplays();
  for (const d of displays) {
    const area = d.workArea;
    const overlapW =
      Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x);
    const overlapH =
      Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y);
    if (overlapW >= 120 && overlapH >= 60) {
      return true;
    }
  }
  return false;
}

export class ModalWindowManager {
  private modalWindows = new Map<ElectronModalKind, BrowserWindow>();
  private boundsCache: Record<string, StoredWindowBounds> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private resolvedTheme: 'light' | 'dark' = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  private locale: ElectronLocaleId = 'zh-CN';
  private getMainWindow: () => BrowserWindow | null;

  constructor(getMainWindow: () => BrowserWindow | null) {
    this.getMainWindow = getMainWindow;
  }

  private ensureBoundsCache(): Record<string, StoredWindowBounds> {
    if (!this.boundsCache) {
      this.boundsCache = loadBoundsStore();
    }
    return this.boundsCache;
  }

  private scheduleSaveBounds(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      const cache = this.boundsCache;
      if (!cache) return;
      const target = getBoundsStorePath();
      void mkdir(path.dirname(target), { recursive: true })
        .then(() => writeFile(target, JSON.stringify(cache, null, 2), 'utf8'))
        .catch(() => {
          // ignore persistence failure
        });
    }, 250);
  }

  getOpenModalKinds(): ElectronModalKind[] {
    const open: ElectronModalKind[] = [];
    for (const [kind, win] of this.modalWindows.entries()) {
      if (!win.isDestroyed()) open.push(kind);
    }
    return open;
  }

  private notifyOpenModalsChanged(): void {
    const mainWin = this.getMainWindow();
    if (mainWin && !mainWin.isDestroyed() && !mainWin.webContents.isDestroyed()) {
      mainWin.webContents.send('win:open-modals-changed', this.getOpenModalKinds());
    }
  }

  openModalWindow(kind: ElectronModalKind, params?: Record<string, string | undefined>): void {
    const existing = this.modalWindows.get(kind);
    if (existing && !existing.isDestroyed()) {
      if (existing.isMinimized()) existing.restore();
      existing.show();
      existing.focus();
      if (params && Object.keys(params).length > 0 && !existing.webContents.isDestroyed()) {
        existing.webContents.send('modal-window:params', params);
      }
      return;
    }

    const spec = MODAL_WINDOW_SPECS[kind];
    const cache = this.ensureBoundsCache();
    const saved = cache[kind];

    let width = spec.defaultWidth;
    let height = spec.defaultHeight;
    let x: number | undefined;
    let y: number | undefined;

    if (saved && typeof saved.width === 'number' && typeof saved.height === 'number') {
      width = Math.max(spec.minWidth, Math.round(saved.width));
      height = Math.max(spec.minHeight, Math.round(saved.height));
      if (
        typeof saved.x === 'number' &&
        typeof saved.y === 'number' &&
        isRectVisibleOnAnyDisplay({ x: saved.x, y: saved.y, width, height })
      ) {
        x = Math.round(saved.x);
        y = Math.round(saved.y);
      }
    }

    // Offset slightly from main window center if no saved position
    if (x === undefined || y === undefined) {
      const mainWin = this.getMainWindow();
      if (mainWin && !mainWin.isDestroyed()) {
        const mb = mainWin.getBounds();
        const candX = Math.round(mb.x + (mb.width - width) / 2);
        const candY = Math.round(mb.y + (mb.height - height) / 2);
        if (isRectVisibleOnAnyDisplay({ x: candX, y: candY, width, height })) {
          x = candX;
          y = candY;
        }
      }
    }

    const isMac = process.platform === 'darwin';
    const win = new BrowserWindow({
      width,
      height,
      minWidth: spec.minWidth,
      minHeight: spec.minHeight,
      ...(x !== undefined && y !== undefined ? { x, y } : { center: true }),
      show: false,
      resizable: true,
      minimizable: true,
      maximizable: true,
      title: spec.titles[this.locale] || spec.titles['zh-CN'],
      backgroundColor: this.resolvedTheme === 'dark' ? '#141519' : '#f5f5f7',
      ...(isMac
        ? MAC_WINDOW_TITLEBAR_OPTIONS
        : {
            frame: false
          }),
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });

    this.modalWindows.set(kind, win);
    this.notifyOpenModalsChanged();

    const recordBounds = () => {
      if (win.isDestroyed() || win.isMinimized() || win.isMaximized() || win.isFullScreen()) {
        return;
      }
      const b = win.getBounds();
      this.ensureBoundsCache()[kind] = {
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height
      };
      this.scheduleSaveBounds();
    };

    win.on('resized', recordBounds);
    win.on('moved', recordBounds);
    win.on('maximize', () => {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send('win:maximized-changed', true);
      }
    });
    win.on('unmaximize', () => {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send('win:maximized-changed', false);
      }
    });
    win.on('enter-full-screen', () => {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send('win:fullscreen-changed', true);
      }
    });
    win.on('leave-full-screen', () => {
      syncMacTrafficLightPosition(win);
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send('win:fullscreen-changed', false);
      }
    });
    win.on('restore', () => {
      syncMacTrafficLightPosition(win);
    });

    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) {
        win.show();
        win.focus();
      }
    });

    win.on('closed', () => {
      if (this.modalWindows.get(kind) === win) {
        this.modalWindows.delete(kind);
        this.notifyOpenModalsChanged();
      }
    });

    const query: Record<string, string> = {
      window: 'modal',
      modal: kind
    };
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (typeof v === 'string' && v.length > 0) {
          query[k] = v;
        }
      }
    }

    if (process.env.ELECTRON_RENDERER_URL) {
      const url = new URL(process.env.ELECTRON_RENDERER_URL);
      for (const [k, v] of Object.entries(query)) {
        url.searchParams.set(k, v);
      }
      void win.loadURL(url.toString());
    } else {
      void win.loadFile(path.join(__dirname, '../renderer/index.html'), { query });
    }
  }

  closeModalWindow(kind: ElectronModalKind): void {
    const win = this.modalWindows.get(kind);
    if (win && !win.isDestroyed()) {
      win.close();
    }
  }

  closeAllModalWindows(): void {
    for (const win of Array.from(this.modalWindows.values())) {
      if (!win.isDestroyed()) {
        win.close();
      }
    }
    this.modalWindows.clear();
  }

  broadcastSync(senderWebContentsId: number, message: unknown): void {
    const targets: BrowserWindow[] = [];
    const mainWin = this.getMainWindow();
    if (mainWin && !mainWin.isDestroyed()) targets.push(mainWin);
    for (const win of this.modalWindows.values()) {
      if (!win.isDestroyed()) targets.push(win);
    }

    for (const win of targets) {
      if (!win.webContents.isDestroyed() && win.webContents.id !== senderWebContentsId) {
        win.webContents.send('win:sync-state', message);
      }
    }
  }

  dispatchToMain(action: unknown): void {
    const mainWin = this.getMainWindow();
    if (!mainWin || mainWin.isDestroyed() || mainWin.webContents.isDestroyed()) return;
    if (mainWin.isMinimized()) mainWin.restore();
    mainWin.show();
    mainWin.focus();
    mainWin.webContents.send('win:main-action', action);
  }

  updateAppearance(resolved: 'light' | 'dark'): void {
    this.resolvedTheme = resolved;
    const bg = resolved === 'dark' ? '#141519' : '#f5f5f7';
    for (const win of this.modalWindows.values()) {
      if (!win.isDestroyed()) {
        win.setBackgroundColor(bg);
      }
    }
  }

  updateLocale(locale: ElectronLocaleId): void {
    this.locale = locale;
    for (const [kind, win] of this.modalWindows.entries()) {
      if (!win.isDestroyed()) {
        const spec = MODAL_WINDOW_SPECS[kind];
        win.setTitle(spec.titles[locale] || spec.titles['zh-CN']);
      }
    }
  }
}
