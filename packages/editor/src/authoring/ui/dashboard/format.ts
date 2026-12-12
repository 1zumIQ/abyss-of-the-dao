import { messages } from './messages';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
const relativeTimeFormatters = {
  en: new Intl.RelativeTimeFormat('en-US'),
  zh: new Intl.RelativeTimeFormat('zh-CN'),
};
const shortDateFormatters = {
  en: new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }),
  zh: new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric' }),
};

/**
 * Relative time for dashboard rows, with an absolute date after one week.
 * Future timestamps caused by clock skew appear as just now.
 */
export function formatRelativeTime(value: string, now: Date = new Date(), locale: Locale = DEFAULT_LOCALE): string {
  const then = new Date(value).getTime();
  const diff = now.getTime() - then;
  if (diff < MINUTE_MS) return translate(messages, locale, "formatrelativetime.justNow");
  if (diff < HOUR_MS) return relativeTimeFormatters[locale].format(-Math.floor(diff / MINUTE_MS), 'minute');
  if (diff < DAY_MS) return relativeTimeFormatters[locale].format(-Math.floor(diff / HOUR_MS), 'hour');
  if (diff < WEEK_MS) return relativeTimeFormatters[locale].format(-Math.floor(diff / DAY_MS), 'day');
  const date = new Date(then);
  return shortDateFormatters[locale].format(date);
}

const absoluteDateOptions = {
  dateStyle: 'medium',
  timeStyle: 'short',
} as const;
const absoluteDateFormatters = {
  en: new Intl.DateTimeFormat('en-US', absoluteDateOptions),
  zh: new Intl.DateTimeFormat('zh-CN', absoluteDateOptions),
};

/** Absolute timestamp for `title` tooltips, in the reader's locale. */
export function formatAbsoluteTime(value: string, locale: Locale = DEFAULT_LOCALE): string {
  return absoluteDateFormatters[locale].format(new Date(value));
}
