'use client';

import { messages } from '../messages';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import type { Locale } from '@daoyuan/i18n/core';
import { useMemo } from 'react';

import { getApplausePeriodEndMs } from '@daoyuan/catalog/applause/domain/periods';

import type { ApplauseBoardPeriodKind } from '@/modules/catalog/applause/application';

const DAY_MS = 24 * 60 * 60 * 1000;
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const PERIOD_KEYS = { weekly: 'week', monthly: 'month', yearly: 'year' } as const;
const INTL_LOCALES: Record<Locale, string> = { en: 'en-US', zh: 'zh-CN' };

export type RankingsPeriodLabel = {
  /** Full period name, e.g. "Week 42" or "July 2026". */
  title: string;
  /** Name within its year group, e.g. "Week 42" or "Jul". */
  short: string;
  /** Inclusive Beijing calendar span, e.g. "Oct 12 – 18, 2026". */
  range: string;
  /** Inclusive span without the year, for rows grouped under a year heading. */
  rangeInYear: string;
  /** Year group the period belongs to (ISO week-year for weeks). */
  year: string;
};

/**
 * Beijing calendar days covered by a board period, as UTC-midnight dates so
 * they format identically in every runtime time zone.
 */
function periodCalendarSpan(kind: ApplauseBoardPeriodKind, id: string): { start: Date; end: Date } | undefined {
  const endMs = getApplausePeriodEndMs(PERIOD_KEYS[kind], id);
  if (endMs === null) return undefined;
  const nextDay = endMs + BEIJING_OFFSET_MS;
  const end = new Date(nextDay - DAY_MS);
  if (kind === 'weekly') return { start: new Date(nextDay - 7 * DAY_MS), end };
  if (kind === 'monthly') return { start: new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1)), end };
  return { start: new Date(Date.UTC(end.getUTCFullYear(), 0, 1)), end };
}

/** Human-readable names for board period ids (`2026-W42`, `2026-07`, `2026`). */
export function usePeriodLabels(): (kind: ApplauseBoardPeriodKind, id: string) => RankingsPeriodLabel {
  const { locale } = useLocale();
  const t = useTranslations(messages);

  return useMemo(() => {
    // Single-date formats joined by message templates rather than
    // `formatRange`, whose interval patterns differ between server and
    // browser ICU builds and would break hydration.
    const intlLocale = INTL_LOCALES[locale];
    const monthDay = new Intl.DateTimeFormat(intlLocale, { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const monthTitle = new Intl.DateTimeFormat(intlLocale, { year: 'numeric', month: 'long', timeZone: 'UTC' });
    const monthShort = new Intl.DateTimeFormat(intlLocale, { month: 'short', timeZone: 'UTC' });
    const yearTitle = new Intl.DateTimeFormat(intlLocale, { year: 'numeric', timeZone: 'UTC' });

    return (kind, id) => {
      const span = periodCalendarSpan(kind, id);
      const year = id.slice(0, 4);
      if (!span) return { title: id, short: id, range: '', rangeInYear: '', year };

      const from = monthDay.format(span.start);
      const to = monthDay.format(span.end);
      const startYear = span.start.getUTCFullYear();
      const endYear = span.end.getUTCFullYear();
      const shortRange = t('periodRangeInYear', { p0: from, p1: to });
      const range = startYear === endYear
        ? t('periodRange', { p0: from, p1: to, p2: endYear })
        : t('periodRangeAcrossYears', { p0: from, p1: startYear, p2: to, p3: endYear });
      if (kind === 'weekly') {
        const week = t('weekNumber', { p0: Number(id.slice(6)) });
        return { title: week, short: week, range, rangeInYear: shortRange, year };
      }
      if (kind === 'monthly') {
        return {
          title: monthTitle.format(span.start),
          short: monthShort.format(span.start),
          range,
          rangeInYear: shortRange,
          year,
        };
      }
      const title = yearTitle.format(span.start);
      return { title, short: title, range, rangeInYear: shortRange, year };
    };
  }, [locale, t]);
}
