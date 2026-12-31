import { afterEach, describe, expect, it } from 'vitest';
import {
  LOCALE_DICTIONARIES,
  LOCALE_OPTIONS,
  detectSystemLocale,
  getCurrentLocale,
  getLocalizedExporterMeta,
  getLocalizedMarkerBadgeLabel,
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
import { BUILTIN_MARKER_GROUPS, renderBuiltinMarkerSvg } from '../src/core/markers/builtins';
import { getMarkerRenderInfo, renderCustomMarkerSvg } from '../src/core/markers/markerSvg';
import { createWorkbookFromTemplate } from '../src/core/model/factory';
import { useMarkerStore } from '../src/store/useMarkerStore';
import { useUIStore } from '../src/store/useUIStore';
import { getThemeById } from '../src/core/themes/presets';
import type { RegisteredExporter } from '../src/core/io/codecRegistry';
import {
  ELECTRON_MESSAGES,
  getElectronLocale,
  resolveSystemElectronLocale,
  setElectronLocale,
  tMain,
  type ElectronMessageKey
} from '../electron/i18n';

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

  it('localizes built-in calendar text marker SVGs and names across all four locales', () => {
    const calendarGroup = BUILTIN_MARKER_GROUPS.find((g) => g.id === 'calendar');
    expect(calendarGroup).toBeDefined();
    expect(calendarGroup!.items.length).toBe(19);

    const emptyCustomMap = new Map();

    // English: no CJK characters in any calendar badge SVG or tooltip name
    for (const item of calendarGroup!.items) {
      const rendered = renderBuiltinMarkerSvg(item, 'en', 18);
      const info = getMarkerRenderInfo(item.id, emptyCustomMap, 18, 'en');
      expect(info).not.toBeNull();
      expect(rendered.svg).not.toMatch(/[\u4e00-\u9fff]/);
      expect(info!.svg).not.toMatch(/[\u4e00-\u9fff]/);
      expect(info!.name).not.toMatch(/[\u4e00-\u9fff]/);
    }
    expect(renderBuiltinMarkerSvg(calendarGroup!.items[0], 'en').svg).toContain('>Jan<');
    expect(
      getMarkerRenderInfo('week-mon', emptyCustomMap, 18, 'en')!.svg
    ).toContain('>Mon<');

    // zh-TW uses Traditional 週 for weekdays
    expect(
      getMarkerRenderInfo('week-sun', emptyCustomMap, 18, 'zh-TW')!.svg
    ).toContain('>週日<');

    // ja uses Japanese weekday labels
    expect(
      getMarkerRenderInfo('week-mon', emptyCustomMap, 18, 'ja')!.svg
    ).toContain('>月曜<');

    // Default locale follows setActiveLocale() when locale param is omitted
    setActiveLocale('en', 'en');
    expect(getMarkerRenderInfo('month-dec', emptyCustomMap, 18)!.svg).toContain('>Dec<');
  });

  it('localizes default custom text markers and group names while preserving user renames', () => {
    const storeGroups = useMarkerStore.getState().userGroups;
    const roadmapWb = createWorkbookFromTemplate('product-roadmap');
    const allDefaultGroups = [...storeGroups, ...(roadmapWb.embeddedCustomMarkers || [])];
    const customMap = new Map(
      allDefaultGroups.flatMap((g) => g.markers.map((m) => [m.id, m] as const))
    );

    // Group names localized in English & Japanese
    expect(getLocalizedMarkerGroupName('grp-status', '审核状态', 'en')).toBe('Review Status');
    expect(getLocalizedMarkerGroupName('grp-biz', '业务标签', 'en')).toBe('Business Tags');
    expect(getLocalizedMarkerGroupName('grp-status', '项目状态', 'ja')).toBe('レビュー状態');
    expect(getLocalizedMarkerGroupName('grp-biz', '类别标签', 'zh-TW')).toBe('業務標籤');

    // All default custom markers in English contain no Chinese characters in SVG or display name
    for (const m of customMap.values()) {
      const rendered = renderCustomMarkerSvg(m, 18, 'en');
      const info = getMarkerRenderInfo(m.id, customMap, 18, 'en');
      expect(info).not.toBeNull();
      expect(rendered.svg, `${m.id} SVG should be localized in en`).not.toMatch(/[\u4e00-\u9fff]/);
      expect(info!.name, `${m.id} name should be localized in en`).not.toMatch(/[\u4e00-\u9fff]/);
    }

    // Spot-check specific badge texts across locales
    expect(getMarkerRenderInfo('custom:grp-status:core', customMap, 18, 'en')!.svg).toContain('>Core<');
    expect(getMarkerRenderInfo('custom:grp-status:draft', customMap, 18, 'en')!.svg).toContain('>Draft<');
    expect(getMarkerRenderInfo('custom:grp-status:pass', customMap, 18, 'en')!.svg).toContain('>OK<');
    expect(getMarkerRenderInfo('custom:grp-status:active', customMap, 18, 'en')!.svg).toContain('>WIP<');
    expect(getMarkerRenderInfo('custom:grp-status:core', customMap, 18, 'ja')!.svg).toContain('>コア<');
    expect(getMarkerRenderInfo('custom:grp-status:pass', customMap, 18, 'zh-TW')!.svg).toContain('>穩<');

    // User-customized group names, marker names, and badge labels are preserved intact
    expect(getLocalizedMarkerGroupName('grp-status', 'Sprint Gate', 'en')).toBe('Sprint Gate');
    expect(getLocalizedMarkerName('custom:grp-status:core', 'My Core', 'en')).toBe('My Core');
    expect(getLocalizedMarkerBadgeLabel('custom:grp-status:core', 'P0', 'en')).toBe('P0');
  });

  it('keeps Electron main-process i18n keys, placeholders, and locale switching in parity across all 4 locales', () => {
    const baseKeys = Object.keys(ELECTRON_MESSAGES['zh-CN']).sort() as ElectronMessageKey[];
    expect(baseKeys.length).toBeGreaterThanOrEqual(20);

    for (const locale of ['en', 'zh-TW', 'ja'] as const) {
      const dict = ELECTRON_MESSAGES[locale];
      expect(Object.keys(dict).sort()).toEqual(baseKeys);
      for (const key of baseKeys) {
        expect(dict[key].trim().length, `empty electron key ${key} in ${locale}`).toBeGreaterThan(0);
        expect(
          extractPlaceholders(dict[key]),
          `placeholder mismatch on electron key ${key} in ${locale}`
        ).toEqual(extractPlaceholders(ELECTRON_MESSAGES['zh-CN'][key]));
        if (locale === 'en') {
          expect(dict[key], `CJK leaked into English electron key ${key}`).not.toMatch(/[\u4e00-\u9fff]/);
        }
      }
    }

    expect(resolveSystemElectronLocale('zh-TW')).toBe('zh-TW');
    expect(resolveSystemElectronLocale('zh-HK')).toBe('zh-TW');
    expect(resolveSystemElectronLocale('zh-CN')).toBe('zh-CN');
    expect(resolveSystemElectronLocale('ja-JP')).toBe('ja');
    expect(resolveSystemElectronLocale('en-US')).toBe('en');

    setElectronLocale('en');
    expect(getElectronLocale()).toBe('en');
    expect(tMain('sync.uploadFailed', { path: 'roadmap.mm', status: 500 })).toBe(
      'Failed to upload roadmap.mm (HTTP 500)'
    );
    expect(tMain('dialog.openMapTitle', undefined, 'ja')).toBe('マインドマップファイルを開く');
    setElectronLocale('zh-CN');
  });
});
