import { Menu, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';

export type ElectronLocaleId = 'zh-CN' | 'en' | 'zh-TW' | 'ja';

const MENU_LABELS: Record<
  ElectronLocaleId,
  {
    about: string;
    checkUpdates: string;
    preferences: string;
    hide: string;
    hideOthers: string;
    unhide: string;
    quit: string;
    file: string;
    home: string;
    quickSwitch: string;
    newBlank: string;
    fromTemplate: string;
    openLocal: string;
    chooseWorkspace: string;
    save: string;
    saveAs: string;
    history: string;
    exportDoc: string;
    closeDoc: string;
    edit: string;
    undo: string;
    redo: string;
    cut: string;
    copy: string;
    paste: string;
    searchReplace: string;
    insert: string;
    child: string;
    sibling: string;
    parent: string;
    floating: string;
    boundary: string;
    summary: string;
    relationship: string;
    ai: string;
    aiCopilot: string;
    aiGenerate: string;
    aiExpand: string;
    aiSettings: string;
    view: string;
    toggleSidebar: string;
    toggleOutline: string;
    fitCanvas: string;
    zoomReset: string;
    plugins: string;
    shortcuts: string;
    licenses: string;
    devTools: string;
  }
> = {
  'zh-CN': {
    about: '关于 MindFlowy',
    checkUpdates: '检查更新...',
    preferences: '偏好设置...',
    hide: '隐藏 MindFlowy',
    hideOthers: '隐藏其他',
    unhide: '全部显示',
    quit: '退出 MindFlowy',
    file: '文件',
    home: '文档库与欢迎主页',
    quickSwitch: '快速搜索切换文件...',
    newBlank: '新建空白导图',
    fromTemplate: '从模板新建...',
    openLocal: '打开本地文件 (.mm / .xmind)...',
    chooseWorkspace: '切换工作区目录...',
    save: '保存 (.mm)',
    saveAs: '另存为 (.mm)...',
    history: '历史版本快照...',
    exportDoc: '导出文档...',
    closeDoc: '关闭当前文档',
    edit: '编辑',
    undo: '撤销',
    redo: '重做',
    cut: '剪切',
    copy: '复制',
    paste: '粘贴',
    searchReplace: '查找与替换',
    insert: '插入',
    child: '子主题',
    sibling: '同级主题',
    parent: '父主题',
    floating: '自由主题',
    boundary: '外框',
    summary: '概要',
    relationship: '自由联系线',
    ai: 'AI 助手',
    aiCopilot: '打开 / 关闭 AI 助手',
    aiGenerate: 'AI 一键生成导图...',
    aiExpand: 'AI 发散选中节点子主题',
    aiSettings: 'AI 模型接入设置...',
    view: '视图',
    toggleSidebar: '显示 / 隐藏工作区侧边栏',
    toggleOutline: '切换 导图 / 大纲视图',
    fitCanvas: '适应画布居中',
    zoomReset: '重置缩放 100%',
    plugins: '插件管理',
    shortcuts: '键盘快捷键',
    licenses: '开源许可与协议',
    devTools: '开发者工具'
  },
  en: {
    about: 'About MindFlowy',
    checkUpdates: 'Check for Updates...',
    preferences: 'Settings...',
    hide: 'Hide MindFlowy',
    hideOthers: 'Hide Others',
    unhide: 'Show All',
    quit: 'Quit MindFlowy',
    file: 'File',
    home: 'Library & Welcome Home',
    quickSwitch: 'Quick File Switcher...',
    newBlank: 'New Blank Mind Map',
    fromTemplate: 'New from Template...',
    openLocal: 'Open Local File (.mm / .xmind)...',
    chooseWorkspace: 'Change Workspace Folder...',
    save: 'Save (.mm)',
    saveAs: 'Save As (.mm)...',
    history: 'Version Snapshots...',
    exportDoc: 'Export Document...',
    closeDoc: 'Close Current Document',
    edit: 'Edit',
    undo: 'Undo',
    redo: 'Redo',
    cut: 'Cut',
    copy: 'Copy',
    paste: 'Paste',
    searchReplace: 'Find & Replace',
    insert: 'Insert',
    child: 'Subtopic',
    sibling: 'Sibling Topic',
    parent: 'Parent Topic',
    floating: 'Floating Topic',
    boundary: 'Boundary',
    summary: 'Summary',
    relationship: 'Relationship',
    ai: 'AI',
    aiCopilot: 'Toggle AI Copilot',
    aiGenerate: 'Generate Mind Map with AI...',
    aiExpand: 'AI Expand Selected Topic',
    aiSettings: 'AI Model Settings...',
    view: 'View',
    toggleSidebar: 'Toggle Workspace Sidebar',
    toggleOutline: 'Toggle Mind Map / Outline',
    fitCanvas: 'Fit Map to Window',
    zoomReset: 'Reset Zoom 100%',
    plugins: 'Plugins',
    shortcuts: 'Keyboard Shortcuts',
    licenses: 'Open Source Licenses',
    devTools: 'Developer Tools'
  },
  'zh-TW': {
    about: '關於 MindFlowy',
    checkUpdates: '檢查更新...',
    preferences: '偏好設定...',
    hide: '隱藏 MindFlowy',
    hideOthers: '隱藏其他',
    unhide: '全部顯示',
    quit: '結束 MindFlowy',
    file: '檔案',
    home: '文件庫與歡迎首頁',
    quickSwitch: '快速搜尋切換檔案...',
    newBlank: '新增空白心智圖',
    fromTemplate: '從範本新增...',
    openLocal: '開啟本機檔案 (.mm / .xmind)...',
    chooseWorkspace: '切換工作區目錄...',
    save: '儲存 (.mm)',
    saveAs: '另存為 (.mm)...',
    history: '歷史版本快照...',
    exportDoc: '匯出文件...',
    closeDoc: '關閉目前文件',
    edit: '編輯',
    undo: '復原',
    redo: '重做',
    cut: '剪下',
    copy: '複製',
    paste: '貼上',
    searchReplace: '尋找與取代',
    insert: '插入',
    child: '子主題',
    sibling: '同層主題',
    parent: '父主題',
    floating: '自由主題',
    boundary: '外框',
    summary: '摘要',
    relationship: '自由關聯線',
    ai: 'AI 助手',
    aiCopilot: '開啟 / 關閉 AI 助手',
    aiGenerate: 'AI 一鍵生成心智圖...',
    aiExpand: 'AI 發散選取節點子主題',
    aiSettings: 'AI 模型接入設定...',
    view: '檢視',
    toggleSidebar: '顯示 / 隱藏工作區側邊欄',
    toggleOutline: '切換 心智圖 / 大綱檢視',
    fitCanvas: '適應畫布置中',
    zoomReset: '重設縮放 100%',
    plugins: '外掛管理',
    shortcuts: '鍵盤快速鍵',
    licenses: '開源授權與協議',
    devTools: '開發者工具'
  },
  ja: {
    about: 'MindFlowy について',
    checkUpdates: 'アップデートを確認...',
    preferences: '設定...',
    hide: 'MindFlowy を隠す',
    hideOthers: 'ほかを隠す',
    unhide: 'すべて表示',
    quit: 'MindFlowy を終了',
    file: 'ファイル',
    home: 'ライブラリとホーム',
    quickSwitch: 'クイックスイッチャー...',
    newBlank: '新規空白マップ',
    fromTemplate: 'テンプレートから新規作成...',
    openLocal: 'ローカルファイルを開く (.mm / .xmind)...',
    chooseWorkspace: 'ワークスペースフォルダを変更...',
    save: '保存 (.mm)',
    saveAs: '名前を付けて保存 (.mm)...',
    history: 'バージョン履歴...',
    exportDoc: 'エクスポート...',
    closeDoc: '現在のドキュメントを閉じる',
    edit: '編集',
    undo: '元に戻す',
    redo: 'やり直し',
    cut: '切り取り',
    copy: 'コピー',
    paste: '貼り付け',
    searchReplace: '検索と置換',
    insert: '挿入',
    child: 'サブトピック',
    sibling: '同階層トピック',
    parent: '親トピック',
    floating: 'フローティングトピック',
    boundary: '囲み枠',
    summary: 'サマリー',
    relationship: '関連線',
    ai: 'AI',
    aiCopilot: 'AI アシスタントを開閉',
    aiGenerate: 'AI マインドマップ自動生成...',
    aiExpand: '選択ノードを AI 展開',
    aiSettings: 'AI モデル設定...',
    view: '表示',
    toggleSidebar: 'ワークスペース欄を表示 / 非表示',
    toggleOutline: 'マップ / アウトライン切替',
    fitCanvas: '画面に合わせる',
    zoomReset: 'ズームを 100% にリセット',
    plugins: 'プラグイン管理',
    shortcuts: 'キーボードショートカット',
    licenses: 'オープンソースライセンス',
    devTools: '開発者ツール'
  }
};

export function buildApplicationMenu(
  win: BrowserWindow,
  locale: ElectronLocaleId = 'zh-CN'
): void {
  const m = MENU_LABELS[locale] || MENU_LABELS['zh-CN'];
  const send = (action: string) => {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send('menu:action', action);
    }
  };

  const isMac = process.platform === 'darwin';
  const isWin = process.platform === 'win32';
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: 'MindFlowy',
            submenu: [
              { role: 'about' as const, label: m.about },
              { label: m.checkUpdates, click: () => send('app:check-updates') },
              { type: 'separator' as const },
              { label: m.preferences, accelerator: 'CmdOrCtrl+,', click: () => send('view:settings') },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const, label: m.hide },
              { role: 'hideOthers' as const, label: m.hideOthers },
              { role: 'unhide' as const, label: m.unhide },
              { type: 'separator' as const },
              { role: 'quit' as const, label: m.quit }
            ]
          }
        ]
      : []),
    {
      label: m.file,
      submenu: [
        { label: m.home, accelerator: 'CmdOrCtrl+Shift+H', click: () => send('view:home') },
        { label: m.quickSwitch, accelerator: 'CmdOrCtrl+P', click: () => send('file:quick-switch') },
        { type: 'separator' },
        { label: m.newBlank, accelerator: 'CmdOrCtrl+N', click: () => send('file:new') },
        { label: m.fromTemplate, click: () => send('file:templates') },
        { label: m.openLocal, accelerator: 'CmdOrCtrl+O', click: () => send('file:open') },
        { label: m.chooseWorkspace, click: () => send('workspace:choose-root') },
        { type: 'separator' },
        { label: m.save, accelerator: 'CmdOrCtrl+S', click: () => send('file:save') },
        { label: m.saveAs, accelerator: 'CmdOrCtrl+Shift+S', click: () => send('file:save-as') },
        { label: m.history, click: () => send('file:history') },
        { type: 'separator' },
        { label: m.exportDoc, accelerator: 'CmdOrCtrl+E', click: () => send('file:export') },
        { type: 'separator' },
        {
          label: m.closeDoc,
          accelerator: 'CmdOrCtrl+W',
          click: (_item, focusedWindow) => {
            if (focusedWindow && focusedWindow !== win && !focusedWindow.isDestroyed()) {
              focusedWindow.close();
            } else {
              send('file:close');
            }
          }
        },
        ...(isMac ? [] : [{ type: 'separator' as const }, { role: 'quit' as const, label: m.quit }])
      ]
    },
    {
      label: m.edit,
      submenu: [
        { label: m.undo, accelerator: 'CmdOrCtrl+Z', click: () => send('edit:undo') },
        {
          label: m.redo,
          accelerator: isMac ? 'Cmd+Shift+Z' : isWin ? 'Ctrl+Y' : 'Ctrl+Shift+Z',
          click: () => send('edit:redo')
        },
        { type: 'separator' },
        { role: 'cut', label: m.cut },
        { role: 'copy', label: m.copy },
        { role: 'paste', label: m.paste },
        { label: m.searchReplace, accelerator: 'CmdOrCtrl+F', click: () => send('edit:search') }
      ]
    },
    {
      label: m.insert,
      submenu: [
        { label: m.child, click: () => send('insert:child') },
        { label: m.sibling, click: () => send('insert:sibling') },
        { label: m.parent, click: () => send('insert:parent') },
        { label: m.floating, click: () => send('insert:floating') },
        { type: 'separator' },
        { label: m.boundary, accelerator: 'CmdOrCtrl+B', click: () => send('insert:boundary') },
        { label: m.summary, accelerator: 'CmdOrCtrl+]', click: () => send('insert:summary') },
        { label: m.relationship, accelerator: 'CmdOrCtrl+L', click: () => send('insert:relationship') }
      ]
    },
    {
      label: m.ai,
      submenu: [
        { label: m.aiCopilot, accelerator: 'CmdOrCtrl+J', click: () => send('ai:copilot') },
        { label: m.aiGenerate, accelerator: 'CmdOrCtrl+Shift+G', click: () => send('ai:generate') },
        { label: m.aiExpand, click: () => send('ai:expand') },
        { type: 'separator' },
        { label: m.aiSettings, click: () => send('ai:settings') }
      ]
    },
    {
      label: m.view,
      submenu: [
        { label: m.toggleSidebar, accelerator: 'CmdOrCtrl+\\', click: () => send('view:toggle-workspace') },
        { label: m.toggleOutline, click: () => send('view:toggle-outline') },
        { label: m.fitCanvas, accelerator: 'CmdOrCtrl+1', click: () => send('view:fit') },
        { label: m.zoomReset, accelerator: 'CmdOrCtrl+0', click: () => send('view:zoom-reset') },
        { type: 'separator' },
        { label: m.plugins, click: () => send('view:plugins') },
        { label: m.preferences, accelerator: 'CmdOrCtrl+,', click: () => send('view:settings') },
        { label: m.shortcuts, accelerator: 'CmdOrCtrl+/', click: () => send('view:shortcuts') },
        { type: 'separator' },
        { label: m.licenses, click: () => send('view:licenses') },
        ...(!isMac
          ? [{ label: m.checkUpdates, click: () => send('app:check-updates') }]
          : []),
        { type: 'separator' },
        { role: 'toggleDevTools', label: m.devTools }
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}
