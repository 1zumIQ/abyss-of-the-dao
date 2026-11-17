import { messages } from './messages';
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
  return formatMonthDay(value, locale);
}

/**
 * How long a submission has waited, in its largest whole unit: minutes under an hour ("42 min"),
 * hours under a day, then days. Clock skew into the future reads as no wait.
 */
export function formatWaitingDuration(since: string, now: Date = new Date(), locale: Locale = DEFAULT_LOCALE): string {
  const waited = Math.max(0, now.getTime() - new Date(since).getTime());
  const [value, unit] = waited < HOUR_MS
    ? [Math.floor(waited / MINUTE_MS), 'minute'] as const
    : waited < DAY_MS
      ? [Math.floor(waited / HOUR_MS), 'hour'] as const
      : [Math.floor(waited / DAY_MS), 'day'] as const;
  return new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    style: 'unit', unit, unitDisplay: unit === 'minute' ? 'short' : 'long',
  }).format(value);
}

/** A month and day ("Nov 14"), for a date a row names beside a person. */
export function formatMonthDay(value: string, locale: Locale = DEFAULT_LOCALE): string {
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    month: 'short',
    day: 'numeric',
  }).format(new Date(value));
}

/** Absolute timestamp for relative-time tooltips. */
export function formatAbsoluteTime(value: string, locale: Locale = DEFAULT_LOCALE): string {
  return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}
