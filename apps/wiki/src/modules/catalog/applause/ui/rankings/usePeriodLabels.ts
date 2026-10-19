'use client';

import { messages } from '../messages';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import type { Locale } from '@daoyuan/i18n/core';
import { useMemo } from 'react';

import type { ApplauseBoardPeriodKind } from '@/modules/catalog/applause/application';

const INTL_LOCALES: Record<Locale, string> = { en: 'en-US', zh: 'zh-CN' };

export type RankingsPeriodLabel = {
  /** Full period name, e.g. "Week 42, 2026" or "July 2026". */
  title: string;
};

/** Human-readable names for board period ids (`2026-W42`, `2026-07`, `2026`). */
export function usePeriodLabels(): (kind: ApplauseBoardPeriodKind, id: string) => RankingsPeriodLabel {
  const { locale } = useLocale();
  const t = useTranslations(messages);

  return useMemo(() => {
    // Single-field formats are stable across server and browser ICU builds.
    const intlLocale = INTL_LOCALES[locale];
    const monthTitle = new Intl.DateTimeFormat(intlLocale, { year: 'numeric', month: 'long', timeZone: 'UTC' });
    const yearTitle = new Intl.DateTimeFormat(intlLocale, { year: 'numeric', timeZone: 'UTC' });

    return (kind, id) => {
      const year = id.slice(0, 4);
      if (kind === 'weekly') {
        const week = Number(id.slice(6));
        return { title: t('weekOfYear', { p0: week, p1: year }) };
      }
      if (kind === 'monthly') {
        const month = new Date(Date.UTC(Number(year), Number(id.slice(5)) - 1, 1));
        return { title: monthTitle.format(month) };
      }
      const title = yearTitle.format(new Date(Date.UTC(Number(year), 0, 1)));
      return { title };
    };
  }, [locale, t]);
}
