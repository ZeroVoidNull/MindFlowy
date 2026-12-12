import { useCallback, useSyncExternalStore } from 'react';
import type { RegisteredExporter } from '../io/codecRegistry';
import type { TemplateInfo } from '../model/factory';
import type { StructureType, ThemeConfig } from '../model/types';
import { en } from './locales/en';
import { ja } from './locales/ja';
import { zhCN, type TranslationKey } from './locales/zh-CN';
import { zhTW } from './locales/zh-TW';
import type { LocaleId, LocaleMeta, LocalePreference } from './types';

export type { LocaleId, LocaleMeta, LocalePreference, TranslationKey };

export const LOCALE_OPTIONS: LocaleMeta[] = [
  { id: 'zh-CN', nativeName: '简体中文', englishName: 'Simplified Chinese', htmlLang: 'zh-CN', dateLocale: 'zh-CN' },
  { id: 'en', nativeName: 'English', englishName: 'English', htmlLang: 'en', dateLocale: 'en-US' },
  { id: 'zh-TW', nativeName: '繁體中文', englishName: 'Traditional Chinese', htmlLang: 'zh-TW', dateLocale: 'zh-TW' },
  { id: 'ja', nativeName: '日本語', englishName: 'Japanese', htmlLang: 'ja', dateLocale: 'ja-JP' }
];

export const LOCALE_DICTIONARIES: Record<LocaleId, Record<TranslationKey, string>> = {
  'zh-CN': zhCN,
  en,
  'zh-TW': zhTW,
  ja
};

export function detectSystemLocale(explicitLanguages?: readonly string[]): LocaleId {
  if (!explicitLanguages && (typeof window === 'undefined' || typeof navigator === 'undefined')) {
    return 'zh-CN';
  }
  const candidates = explicitLanguages
    ? explicitLanguages
    : Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language || 'zh-CN'];

  for (const raw of candidates) {
    const lang = String(raw || '').toLowerCase();
    if (!lang) continue;
    if (
      lang.startsWith('zh-tw') ||
      lang.startsWith('zh-hk') ||
      lang.startsWith('zh-mo') ||
      lang.includes('hant')
    ) {
      return 'zh-TW';
    }
    if (lang.startsWith('zh')) {
      return 'zh-CN';
    }
    if (lang.startsWith('ja')) {
      return 'ja';
    }
    if (lang.startsWith('en')) {
      return 'en';
    }
  }
  return 'en';
}

export function resolveLocale(pref: LocalePreference): LocaleId {
  if (pref === 'system') return detectSystemLocale();
  if (pref in LOCALE_DICTIONARIES) return pref;
  return 'zh-CN';
}

export function getLocaleMeta(locale: LocaleId): LocaleMeta {
  return LOCALE_OPTIONS.find((l) => l.id === locale) || LOCALE_OPTIONS[0];
}

interface LocaleSnapshot {
  locale: LocaleId;
  localePref: LocalePreference;
}

let snapshot: LocaleSnapshot = {
  locale: detectSystemLocale(),
  localePref: 'system'
};

const listeners = new Set<() => void>();
let preferenceBridge: ((pref: LocalePreference) => void) | null = null;

export function registerLocalePreferenceBridge(fn: (pref: LocalePreference) => void): void {
  preferenceBridge = fn;
}

export function getCurrentLocale(): LocaleId {
  return snapshot.locale;
}

export function getCurrentLocalePreference(): LocalePreference {
  return snapshot.localePref;
}

export function setActiveLocale(locale: LocaleId, pref?: LocalePreference): void {
  const nextPref = pref ?? snapshot.localePref;
  if (snapshot.locale === locale && snapshot.localePref === nextPref) return;
  snapshot = { locale, localePref: nextPref };
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  }
}

function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getLocaleSnapshot(): LocaleSnapshot {
  return snapshot;
}

export function translate(
  locale: LocaleId,
  key: TranslationKey,
  params?: Record<string, string | number>
): string {
  const dict = LOCALE_DICTIONARIES[locale] || zhCN;
  let text = dict[key] ?? zhCN[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.split(`{${k}}`).join(String(v));
    }
  }
  return text;
}

export function t(key: TranslationKey, params?: Record<string, string | number>): string {
  return translate(snapshot.locale, key, params);
}

