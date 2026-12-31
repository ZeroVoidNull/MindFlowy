import type { LocaleId } from './types';

let activeMarkerLocale: LocaleId = 'zh-CN';

export function setMarkerActiveLocale(locale: LocaleId): void {
  activeMarkerLocale = locale;
}

export function getMarkerActiveLocale(): LocaleId {
  return activeMarkerLocale;
}

export const DEFAULT_CUSTOM_GROUP_PRESET_NAMES: Record<string, ReadonlySet<string>> = {
  'grp-status': new Set([
    '审核状态',
    '審核狀態',
    'Review Status',
    'レビュー状態',
    '项目状态',
    '專案狀態',
    'Project Status',
    'プロジェクト状態'
  ]),
  'grp-biz': new Set([
    '业务标签',
    '業務標籤',
    'Business Tags',
    '業務タグ',
    '类别标签',
    '類別標籤',
    'Category Tags',
    'カテゴリタグ'
  ])
};

const MARKER_NAMES: Record<LocaleId, Record<string, string>> = {
  'zh-CN': {
    'month-jan': '1月', 'month-feb': '2月', 'month-mar': '3月', 'month-apr': '4月',
    'month-may': '5月', 'month-jun': '6月', 'month-jul': '7月', 'month-aug': '8月',
    'month-sep': '9月', 'month-oct': '10月', 'month-nov': '11月', 'month-dec': '12月',
    'week-sun': '周日', 'week-mon': '周一', 'week-tue': '周二', 'week-wed': '周三',
    'week-thu': '周四', 'week-fri': '周五', 'week-sat': '周六',
    'custom:grp-status:core': '核心',
    'custom:grp-status:draft': '草稿',
    'custom:grp-status:pass': '稳健',
    'custom:grp-biz:hot': '热点需求',
    'custom:grp-biz:ai': 'AI 能力',
    'custom:grp-status:active': '进行中',
    'custom:grp-status:review': '待评审',
    'custom:grp-status:done': '已通过',
    'custom:grp-biz:focus': '重点项',
    'custom:grp-biz:spec': '规范'
  },
  'zh-TW': {
    'priority-1': '優先級 1', 'priority-2': '優先級 2', 'priority-3': '優先級 3',
    'priority-4': '優先級 4', 'priority-5': '優先級 5', 'priority-6': '優先級 6',
    'priority-7': '優先級 7', 'priority-8': '優先級 8', 'priority-9': '優先級 9',
    'task-start': '未開始 (0%)', 'task-oct': '八分之一 (12%)', 'task-quarter': '四分之一 (25%)',
    'task-3oct': '八分之三 (37%)', 'task-half': '進行中 (50%)', 'task-5oct': '八分之五 (62%)',
    'task-3quar': '四分之三 (75%)', 'task-7oct': '八分之七 (87%)', 'task-done': '已完成 (100%)',
    'task-pause': '已暫停',
    'flag-red': '紅色旗幟', 'flag-orange': '橙色旗幟', 'flag-dark-blue': '深藍旗幟',
    'flag-purple': '紫色旗幟', 'flag-green': '綠色旗幟', 'flag-blue': '藍色旗幟', 'flag-gray': '灰色旗幟',
    'star-red': '紅色星星', 'star-orange': '橙色星星', 'star-dark-blue': '深藍星星',
    'star-purple': '紫色星星', 'star-green': '綠色星星', 'star-blue': '藍色星星', 'star-gray': '灰色星星',
    'smiley-smile': '微笑', 'smiley-laugh': '大笑', 'smiley-angry': '生氣',
    'smiley-cry': '傷心', 'smiley-surprise': '驚訝', 'smiley-boring': '無聊',
    'people-red': '紅色人物', 'people-orange': '橙色人物', 'people-dark-blue': '深藍人物',
    'people-purple': '紫色人物', 'people-green': '綠色人物', 'people-blue': '藍色人物', 'people-gray': '灰色人物',
    'arrow-up': '向上', 'arrow-up-right': '右上', 'arrow-right': '向右', 'arrow-down-right': '右下',
    'arrow-down': '向下', 'arrow-down-left': '左下', 'arrow-left': '向左', 'arrow-up-left': '左上', 'arrow-refresh': '循環',
    'symbol-plus': '加號', 'symbol-minus': '減號', 'symbol-question': '疑問', 'symbol-exclam': '驚嘆',
    'symbol-info': '資訊', 'symbol-wrong': '錯誤', 'symbol-right': '正確', 'symbol-pause': '暫停', 'symbol-attention': '注意',
    'month-jan': '1月', 'month-feb': '2月', 'month-mar': '3月', 'month-apr': '4月', 'month-may': '5月', 'month-jun': '6月',
    'month-jul': '7月', 'month-aug': '8月', 'month-sep': '9月', 'month-oct': '10月', 'month-nov': '11月', 'month-dec': '12月',
    'week-sun': '週日', 'week-mon': '週一', 'week-tue': '週二', 'week-wed': '週三', 'week-thu': '週四', 'week-fri': '週五', 'week-sat': '週六',
    'custom:grp-status:core': '核心',
    'custom:grp-status:draft': '草稿',
    'custom:grp-status:pass': '穩健',
    'custom:grp-biz:hot': '熱點需求',
    'custom:grp-biz:ai': 'AI 能力',
    'custom:grp-status:active': '進行中',
    'custom:grp-status:review': '待評審',
    'custom:grp-status:done': '已通過',
    'custom:grp-biz:focus': '重點項',
    'custom:grp-biz:spec': '規範'
  },
  en: {
    'priority-1': 'Priority 1', 'priority-2': 'Priority 2', 'priority-3': 'Priority 3',
    'priority-4': 'Priority 4', 'priority-5': 'Priority 5', 'priority-6': 'Priority 6',
    'priority-7': 'Priority 7', 'priority-8': 'Priority 8', 'priority-9': 'Priority 9',
    'task-start': 'Not Started (0%)', 'task-oct': '1/8 Done (12%)', 'task-quarter': 'Quarter (25%)',
    'task-3oct': '3/8 Done (37%)', 'task-half': 'In Progress (50%)', 'task-5oct': '5/8 Done (62%)',
    'task-3quar': 'Three Quarters (75%)', 'task-7oct': '7/8 Done (87%)', 'task-done': 'Completed (100%)',
    'task-pause': 'Paused',
    'flag-red': 'Red Flag', 'flag-orange': 'Orange Flag', 'flag-dark-blue': 'Navy Flag',
    'flag-purple': 'Purple Flag', 'flag-green': 'Green Flag', 'flag-blue': 'Blue Flag', 'flag-gray': 'Gray Flag',
    'star-red': 'Red Star', 'star-orange': 'Orange Star', 'star-dark-blue': 'Navy Star',
    'star-purple': 'Purple Star', 'star-green': 'Green Star', 'star-blue': 'Blue Star', 'star-gray': 'Gray Star',
    'smiley-smile': 'Smile', 'smiley-laugh': 'Laugh', 'smiley-angry': 'Angry',
    'smiley-cry': 'Sad', 'smiley-surprise': 'Surprised', 'smiley-boring': 'Bored',
    'people-red': 'Red Person', 'people-orange': 'Orange Person', 'people-dark-blue': 'Navy Person',
    'people-purple': 'Purple Person', 'people-green': 'Green Person', 'people-blue': 'Blue Person', 'people-gray': 'Gray Person',
    'arrow-up': 'Up', 'arrow-up-right': 'Up Right', 'arrow-right': 'Right', 'arrow-down-right': 'Down Right',
    'arrow-down': 'Down', 'arrow-down-left': 'Down Left', 'arrow-left': 'Left', 'arrow-up-left': 'Up Left', 'arrow-refresh': 'Cycle',
    'symbol-plus': 'Plus', 'symbol-minus': 'Minus', 'symbol-question': 'Question', 'symbol-exclam': 'Warning',
    'symbol-info': 'Info', 'symbol-wrong': 'Cross', 'symbol-right': 'Check', 'symbol-pause': 'Pause', 'symbol-attention': 'Idea',
    'month-jan': 'Jan', 'month-feb': 'Feb', 'month-mar': 'Mar', 'month-apr': 'Apr', 'month-may': 'May', 'month-jun': 'Jun',
    'month-jul': 'Jul', 'month-aug': 'Aug', 'month-sep': 'Sep', 'month-oct': 'Oct', 'month-nov': 'Nov', 'month-dec': 'Dec',
    'week-sun': 'Sun', 'week-mon': 'Mon', 'week-tue': 'Tue', 'week-wed': 'Wed', 'week-thu': 'Thu', 'week-fri': 'Fri', 'week-sat': 'Sat',
    'custom:grp-status:core': 'Core',
    'custom:grp-status:draft': 'Draft',
    'custom:grp-status:pass': 'Stable',
    'custom:grp-biz:hot': 'Hot Topic',
    'custom:grp-biz:ai': 'AI Feature',
    'custom:grp-status:active': 'In Progress',
    'custom:grp-status:review': 'In Review',
    'custom:grp-status:done': 'Approved',
    'custom:grp-biz:focus': 'Key Item',
    'custom:grp-biz:spec': 'Spec'
  },
  ja: {
    'priority-1': '優先度 1', 'priority-2': '優先度 2', 'priority-3': '優先度 3',
    'priority-4': '優先度 4', 'priority-5': '優先度 5', 'priority-6': '優先度 6',
    'priority-7': '優先度 7', 'priority-8': '優先度 8', 'priority-9': '優先度 9',
    'task-start': '未着手 (0%)', 'task-oct': '1/8 完了 (12%)', 'task-quarter': '1/4 完了 (25%)',
    'task-3oct': '3/8 完了 (37%)', 'task-half': '進行中 (50%)', 'task-5oct': '5/8 完了 (62%)',
    'task-3quar': '3/4 完了 (75%)', 'task-7oct': '7/8 完了 (87%)', 'task-done': '完了 (100%)',
    'task-pause': '一時停止',
    'flag-red': '赤フラグ', 'flag-orange': 'オレンジフラグ', 'flag-dark-blue': '濃紺フラグ',
    'flag-purple': '紫フラグ', 'flag-green': '緑フラグ', 'flag-blue': '青フラグ', 'flag-gray': 'グレーフラグ',
    'star-red': '赤スター', 'star-orange': 'オレンジスター', 'star-dark-blue': '濃紺スター',
    'star-purple': '紫スター', 'star-green': '緑スター', 'star-blue': '青スター', 'star-gray': 'グレースター',
    'smiley-smile': '笑顔', 'smiley-laugh': '爆笑', 'smiley-angry': '怒り',
    'smiley-cry': '悲しい', 'smiley-surprise': '驚き', 'smiley-boring': '退屈',
    'people-red': '赤アイコン', 'people-orange': 'オレンジアイコン', 'people-dark-blue': '濃紺アイコン',
    'people-purple': '紫アイコン', 'people-green': '緑アイコン', 'people-blue': '青アイコン', 'people-gray': 'グレーアイコン',
    'arrow-up': '上', 'arrow-up-right': '右上', 'arrow-right': '右', 'arrow-down-right': '右下',
    'arrow-down': '下', 'arrow-down-left': '左下', 'arrow-left': '左', 'arrow-up-left': '左上', 'arrow-refresh': '循環',
    'symbol-plus': 'プラス', 'symbol-minus': 'マイナス', 'symbol-question': '疑問', 'symbol-exclam': '注意',
    'symbol-info': '情報', 'symbol-wrong': 'バツ', 'symbol-right': 'チェック', 'symbol-pause': '一時停止', 'symbol-attention': 'ひらめき',
    'month-jan': '1月', 'month-feb': '2月', 'month-mar': '3月', 'month-apr': '4月', 'month-may': '5月', 'month-jun': '6月',
    'month-jul': '7月', 'month-aug': '8月', 'month-sep': '9月', 'month-oct': '10月', 'month-nov': '11月', 'month-dec': '12月',
    'week-sun': '日曜', 'week-mon': '月曜', 'week-tue': '火曜', 'week-wed': '水曜', 'week-thu': '木曜', 'week-fri': '金曜', 'week-sat': '土曜',
    'custom:grp-status:core': 'コア',
    'custom:grp-status:draft': '下書き',
    'custom:grp-status:pass': '安定',
    'custom:grp-biz:hot': '注目案件',
    'custom:grp-biz:ai': 'AI 機能',
    'custom:grp-status:active': '進行中',
    'custom:grp-status:review': 'レビュー待',
    'custom:grp-status:done': '承認済',
    'custom:grp-biz:focus': '重要',
    'custom:grp-biz:spec': '仕様'
  }
};

