import type { Locale } from '@daoyuan/i18n/core';

const DIGITS = Array.from('〇一二三四五六七八九');

/** A number below a hundred as the chart writes it in the reader's language. */
export function numeral(locale: Locale, value: number): string {
  if (locale !== 'zh') return String(value);
  if (value < 10) return DIGITS[value];
  const [tens, ones] = [Math.floor(value / 10), value % 10];
  return `${tens > 1 ? DIGITS[tens] : ''}十${ones ? DIGITS[ones] : ''}`;
}
