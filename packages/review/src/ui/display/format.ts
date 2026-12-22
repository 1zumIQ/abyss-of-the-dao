import { DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
export function formatWorkshopDate(value: string, locale: Locale = DEFAULT_LOCALE): string {
  return new Intl.DateTimeFormat(locale, {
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
  return new Intl.NumberFormat(locale, {
    style: 'unit', unit, unitDisplay: unit === 'minute' ? 'short' : 'long',
  }).format(value);
}
