'use client';
import { messages } from '../messages';
import { useTranslations } from '@daoyuan/i18n/react';

import type { Route } from 'next';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { CalendarRange, ChevronDown } from 'lucide-react';

import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';

import type {
  ApplauseBoardPeriodArchive,
  ApplauseBoardPeriodKind,
} from '@/modules/catalog/applause/application';

const KIND_LABELS: Record<ApplauseBoardPeriodKind, keyof typeof messages.en> = {
  weekly: 'weeklyRankings',
  monthly: 'monthlyRankings',
  yearly: 'yearlyRankings',
};
const KIND_TABS = Object.entries(KIND_LABELS) as [ApplauseBoardPeriodKind, keyof typeof messages.en][];

/**
 * Period archive picker living inside the board switcher pill. The popover
 * offers per-kind tabs and a scrollable newest-first list of period links;
 * the current period is centered in view whenever the list opens or the tab
 * returns to its kind.
 */
export function RankingsPeriodPicker({
  initialKind,
  periods,
  currentPeriodId,
}: {
  /** Tab selected each time the picker opens (the active board kind). */
  initialKind: ApplauseBoardPeriodKind;
  /** Ascending period ids per kind; the last yearly id is the open year. */
  periods: ApplauseBoardPeriodArchive;
  /** Period id of the current page, highlighted when its tab is visible. */
  currentPeriodId?: string;
}) {
  const t = useTranslations(messages);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ApplauseBoardPeriodKind>(initialKind);
  const listRef = useRef<HTMLUListElement>(null);

  const openYearId = periods.yearly[periods.yearly.length - 1];

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    const current = list?.querySelector<HTMLElement>('[data-current="true"]');
    if (current) current.scrollIntoView?.({ block: 'center' });
    else list?.scrollTo({ top: 0 });
  }, [open, kind]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setKind(initialKind);
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className="c-rankings-board__period-picker-trigger"
          aria-label={t('selectRankingPeriod')}
          title={t('selectRankingPeriod')}
        >
          <CalendarRange aria-hidden="true" />
          <span className="c-rankings-board__period-picker-trigger-label">
            {currentPeriodId ?? t('period')}
          </span>
          <ChevronDown aria-hidden="true" data-open={open ? 'true' : undefined} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="center"
        side="bottom"
        sideOffset={8}
        collisionPadding={12}
        className="c-rankings-board__period-picker"
        aria-label={t('selectRankingPeriod')}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const list = listRef.current;
          const target = list?.querySelector<HTMLElement>('[data-current="true"]')
            ?? list?.querySelector<HTMLElement>('.c-rankings-board__period-picker-item');
          target?.focus({ preventScroll: true });
        }}
      >
        <div className="c-rankings-board__period-picker-tabs" role="group" aria-label={t('rankingTypes')}>
          {KIND_TABS.map(([tabKind, label]) => (
            <button
              key={tabKind}
              type="button"
              className="c-rankings-board__period-picker-tab"
              aria-pressed={tabKind === kind}
              disabled={periods[tabKind].length === 0}
              onClick={() => setKind(tabKind)}
            >
              {t(label)}
            </button>
          ))}
        </div>
        <ul
          ref={listRef}
          className="c-rankings-board__period-picker-list"
          aria-label={t('rankingTypePeriods', { p0: t(KIND_LABELS[kind]) })}
        >
          {[...periods[kind]].reverse().map((id) => {
            const isCurrent = kind === initialKind && id === currentPeriodId;
            return (
              <li key={id}>
                <Link
                  href={`/applause/rankings/${kind}/${id}` as Route}
                  prefetch={false}
                  className="c-rankings-board__period-picker-item"
                  data-current={isCurrent ? 'true' : undefined}
                  aria-current={isCurrent ? 'page' : undefined}
                  onClick={() => setOpen(false)}
                >
                  <span className="c-rankings-board__period-picker-item-id">{id}</span>
                  {kind === 'yearly' && id === openYearId ? (
                    <span className="c-rankings-board__period-picker-item-badge">{t('inProgress')}</span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