const MARKER_BADGE_LABELS: Record<LocaleId, Record<string, string>> = {
  'zh-CN': {
    'month-jan': '1月', 'month-feb': '2月', 'month-mar': '3月', 'month-apr': '4月',
    'month-may': '5月', 'month-jun': '6月', 'month-jul': '7月', 'month-aug': '8月',
    'month-sep': '9月', 'month-oct': '10月', 'month-nov': '11月', 'month-dec': '12月',
    'week-sun': '周日', 'week-mon': '周一', 'week-tue': '周二', 'week-wed': '周三',
    'week-thu': '周四', 'week-fri': '周五', 'week-sat': '周六',
    'custom:grp-status:core': '核心',
    'custom:grp-status:draft': '草稿',
    'custom:grp-status:pass': '稳',
    'custom:grp-status:active': '进行',
    'custom:grp-status:review': '评审',
    'custom:grp-status:done': '完',
    'custom:grp-biz:focus': '重',
    'custom:grp-biz:spec': '规'
  },
  'zh-TW': {
    'month-jan': '1月', 'month-feb': '2月', 'month-mar': '3月', 'month-apr': '4月',
    'month-may': '5月', 'month-jun': '6月', 'month-jul': '7月', 'month-aug': '8月',
    'month-sep': '9月', 'month-oct': '10月', 'month-nov': '11月', 'month-dec': '12月',
    'week-sun': '週日', 'week-mon': '週一', 'week-tue': '週二', 'week-wed': '週三',
    'week-thu': '週四', 'week-fri': '週五', 'week-sat': '週六',
    'custom:grp-status:core': '核心',
    'custom:grp-status:draft': '草稿',
    'custom:grp-status:pass': '穩',
    'custom:grp-status:active': '進行',
    'custom:grp-status:review': '評審',
    'custom:grp-status:done': '完',
    'custom:grp-biz:focus': '重',
    'custom:grp-biz:spec': '規'
  },
  en: {
    'month-jan': 'Jan', 'month-feb': 'Feb', 'month-mar': 'Mar', 'month-apr': 'Apr',
    'month-may': 'May', 'month-jun': 'Jun', 'month-jul': 'Jul', 'month-aug': 'Aug',
    'month-sep': 'Sep', 'month-oct': 'Oct', 'month-nov': 'Nov', 'month-dec': 'Dec',
    'week-sun': 'Sun', 'week-mon': 'Mon', 'week-tue': 'Tue', 'week-wed': 'Wed',
    'week-thu': 'Thu', 'week-fri': 'Fri', 'week-sat': 'Sat',
    'custom:grp-status:core': 'Core',
    'custom:grp-status:draft': 'Draft',
    'custom:grp-status:pass': 'OK',
    'custom:grp-status:active': 'WIP',
    'custom:grp-status:review': 'Rev',
    'custom:grp-status:done': 'OK',
    'custom:grp-biz:focus': 'Key',
    'custom:grp-biz:spec': 'SP'
  },
  ja: {
    'month-jan': '1月', 'month-feb': '2月', 'month-mar': '3月', 'month-apr': '4月',
    'month-may': '5月', 'month-jun': '6月', 'month-jul': '7月', 'month-aug': '8月',
    'month-sep': '9月', 'month-oct': '10月', 'month-nov': '11月', 'month-dec': '12月',
    'week-sun': '日曜', 'week-mon': '月曜', 'week-tue': '火曜', 'week-wed': '水曜',
    'week-thu': '木曜', 'week-fri': '金曜', 'week-sat': '土曜',
    'custom:grp-status:core': 'コア',
    'custom:grp-status:draft': '下書',
    'custom:grp-status:pass': '安',
    'custom:grp-status:active': '進行',
    'custom:grp-status:review': '審査',
    'custom:grp-status:done': '済',
    'custom:grp-biz:focus': '重',
    'custom:grp-biz:spec': '仕'
  }
};

