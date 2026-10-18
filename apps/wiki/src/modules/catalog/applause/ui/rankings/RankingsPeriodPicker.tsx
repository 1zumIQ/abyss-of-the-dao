'use client';

import { messages } from '../messages';
import { useTranslations } from '@daoyuan/i18n/react';

import type { Route } from 'next';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';

import type {
  ApplauseBoardPeriodArchive,
  ApplauseBoardPeriodKind,
} from '@/modules/catalog/applause/application';

import { usePeriodLabels } from './usePeriodLabels';

const KIND_LABELS: Record<ApplauseBoardPeriodKind, keyof typeof messages.en> = {
  weekly: 'weeklyRankings',
  monthly: 'monthlyRankings',
  yearly: 'yearlyRankings',
};

/**
 * Period archive for the active board kind, opened from the stepper label.
 * Weeks and months are grouped newest-first under their year (months as a
 * calendar grid); the current period is centered and focused on open.
 */
export function RankingsPeriodPicker({
  kind,
  periods,
  latestPeriodId,
  currentPeriodId,
}: {
  /** Board kind whose archive is listed (the active kind). */
  kind: ApplauseBoardPeriodKind;
  /** Ascending period ids per kind; the last yearly id is the open year. */
  periods: ApplauseBoardPeriodArchive;
  /** Newest reachable period of `kind`, marked in the list. */
  latestPeriodId?: string;
  /** Period id of the current page, highlighted in the list. */
  currentPeriodId?: string;
}) {
  const t = useTranslations(messages);
  const labelOf = usePeriodLabels();
  const [open, setOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const ids = periods[kind];
  const openYearId = periods.yearly[periods.yearly.length - 1];
  const current = currentPeriodId && ids.includes(currentPeriodId)
    ? labelOf(kind, currentPeriodId)
    : undefined;

  const groups = useMemo(() => {
    const byYear: { year: string; ids: string[] }[] = [];
    for (const id of [...ids].reverse()) {
      const year = kind === 'yearly' ? '' : labelOf(kind, id).year;
      const group = byYear[byYear.length - 1];
      if (group && group.year === year) group.ids.push(id);
      else byYear.push({ year, ids: [id] });
    }
    return byYear;
  }, [ids, kind, labelOf]);

  useEffect(() => {
    if (!open) return;
    const scroller = scrollRef.current;
    const target = scroller?.querySelector<HTMLElement>('[aria-current="page"]');
    if (target) target.scrollIntoView?.({ block: 'center' });
    else scroller?.scrollTo({ top: 0 });
  }, [open]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="c-rankings-board__period-trigger"
          disabled={ids.length === 0}
        >
          <span className="sr-only">{t('selectRankingPeriod')}: </span>
          <span className="c-rankings-board__period-label">
            <span className="c-rankings-board__period-title">{current?.title ?? t('period')}</span>
            {current?.range ? (
              <span className="c-rankings-board__period-range">{current.range}</span>
            ) : null}
          </span>
          <ChevronDown className="c-rankings-board__period-chevron" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="center"
        side="bottom"
        sideOffset={10}
        collisionPadding={12}
        className="c-rankings-board__picker"
        aria-label={t('selectRankingPeriod')}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const scroller = scrollRef.current;
          const target = scroller?.querySelector<HTMLElement>('[aria-current="page"]')
            ?? scroller?.querySelector<HTMLElement>('a[href]');
          target?.focus({ preventScroll: true });
        }}
      >
        <div className="c-rankings-board__picker-header">
          <span className="c-rankings-board__picker-title">{t(KIND_LABELS[kind])}</span>
          <span className="c-rankings-board__picker-count">{t('periodCount', { p0: ids.length })}</span>
        </div>
        <div ref={scrollRef} className="c-rankings-board__picker-scroll">
          {groups.map((group) => (
            <div key={group.year || kind} className="c-rankings-board__picker-group">
              {group.year ? (
                <span className="c-rankings-board__picker-year" aria-hidden="true">{group.year}</span>
              ) : null}
              <ul
                className={kind === 'monthly'
                  ? 'c-rankings-board__picker-list c-rankings-board__picker-list--grid'
                  : 'c-rankings-board__picker-list'}
                aria-label={group.year
                  ? `${t('rankingTypePeriods', { p0: t(KIND_LABELS[kind]) })} · ${group.year}`
                  : t('rankingTypePeriods', { p0: t(KIND_LABELS[kind]) })}
              >
                {group.ids.map((id) => {
                  const label = labelOf(kind, id);
                  const isCurrent = id === currentPeriodId;
                  const isOpen = kind === 'yearly' && id === openYearId;
                  const isLatest = !isOpen && id === latestPeriodId;
                  return (
                    <li key={id}>
                      <Link
                        href={`/applause/rankings/${kind}/${id}` as Route}
                        prefetch={false}
                        className="c-rankings-board__picker-item"
                        aria-current={isCurrent ? 'page' : undefined}
                        aria-label={kind === 'monthly' ? label.title : undefined}
                        data-latest={isLatest ? 'true' : undefined}
                        onClick={() => setOpen(false)}
                      >
                        <span className="c-rankings-board__picker-item-title">
                          {kind === 'monthly' ? label.short : label.title}
                        </span>
                        {kind === 'weekly' ? (
                          <span className="c-rankings-board__picker-item-range">{label.rangeInYear}</span>
                        ) : null}
                        {kind !== 'monthly' && (isOpen || isLatest) ? (
                          <span className="c-rankings-board__picker-item-badge">
                            {isOpen ? t('inProgress') : t('latest')}
                          </span>
                        ) : null}
                        {isCurrent && kind !== 'monthly' ? (
                          <Check className="c-rankings-board__picker-item-check" aria-hidden="true" />
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
