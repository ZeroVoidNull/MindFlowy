export type LocaleId = 'zh-CN' | 'en' | 'zh-TW' | 'ja';

export type LocalePreference = 'system' | LocaleId;

export interface LocaleMeta {
  id: LocaleId;
  nativeName: string;
  englishName: string;
  htmlLang: string;
  dateLocale: string;
}
