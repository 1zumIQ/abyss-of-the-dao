import { messages } from '@/modules/review/ui/display/messages';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
export function formatWorkshopDate(value: string, locale: Locale = DEFAULT_LOCALE): string {
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Shanghai',
  }).format(new Date(value));
}

export function formatStructuredValue(value: unknown): string {
  const serialized = JSON.stringify(value, null, 2);
  return serialized ?? String(value);
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

/**
 * Relative queue timestamps fall back to an absolute date after one week.
 * Future timestamps caused by clock skew appear as just now.
 */
export function formatRelativeTime(value: string, now: Date = new Date(), locale: Locale = DEFAULT_LOCALE): string {
  const then = new Date(value).getTime();
  const diff = now.getTime() - then;
  if (diff < MINUTE_MS) return translate(messages, locale, "formatrelativetime.justNow");
  if (diff < HOUR_MS) return new Intl.RelativeTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US').format(-Math.floor(diff / MINUTE_MS), 'minute');
  if (diff < DAY_MS) return new Intl.RelativeTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US').format(-Math.floor(diff / HOUR_MS), 'hour');
  if (diff < WEEK_MS) return new Intl.RelativeTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US').format(-Math.floor(diff / DAY_MS), 'day');
  const date = new Date(then);
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', { month: 'short', day: 'numeric' }).format(date);
}

/** Absolute timestamp for relative-time tooltips. */
export function formatAbsoluteTime(value: string, locale: Locale = DEFAULT_LOCALE): string {
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}
