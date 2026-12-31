import { app, BrowserWindow, ipcMain, nativeTheme, screen } from 'electron';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { registerAIHandlers } from './ipc/aiHandlers';
import { registerCloudSyncHandlers } from './ipc/cloudSyncHandlers';
import { registerExportHandlers } from './ipc/exportHandlers';
import { registerFileHandlers } from './ipc/fileHandlers';
import { registerMarkerHandlers } from './ipc/markerHandlers';
import { registerPluginHandlers } from './ipc/pluginHandlers';
import { registerRemoteServerHandlers } from './ipc/remoteServerHandlers';
import { registerSyncEngineHandlers } from './ipc/syncEngineHandlers';
import { registerUpdateHandlers } from './ipc/updateHandlers';
import { resolveSystemElectronLocale, setElectronLocale } from './i18n';
import { buildApplicationMenu, type ElectronLocaleId } from './menu';
import {
  isElectronModalKind,
  MAC_WINDOW_TITLEBAR_OPTIONS,
  ModalWindowManager,
  syncMacTrafficLightPosition
} from './windowManager';

let mainWindow: BrowserWindow | null = null;
let pendingOpenFile: string | null = null;
let pendingDeepLink: string | null = null;
let allowWindowClose = false;
let quitRequested = false;
let currentLocale: ElectronLocaleId = 'zh-CN';
const windowManager = new ModalWindowManager(() => mainWindow);

function isUsableWindow(win: BrowserWindow | null | undefined): win is BrowserWindow {
  return Boolean(win && !win.isDestroyed());
}

function safeSend(win: BrowserWindow | null | undefined, channel: string, ...args: unknown[]): void {
  if (isUsableWindow(win) && !win.webContents.isDestroyed()) {
    win.webContents.send(channel, ...args);
  }
}

function extractFileArg(argv: string[]): string | null {
  const exts = ['.mm', '.xmind', '.mmap', '.opml', '.canvas', '.md', '.mmd', '.mermaid', '.mfenc'];
  for (const arg of argv) {
    if (!arg || arg.startsWith('-')) continue;
    const lower = arg.toLowerCase();
    if (exts.some((ext) => lower.endsWith(ext)) && existsSync(arg)) {
      return arg;
    }
  }
  return null;
}

function extractDeepLinkArg(argv: string[]): string | null {
  for (const arg of argv) {
    if (typeof arg === 'string' && arg.toLowerCase().startsWith('mindflowy://')) {
      return arg;
    }
  }
  return null;
}

function sendDeepLink(url: string): void {
  if (isUsableWindow(mainWindow)) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    safeSend(mainWindow, 'app:open-deep-link', url);
  } else {
    pendingDeepLink = url;
    if (app.isReady()) {
      allowWindowClose = false;
      createWindow();
    }
  }
}

function sendOpenFile(filePath: string): void {
  if (isUsableWindow(mainWindow)) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    safeSend(mainWindow, 'app:open-file', filePath);
  } else {
    pendingOpenFile = filePath;
    if (app.isReady()) {
      allowWindowClose = false;
      createWindow();
    }
  }
}

