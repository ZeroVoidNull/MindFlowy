import type { ElectronLocaleId } from './menu';

const zhCN = {
  'dialog.exportPdfTitle': '导出矢量 PDF',
  'dialog.filterPdf': 'PDF 文档 (.pdf)',
  'dialog.openMapTitle': '打开思维导图文件',
  'dialog.filterSupportedMaps': '支持的思维导图',
  'dialog.saveMapTitle': '保存思维导图',
  'dialog.filterFreeMind': 'FreeMind / MindFlowy 导图 (.mm)',
  'dialog.filterAllFiles': '所有文件',
  'dialog.chooseWorkspaceTitle': '选择本地工作区文件夹',
  'dialog.chooseAssetDirTitle': '选择本地资产存储目录',
  'file.copySuffix': '副本',

  'remote.invalidTemplateName': '无效的模板名称',
  'remote.profileNotFound': '未找到对应的自部署服务器配置',
  'remote.invalidServerEndpoint': '目标地址不是有效的 MindFlowy 自部署服务端',
  'remote.missingServerOrUrl': '缺少服务端地址或连接标识',

  'sync.invalidPath': '非法同步路径：{path}',
  'sync.pathOutOfBounds': '同步路径超出工作区范围：{path}',
  'sync.conflictCopyLabel': '云端冲突',
  'sync.missingServerId': '缺少自部署服务器标识',
  'sync.fetchManifestFailed': '获取远端同步清单失败 (HTTP {status})',
  'sync.uploadFailed': '上传 {path} 失败 (HTTP {status})',
  'sync.downloadFailed': '下载 {path} 失败 (HTTP {status})',
  'sync.deleteRemoteFailed': '删除远端 {path} 失败 (HTTP {status})',
  'sync.fetchConflictFailed': '拉取冲突副本失败：{path}'
} as const;

export type ElectronMessageKey = keyof typeof zhCN;
export type ElectronMessageDict = Record<ElectronMessageKey, string>;

const en: ElectronMessageDict = {
  'dialog.exportPdfTitle': 'Export Vector PDF',
  'dialog.filterPdf': 'PDF Document (.pdf)',
  'dialog.openMapTitle': 'Open Mind Map File',
  'dialog.filterSupportedMaps': 'Supported Mind Maps',
  'dialog.saveMapTitle': 'Save Mind Map',
  'dialog.filterFreeMind': 'FreeMind / MindFlowy Map (.mm)',
  'dialog.filterAllFiles': 'All Files',
  'dialog.chooseWorkspaceTitle': 'Choose Local Workspace Folder',
  'dialog.chooseAssetDirTitle': 'Choose Local Asset Folder',
  'file.copySuffix': 'Copy',

  'remote.invalidTemplateName': 'Invalid template name',
  'remote.profileNotFound': 'Self-hosted server profile not found',
  'remote.invalidServerEndpoint': 'Target URL is not a valid MindFlowy self-hosted server',
  'remote.missingServerOrUrl': 'Missing server URL or connection ID',

  'sync.invalidPath': 'Invalid sync path: {path}',
  'sync.pathOutOfBounds': 'Sync path is outside the workspace: {path}',
  'sync.conflictCopyLabel': 'Cloud Conflict',
  'sync.missingServerId': 'Missing self-hosted server ID',
  'sync.fetchManifestFailed': 'Failed to fetch remote sync manifest (HTTP {status})',
  'sync.uploadFailed': 'Failed to upload {path} (HTTP {status})',
  'sync.downloadFailed': 'Failed to download {path} (HTTP {status})',
  'sync.deleteRemoteFailed': 'Failed to delete remote {path} (HTTP {status})',
  'sync.fetchConflictFailed': 'Failed to fetch conflict copy: {path}'
};

