import { DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';

const compactNumberFormatter = (locale: Locale) => new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
  maximumFractionDigits: 1,
});
const compactNumberFormatters = { en: compactNumberFormatter('en'), zh: compactNumberFormatter('zh') };

export function formatBytes(value: number, locale: Locale = DEFAULT_LOCALE): string {
  if (value < 1_024) return `${value} B`;
  if (value < 1_024 ** 2) {
    return `${compactNumberFormatters[locale].format(value / 1_024)} KiB`;
  }
  return `${compactNumberFormatters[locale].format(value / (1_024 ** 2))} MiB`;
}