function createWindow(): void {
  const isMac = process.platform === 'darwin';
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const defaultWidth = Math.min(1440, Math.max(1180, workArea.width - 60));
  const defaultHeight = Math.min(900, Math.max(740, workArea.height - 60));
  const win = new BrowserWindow({
    width: defaultWidth,
    height: defaultHeight,
    minWidth: 960,
    minHeight: 620,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#141519' : '#f5f5f7',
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
  mainWindow = win;

  win.once('ready-to-show', () => {
    if (!isUsableWindow(win)) return;
    win.show();
    if (pendingOpenFile) {
      const target = pendingOpenFile;
      pendingOpenFile = null;
      safeSend(win, 'app:open-file', target);
    }
    if (pendingDeepLink) {
      const link = pendingDeepLink;
      pendingDeepLink = null;
      safeSend(win, 'app:open-deep-link', link);
    }
  });

  win.on('maximize', () => safeSend(win, 'win:maximized-changed', true));
  win.on('unmaximize', () => safeSend(win, 'win:maximized-changed', false));
  win.on('enter-full-screen', () => safeSend(win, 'win:fullscreen-changed', true));
  win.on('leave-full-screen', () => {
    syncMacTrafficLightPosition(win);
    safeSend(win, 'win:fullscreen-changed', false);
  });
  win.on('restore', () => syncMacTrafficLightPosition(win));

  win.on('close', (e) => {
    if (allowWindowClose || !isUsableWindow(win) || win.webContents.isDestroyed()) return;
    e.preventDefault();
    safeSend(win, 'app:before-close');
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
    windowManager.closeAllModalWindows();
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  buildApplicationMenu(win, currentLocale);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  pendingOpenFile = extractFileArg(process.argv);
  pendingDeepLink = extractDeepLinkArg(process.argv);

  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient('mindflowy', process.execPath, [path.resolve(process.argv[1])]);
  } else {
    app.setAsDefaultProtocolClient('mindflowy');
  }

  app.on('second-instance', (_event, argv) => {
    const deepLink = extractDeepLinkArg(argv);
    if (deepLink) {
      sendDeepLink(deepLink);
      return;
    }
    const filePath = extractFileArg(argv);
    if (filePath) {
      sendOpenFile(filePath);
    } else if (isUsableWindow(mainWindow)) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    } else if (app.isReady()) {
      allowWindowClose = false;
      createWindow();
    }
  });

  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    sendOpenFile(filePath);
  });

  app.on('open-url', (event, url) => {
    event.preventDefault();
    if (url.toLowerCase().startsWith('mindflowy://')) {
      sendDeepLink(url);
    }
  });

  app.whenReady().then(() => {
    currentLocale = resolveSystemElectronLocale(app.getLocale());
    setElectronLocale(currentLocale);
    windowManager.updateLocale(currentLocale);

    registerFileHandlers(() => mainWindow);
    registerMarkerHandlers();
    registerExportHandlers(() => mainWindow);
    registerPluginHandlers();
    registerAIHandlers(() => mainWindow);
    registerRemoteServerHandlers(() => mainWindow);
    registerSyncEngineHandlers();
    registerCloudSyncHandlers();
    registerUpdateHandlers();

    const resolveSenderWin = (evt: Electron.IpcMainInvokeEvent): BrowserWindow | null => {
      const senderWin = BrowserWindow.fromWebContents(evt.sender);
      if (isUsableWindow(senderWin)) return senderWin;
      return isUsableWindow(mainWindow) ? mainWindow : null;
    };

    ipcMain.handle('win:minimize', (evt) => resolveSenderWin(evt)?.minimize());
    ipcMain.handle('win:maximizeToggle', (evt) => {
      const win = resolveSenderWin(evt);
      if (!win) return false;
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
      return win.isMaximized();
    });
    ipcMain.handle('win:close', (evt) => resolveSenderWin(evt)?.close());
    ipcMain.handle('win:isMaximized', (evt) => Boolean(resolveSenderWin(evt)?.isMaximized()));
    ipcMain.handle('win:isFullScreen', (evt) => Boolean(resolveSenderWin(evt)?.isFullScreen()));
    ipcMain.handle('app:get-platform', () => process.platform);

    ipcMain.handle(
      'modal-win:open',
      (_evt, modalKind: string, params?: Record<string, string | undefined>) => {
        if (isElectronModalKind(modalKind)) {
          windowManager.openModalWindow(modalKind, params);
        }
      }
    );
    ipcMain.handle('modal-win:close', (_evt, modalKind: string) => {
      if (isElectronModalKind(modalKind)) {
        windowManager.closeModalWindow(modalKind);
      }
    });
    ipcMain.handle('modal-win:list', () => windowManager.getOpenModalKinds());
    ipcMain.handle('win:broadcast-sync', (evt, message: unknown) => {
      windowManager.broadcastSync(evt.sender.id, message);
    });
    ipcMain.handle('win:dispatch-main-action', (_evt, action: unknown) => {
      windowManager.dispatchToMain(action);
    });

    ipcMain.handle(
      'app:set-appearance',
      (_evt, mode: 'system' | 'light' | 'dark', resolved: 'light' | 'dark') => {
        if (mode === 'system' || mode === 'light' || mode === 'dark') {
          nativeTheme.themeSource = mode;
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setBackgroundColor(resolved === 'dark' ? '#141519' : '#f5f5f7');
        }
        windowManager.updateAppearance(resolved);
      }
    );

    ipcMain.handle('app:set-locale', (_evt, locale: ElectronLocaleId) => {
      if (locale === 'zh-CN' || locale === 'en' || locale === 'zh-TW' || locale === 'ja') {
        currentLocale = locale;
        setElectronLocale(locale);
        if (mainWindow && !mainWindow.isDestroyed()) {
          buildApplicationMenu(mainWindow, locale);
        }
        windowManager.updateLocale(locale);
      }
    });

    app.on('before-quit', () => {
      quitRequested = true;
    });

    ipcMain.handle('win:focus-main', () => {
      if (!isUsableWindow(mainWindow)) return;
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    });

    ipcMain.handle('app:cancel-close', () => {
      quitRequested = false;
    });

    ipcMain.handle('app:force-close', () => {
      if (!isUsableWindow(mainWindow)) return;
      allowWindowClose = true;
      windowManager.closeAllModalWindows();
      const shouldQuit = quitRequested;
      quitRequested = false;
      mainWindow.close();
      if (shouldQuit) {
        app.quit();
      }
    });

    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        allowWindowClose = false;
        createWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