const zhTW: ElectronMessageDict = {
  'dialog.exportPdfTitle': '匯出向量 PDF',
  'dialog.filterPdf': 'PDF 文件 (.pdf)',
  'dialog.openMapTitle': '開啟心智圖檔案',
  'dialog.filterSupportedMaps': '支援的心智圖',
  'dialog.saveMapTitle': '儲存心智圖',
  'dialog.filterFreeMind': 'FreeMind / MindFlowy 心智圖 (.mm)',
  'dialog.filterAllFiles': '所有檔案',
  'dialog.chooseWorkspaceTitle': '選擇本機工作區資料夾',
  'dialog.chooseAssetDirTitle': '選擇本機資產儲存目錄',
  'file.copySuffix': '副本',

  'remote.invalidTemplateName': '無效的範本名稱',
  'remote.profileNotFound': '找不到對應的自部署伺服器設定',
  'remote.invalidServerEndpoint': '目標網址不是有效的 MindFlowy 自部署伺服器',
  'remote.missingServerOrUrl': '缺少伺服器網址或連線識別碼',

  'sync.invalidPath': '無效的同步路徑：{path}',
  'sync.pathOutOfBounds': '同步路徑超出工作區範圍：{path}',
  'sync.conflictCopyLabel': '雲端衝突',
  'sync.missingServerId': '缺少自部署伺服器識別碼',
  'sync.fetchManifestFailed': '取得遠端同步清單失敗 (HTTP {status})',
  'sync.uploadFailed': '上傳 {path} 失敗 (HTTP {status})',
  'sync.downloadFailed': '下載 {path} 失敗 (HTTP {status})',
  'sync.deleteRemoteFailed': '刪除遠端 {path} 失敗 (HTTP {status})',
  'sync.fetchConflictFailed': '取得衝突副本失敗：{path}'
};

const ja: ElectronMessageDict = {
  'dialog.exportPdfTitle': 'ベクター PDF をエクスポート',
  'dialog.filterPdf': 'PDF ドキュメント (.pdf)',
  'dialog.openMapTitle': 'マインドマップファイルを開く',
  'dialog.filterSupportedMaps': '対応マインドマップ',
  'dialog.saveMapTitle': 'マインドマップを保存',
  'dialog.filterFreeMind': 'FreeMind / MindFlowy マップ (.mm)',
  'dialog.filterAllFiles': 'すべてのファイル',
  'dialog.chooseWorkspaceTitle': 'ローカルワークスペースフォルダを選択',
  'dialog.chooseAssetDirTitle': 'ローカルアセット保存フォルダを選択',
  'file.copySuffix': 'コピー',

  'remote.invalidTemplateName': '無効なテンプレート名です',
  'remote.profileNotFound': '対応するセルフホストサーバー設定が見つかりません',
  'remote.invalidServerEndpoint': '指定された URL は有効な MindFlowy セルフホストサーバーではありません',
  'remote.missingServerOrUrl': 'サーバー URL または接続 ID が不足しています',

  'sync.invalidPath': '無効な同期パスです：{path}',
  'sync.pathOutOfBounds': '同期パスがワークスペース外です：{path}',
  'sync.conflictCopyLabel': 'クラウド競合',
  'sync.missingServerId': 'セルフホストサーバー ID が不足しています',
  'sync.fetchManifestFailed': 'リモート同期マニフェストの取得に失敗しました (HTTP {status})',
  'sync.uploadFailed': '{path} のアップロードに失敗しました (HTTP {status})',
  'sync.downloadFailed': '{path} のダウンロードに失敗しました (HTTP {status})',
  'sync.deleteRemoteFailed': 'リモートの {path} の削除に失敗しました (HTTP {status})',
  'sync.fetchConflictFailed': '競合コピーの取得に失敗しました：{path}'
};

export const ELECTRON_MESSAGES: Record<ElectronLocaleId, ElectronMessageDict> = {
  'zh-CN': zhCN,
  en,
  'zh-TW': zhTW,
  ja
};

let currentElectronLocale: ElectronLocaleId = 'zh-CN';

export function resolveSystemElectronLocale(rawLocale?: string): ElectronLocaleId {
  const lower = (rawLocale || '').toLowerCase();
  if (lower.startsWith('ja')) return 'ja';
  if (lower.startsWith('en')) return 'en';
  if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-mo' || lower.includes('hant')) {
    return 'zh-TW';
  }
  if (lower.startsWith('zh')) return 'zh-CN';
  return 'en';
}

export function setElectronLocale(locale: ElectronLocaleId): void {
  if (locale in ELECTRON_MESSAGES) {
    currentElectronLocale = locale;
  }
}

export function getElectronLocale(): ElectronLocaleId {
  return currentElectronLocale;
}

export function tMain(
  key: ElectronMessageKey,
  params?: Record<string, string | number>,
  locale?: ElectronLocaleId
): string {
  const loc = locale ?? currentElectronLocale;
  const dict = ELECTRON_MESSAGES[loc] || ELECTRON_MESSAGES['zh-CN'];
  let text = dict[key] ?? ELECTRON_MESSAGES['zh-CN'][key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}
