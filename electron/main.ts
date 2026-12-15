import { app, BrowserWindow, dialog, ipcMain, nativeTheme, screen } from 'electron';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { registerAIHandlers } from './ipc/aiHandlers';
import { registerExportHandlers } from './ipc/exportHandlers';
import { registerFileHandlers } from './ipc/fileHandlers';
import { registerMarkerHandlers } from './ipc/markerHandlers';
import { registerPluginHandlers } from './ipc/pluginHandlers';
import { registerRemoteServerHandlers } from './ipc/remoteServerHandlers';
import { registerSyncEngineHandlers } from './ipc/syncEngineHandlers';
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
let currentLocale: ElectronLocaleId = 'zh-CN';
const windowManager = new ModalWindowManager(() => mainWindow);

const CLOSE_DIALOG_STRINGS: Record<
  ElectronLocaleId,
  { save: string; discard: string; cancel: string; title: string; message: string; detail: string }
> = {
  'zh-CN': {
    save: '保存并关闭',
    discard: '不保存直接关闭',
    cancel: '取消',
    title: '未保存的更改',
    message: '当前思维导图有未保存的更改，是否在关闭前保存？',
    detail: '选择“不保存直接关闭”将丢失自上次保存以来的修改。'
  },
  en: {
    save: 'Save & Close',
    discard: 'Discard & Close',
    cancel: 'Cancel',
    title: 'Unsaved Changes',
    message: 'The current mind map has unsaved changes. Save before closing?',
    detail: 'Choosing "Discard & Close" will permanently lose modifications made since your last save.'
  },
  'zh-TW': {
    save: '儲存並關閉',
    discard: '不儲存直接關閉',
    cancel: '取消',
    title: '未儲存的變更',
    message: '目前心智圖有未儲存的變更，是否在關閉前儲存？',
    detail: '選擇「不儲存直接關閉」將遺失自上次儲存以來的修改。'
  },
  ja: {
    save: '保存して閉じる',
    discard: '保存せずに閉じる',
    cancel: 'キャンセル',
    title: '未保存の変更',
    message: '現在のマインドマップには未保存の変更があります。閉じる前に保存しますか？',
    detail: '「保存せずに閉じる」を選択すると、前回の保存以降の編集内容が失われます。'
  }
};

function isUsableWindow(win: BrowserWindow | null | undefined): win is BrowserWindow {
  return Boolean(win && !win.isDestroyed());
}

function safeSend(win: BrowserWindow | null | undefined, channel: string, ...args: unknown[]): void {
  if (isUsableWindow(win) && !win.webContents.isDestroyed()) {
    win.webContents.send(channel, ...args);
  }
}

function extractFileArg(argv: string[]): string | null {
  const exts = ['.mm', '.xmind', '.mmap', '.opml', '.md', '.mmd', '.mermaid', '.mfenc'];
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
    registerFileHandlers(() => mainWindow);
    registerMarkerHandlers();
    registerExportHandlers(() => mainWindow);
    registerPluginHandlers();
    registerAIHandlers(() => mainWindow);
    registerRemoteServerHandlers(() => mainWindow);
    registerSyncEngineHandlers();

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
        if (mainWindow && !mainWindow.isDestroyed()) {
          buildApplicationMenu(mainWindow, locale);
        }
        windowManager.updateLocale(locale);
      }
    });

    ipcMain.handle('app:force-close', () => {
      if (!isUsableWindow(mainWindow)) return;
      allowWindowClose = true;
      mainWindow.close();
    });

    ipcMain.handle('app:confirm-close', async (_evt, isDirty: boolean): Promise<'save' | 'discard' | 'cancel'> => {
      if (!isUsableWindow(mainWindow)) return 'cancel';
      const targetWin = mainWindow;
      if (!isDirty) {
        allowWindowClose = true;
        targetWin.close();
        return 'discard';
      }
      const d = CLOSE_DIALOG_STRINGS[currentLocale] || CLOSE_DIALOG_STRINGS['zh-CN'];
      const res = await dialog.showMessageBox(targetWin, {
        type: 'warning',
        buttons: [d.save, d.discard, d.cancel],
        defaultId: 0,
        cancelId: 2,
        title: d.title,
        message: d.message,
        detail: d.detail
      });
      if (!isUsableWindow(targetWin)) return 'cancel';
      if (res.response === 0) {
        return 'save';
      }
      if (res.response === 1) {
        allowWindowClose = true;
        targetWin.close();
        return 'discard';
      }
      return 'cancel';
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
