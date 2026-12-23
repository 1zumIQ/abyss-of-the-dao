import { DEFAULT_LOCALE, defineMessages, translate, type Locale } from '@daoyuan/i18n/core';

const messages = defineMessages({
  en: { justNow: 'Just now' },
  zh: { justNow: '刚刚' },
});

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

/** One formatter per locale: lists format a time in every row. */
function perLocale<Formatter>(create: (locale: Locale) => Formatter): Readonly<Record<Locale, Formatter>> {
  return { en: create('en'), zh: create('zh') };
}

const relativeTime = perLocale((locale) => new Intl.RelativeTimeFormat(locale));
const monthDay = perLocale((locale) => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }));
const absoluteTime = perLocale((locale) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }));

/**
 * How long ago a list row's event happened, as its month and day after one week.
 * Future timestamps caused by clock skew read as just now.
 */
export function formatRelativeTime(value: string, now: Date = new Date(), locale: Locale = DEFAULT_LOCALE): string {
  const elapsed = now.getTime() - new Date(value).getTime();
  if (elapsed < MINUTE_MS) return translate(messages, locale, 'justNow');
  if (elapsed < HOUR_MS) return relativeTime[locale].format(-Math.floor(elapsed / MINUTE_MS), 'minute');
  if (elapsed < DAY_MS) return relativeTime[locale].format(-Math.floor(elapsed / HOUR_MS), 'hour');
  if (elapsed < WEEK_MS) return relativeTime[locale].format(-Math.floor(elapsed / DAY_MS), 'day');
  return formatMonthDay(value, locale);
}

/** A month and day ("Nov 14"), for a date a row names beside a person. */
export function formatMonthDay(value: string, locale: Locale = DEFAULT_LOCALE): string {
  return monthDay[locale].format(new Date(value));
}

/** Absolute timestamp for `title` tooltips, in the reader's locale and time zone. */
export function formatAbsoluteTime(value: string, locale: Locale = DEFAULT_LOCALE): string {
  return absoluteTime[locale].format(new Date(value));
}
