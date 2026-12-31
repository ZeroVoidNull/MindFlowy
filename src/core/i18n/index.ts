import { useCallback, useSyncExternalStore } from 'react';
import type { RegisteredExporter } from '../io/codecRegistry';
import type { TemplateInfo } from '../model/factory';
import type { StructureType, ThemeConfig } from '../model/types';
import { en } from './locales/en';
import { ja } from './locales/ja';
import { zhCN, type TranslationKey } from './locales/zh-CN';
import { zhTW } from './locales/zh-TW';
import {
  DEFAULT_CUSTOM_GROUP_PRESET_NAMES,
  getLocalizedMarkerBadgeLabel,
  getLocalizedMarkerName,
  setMarkerActiveLocale
} from './markerLocale';
import type { LocaleId, LocaleMeta, LocalePreference } from './types';

export { getLocalizedMarkerBadgeLabel, getLocalizedMarkerName };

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
setMarkerActiveLocale(snapshot.locale);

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
  setMarkerActiveLocale(locale);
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
  if (!(key in zhCN)) return fallback;
  const presetNames = DEFAULT_CUSTOM_GROUP_PRESET_NAMES[groupId];
  if (presetNames && fallback && !presetNames.has(fallback.trim())) {
    return fallback;
  }
  return translate(loc, key);
}