export function useI18n() {
  const snap = useSyncExternalStore(subscribeLocale, getLocaleSnapshot, getLocaleSnapshot);

  const tBound = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) =>
      translate(snap.locale, key, params),
    [snap.locale]
  );

  const setLocalePreference = useCallback((pref: LocalePreference) => {
    if (preferenceBridge) {
      preferenceBridge(pref);
    } else {
      setActiveLocale(resolveLocale(pref), pref);
    }
  }, []);

  const formatDate = useCallback(
    (isoOrDate: string | number | Date, withTime = false): string => {
      const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
      if (Number.isNaN(d.getTime())) return String(isoOrDate);
      const dateLoc = getLocaleMeta(snap.locale).dateLocale;
      return withTime ? d.toLocaleString(dateLoc) : d.toLocaleDateString(dateLoc);
    },
    [snap.locale]
  );

  return {
    locale: snap.locale,
    localePref: snap.localePref,
    localeMeta: getLocaleMeta(snap.locale),
    setLocalePreference,
    t: tBound,
    formatDate
  };
}

// Domain-specific localization helpers

export function getLocalizedStructureName(structure: StructureType, locale?: LocaleId): string {
  const loc = locale ?? snapshot.locale;
  const key = `structures.${structure}` as TranslationKey;
  if (key in zhCN) {
    return translate(loc, key);
  }
  return structure;
}

export function getLocalizedThemeMeta(
  theme: ThemeConfig,
  locale?: LocaleId
): { name: string; description: string } {
  const loc = locale ?? snapshot.locale;
  const nameKey = `themes.${theme.id}.name` as TranslationKey;
  const descKey = `themes.${theme.id}.desc` as TranslationKey;
  return {
    name: nameKey in zhCN ? translate(loc, nameKey) : theme.name,
    description: descKey in zhCN ? translate(loc, descKey) : theme.description
  };
}

export function getLocalizedTemplateMeta(
  tpl: TemplateInfo,
  locale?: LocaleId
): { name: string; description: string; badge: string } {
  const loc = locale ?? snapshot.locale;
  const nameKey = `templates.${tpl.id}.name` as TranslationKey;
  const descKey = `templates.${tpl.id}.desc` as TranslationKey;
  const badgeKey = `templates.${tpl.id}.badge` as TranslationKey;
  return {
    name: nameKey in zhCN ? translate(loc, nameKey) : tpl.name,
    description: descKey in zhCN ? translate(loc, descKey) : tpl.description,
    badge: badgeKey in zhCN ? translate(loc, badgeKey) : tpl.badge
  };
}

export function getLocalizedExporterMeta(
  exp: RegisteredExporter,
  locale?: LocaleId
): { name: string; description: string; badge?: string } {
  const loc = locale ?? snapshot.locale;
  if (exp.id === 'mmd' && exp.pluginId === 'mindflowy.mermaid-exporter') {
    return {
      name: translate(loc, 'plugins.mermaid.exporterName'),
      description: translate(loc, 'plugins.mermaid.exporterDesc'),
      badge: translate(loc, 'plugins.mermaid.exporterBadge')
    };
  }
  const nameKey = `exporters.${exp.id}.name` as TranslationKey;
  const descKey = `exporters.${exp.id}.desc` as TranslationKey;
  const badgeKey = `exporters.${exp.id}.badge` as TranslationKey;
  return {
    name: nameKey in zhCN ? translate(loc, nameKey) : exp.name,
    description: descKey in zhCN ? translate(loc, descKey) : exp.description,
    badge: badgeKey in zhCN ? translate(loc, badgeKey) : exp.badge
  };
}

export function getLocalizedMarkerGroupName(
  groupId: string,
  fallback: string,
  locale?: LocaleId
): string {
  const loc = locale ?? snapshot.locale;
  const key = `markers.group.${groupId}` as TranslationKey;
  return key in zhCN ? translate(loc, key) : fallback;
}

const MARKER_NAMES: Record<LocaleId, Record<string, string>> = {
  'zh-CN': {},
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
    'week-sun': '週日', 'week-mon': '週一', 'week-tue': '週二', 'week-wed': '週三', 'week-thu': '週四', 'week-fri': '週五', 'week-sat': '週六'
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
    'week-sun': 'Sun', 'week-mon': 'Mon', 'week-tue': 'Tue', 'week-wed': 'Wed', 'week-thu': 'Thu', 'week-fri': 'Fri', 'week-sat': 'Sat'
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
    'week-sun': '日曜', 'week-mon': '月曜', 'week-tue': '火曜', 'week-wed': '水曜', 'week-thu': '木曜', 'week-fri': '金曜', 'week-sat': '土曜'
  }
};

export function getLocalizedMarkerName(
  markerId: string,
  fallback: string,
  locale?: LocaleId
): string {
  const loc = locale ?? snapshot.locale;
  return MARKER_NAMES[loc]?.[markerId] || fallback;
}