function buildPresetValueSetMap(
  dicts: Record<LocaleId, Record<string, string>>
): Record<string, Set<string>> {
  const out: Record<string, Set<string>> = {};
  for (const dict of Object.values(dicts)) {
    for (const [id, val] of Object.entries(dict)) {
      if (!id.startsWith('custom:')) continue;
      if (!out[id]) out[id] = new Set();
      out[id].add(val);
    }
  }
  return out;
}

const PRESET_CUSTOM_MARKER_NAMES = buildPresetValueSetMap(MARKER_NAMES);
const PRESET_CUSTOM_BADGE_LABELS = buildPresetValueSetMap(MARKER_BADGE_LABELS);

export function getLocalizedMarkerName(
  markerId: string,
  fallback: string,
  locale?: LocaleId
): string {
  const loc = locale ?? activeMarkerLocale;
  const localized = MARKER_NAMES[loc]?.[markerId];
  if (!localized) return fallback;
  const presetNames = PRESET_CUSTOM_MARKER_NAMES[markerId];
  if (presetNames && fallback && !presetNames.has(fallback.trim())) {
    return fallback;
  }
  return localized;
}

export function getLocalizedMarkerBadgeLabel(
  markerId: string,
  fallback: string,
  locale?: LocaleId
): string {
  const loc = locale ?? activeMarkerLocale;
  const localized = MARKER_BADGE_LABELS[loc]?.[markerId];
  if (!localized) return fallback;
  const presetLabels = PRESET_CUSTOM_BADGE_LABELS[markerId];
  if (presetLabels && fallback && !presetLabels.has(fallback.trim())) {
    return fallback;
  }
  return localized;
}
