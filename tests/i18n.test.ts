import { afterEach, describe, expect, it } from 'vitest';
import {
  LOCALE_DICTIONARIES,
  LOCALE_OPTIONS,
  detectSystemLocale,
  getCurrentLocale,
  getLocalizedExporterMeta,
  getLocalizedMarkerGroupName,
  getLocalizedMarkerName,
  getLocalizedStructureName,
  getLocalizedTemplateMeta,
  getLocalizedThemeMeta,
  resolveLocale,
  setActiveLocale,
  t,
  translate
} from '../src/core/i18n';
import type { TranslationKey } from '../src/core/i18n';
import { useUIStore } from '../src/store/useUIStore';
import { getThemeById } from '../src/core/themes/presets';
import type { RegisteredExporter } from '../src/core/io/codecRegistry';

function extractPlaceholders(text: string): string[] {
  const matches = text.match(/\{([a-zA-Z0-9_]+)\}/g) || [];
  return Array.from(new Set(matches)).sort();
}

describe('i18n multi-language system', () => {
  afterEach(() => {
    useUIStore.getState().setLocalePreference('system');
    setActiveLocale('zh-CN', 'system');
  });

  it('registers all four commercial locales with identical keys, non-empty values, and matching placeholders', () => {
    const localeIds = LOCALE_OPTIONS.map((o) => o.id);
    expect(localeIds).toEqual(['zh-CN', 'en', 'zh-TW', 'ja']);

    const baseDict = LOCALE_DICTIONARIES['zh-CN'];
    const baseKeys = Object.keys(baseDict).sort() as TranslationKey[];
    expect(baseKeys.length).toBeGreaterThan(200);

    for (const locale of localeIds) {
      const dict = LOCALE_DICTIONARIES[locale];
      expect(dict).toBeDefined();
      const keys = Object.keys(dict).sort() as TranslationKey[];
      expect(keys).toEqual(baseKeys);

      for (const key of baseKeys) {
        const val = dict[key];
        expect(typeof val).toBe('string');
        expect(val.trim().length, `Empty translation for ${locale}.${key}`).toBeGreaterThan(0);

        const expectedVars = extractPlaceholders(baseDict[key]);
        const actualVars = extractPlaceholders(val);
        expect(
          actualVars,
          `Placeholder mismatch for ${locale}.${key}: expected ${expectedVars.join(',')}, got ${actualVars.join(',')}`
        ).toEqual(expectedVars);
      }
    }
  });

  it('defaults safely to zh-CN in headless Node environment and resolves explicit locales', () => {
    expect(detectSystemLocale()).toBe('zh-CN');
    expect(detectSystemLocale(['en-US', 'zh-CN'])).toBe('en');
    expect(detectSystemLocale(['zh-Hant-TW'])).toBe('zh-TW');
    expect(detectSystemLocale(['zh-HK'])).toBe('zh-TW');
    expect(detectSystemLocale(['ja-JP'])).toBe('ja');
    expect(detectSystemLocale(['zh-Hans-CN'])).toBe('zh-CN');
    expect(resolveLocale('system')).toBe('zh-CN');
    expect(resolveLocale('en')).toBe('en');
    expect(resolveLocale('zh-TW')).toBe('zh-TW');
    expect(resolveLocale('ja')).toBe('ja');
  });

  it('interpolates parameters cleanly across locales', () => {
    const enExpanded = translate('en', 'toasts.aiExpanded', { count: 4 });
    expect(enExpanded).toContain('4');
    expect(enExpanded).not.toContain('{count}');

    const jaExpanded = translate('ja', 'toasts.aiExpanded', { count: 6 });
    expect(jaExpanded).toContain('6');
    expect(jaExpanded).not.toContain('{count}');

    const zhTWCount = translate('zh-TW', 'ai.genPreviewTitle', { count: 12 });
    expect(zhTWCount).toContain('12');
    expect(zhTWCount).not.toContain('{count}');
  });

  it('updates active UI locale dynamically via useUIStore and localizes domain catalogs', () => {
    useUIStore.getState().setLocalePreference('en');
    expect(useUIStore.getState().resolvedLocale).toBe('en');
    expect(getCurrentLocale()).toBe('en');
    expect(t('ai.settingsTitle')).not.toBe(LOCALE_DICTIONARIES['zh-CN']['ai.settingsTitle']);

    const mockExporter: RegisteredExporter = {
      id: 'png',
      name: 'PNG',
      ext: '.png',
      category: 'image',
      description: 'Image',
      mimeType: 'image/png',
      isBinary: true,
      export: async () => new Uint8Array()
    };

    const enStruct = getLocalizedStructureName('mind-map');
    const enTheme = getLocalizedThemeMeta(getThemeById('nord-frost'));
    const enTpl = getLocalizedTemplateMeta({
      id: 'classic-mindmap',
      name: 'Classic',
      description: 'Desc',
      structure: 'mind-map',
      themeId: 'sky-minimal',
      badge: 'Core'
    });
    const enExp = getLocalizedExporterMeta(mockExporter);
    const enGroup = getLocalizedMarkerGroupName('priority', '优先级');
    const enMarker = getLocalizedMarkerName('priority-1', '优先级 1');

    expect(enStruct.length).toBeGreaterThan(0);
    expect(enTheme.name.length).toBeGreaterThan(0);
    expect(enTpl.name.length).toBeGreaterThan(0);
    expect(enExp.name.length).toBeGreaterThan(0);
    expect(enGroup).toBe('Priority');
    expect(enMarker).toContain('1');

    useUIStore.getState().setLocalePreference('ja');
    expect(getCurrentLocale()).toBe('ja');
    expect(getLocalizedStructureName('mind-map')).not.toBe(enStruct);
  });
});
