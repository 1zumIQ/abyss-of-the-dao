'use client';

import { messages } from '../messages';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import type { Locale } from '@daoyuan/i18n/core';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';

import { getApplausePeriodEndMs, getBeijingPeriods } from '@daoyuan/catalog/applause/domain/periods';
import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';

import type {
  ApplauseBoardPeriodArchive,
  ApplauseBoardPeriodKind,
} from '@/modules/catalog/applause/application';

import { usePeriodLabels } from './usePeriodLabels';

const DAY_MS = 24 * 60 * 60 * 1000;
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const INTL_LOCALES: Record<Locale, string> = { en: 'en-US', zh: 'zh-CN' };

type MonthCursor = { year: number; month: number };

/** Monday of an ISO week id, as a UTC-midnight calendar date. */
function weekMonday(id: string): Date {
  const endMs = getApplausePeriodEndMs('week', id) ?? 0;
  return new Date(endMs + BEIJING_OFFSET_MS - 7 * DAY_MS);
}

/** Calendar month a week belongs to: the month holding its Thursday, as in ISO 8601. */
function weekMonth(id: string): MonthCursor {
  const thursday = new Date(weekMonday(id).getTime() + 3 * DAY_MS);
  return { year: thursday.getUTCFullYear(), month: thursday.getUTCMonth() };
}

/** Week rows (Monday dates) whose Thursday falls in the given month. */
function monthWeeks({ year, month }: MonthCursor): Date[] {
  const first = new Date(Date.UTC(year, month, 1));
  const firstThursday = new Date(first.getTime() + ((4 - first.getUTCDay() + 7) % 7) * DAY_MS);
  const weeks: Date[] = [];
  for (let thursday = firstThursday; thursday.getUTCMonth() === month; thursday = new Date(thursday.getTime() + 7 * DAY_MS)) {
    weeks.push(new Date(thursday.getTime() - 3 * DAY_MS));
  }
  return weeks;
}

function compareCursor(a: MonthCursor, b: MonthCursor): number {
  return a.year - b.year || a.month - b.month;
}

function shiftMonth({ year, month }: MonthCursor, delta: number): MonthCursor {
  const date = new Date(Date.UTC(year, month + delta, 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() };
}

/**
 * Calendar picker for the active board kind, opened from the stepper label:
 * weeks pick as rows of a month calendar, months from a year's grid and
 * years from the archive grid. Periods without a board are disabled, the
 * current one is filled and the newest one is ringed and reachable from the
 * footer.
 */
export function RankingsPeriodPicker({
  kind,
  periods,
  latestPeriodId,
  currentPeriodId,
}: {
  /** Board kind whose periods are offered (the active kind). */
  kind: ApplauseBoardPeriodKind;
  /** Ascending period ids per kind; the last yearly id is the open year. */
  periods: ApplauseBoardPeriodArchive;
  /** Newest reachable period of `kind`, ringed and offered in the footer. */
  latestPeriodId?: string;
  /** Period id of the current page, shown in the trigger and filled in the grid. */
  currentPeriodId?: string;
}) {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const router = useRouter();
  const labelOf = usePeriodLabels();
  const gridRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const ids = periods[kind];
  const available = useMemo(() => new Set(ids), [ids]);
  const current = currentPeriodId && available.has(currentPeriodId) ? currentPeriodId : undefined;
  const anchorId = current ?? latestPeriodId ?? ids[ids.length - 1];

  const [monthCursor, setMonthCursor] = useState<MonthCursor>(() => (
    kind === 'weekly' && anchorId ? weekMonth(anchorId) : { year: 0, month: 0 }
  ));
  const [yearCursor, setYearCursor] = useState(() => Number(anchorId?.slice(0, 4) ?? 0));

  const formats = useMemo(() => {
    const intlLocale = INTL_LOCALES[locale];
    return {
      monthTitle: new Intl.DateTimeFormat(intlLocale, { year: 'numeric', month: 'long', timeZone: 'UTC' }),
      monthShort: new Intl.DateTimeFormat(intlLocale, { month: 'short', timeZone: 'UTC' }),
      weekday: new Intl.DateTimeFormat(intlLocale, { weekday: 'narrow', timeZone: 'UTC' }),
      day: new Intl.DateTimeFormat(intlLocale, { day: 'numeric', timeZone: 'UTC' }),
    };
  }, [locale]);

  const select = (id: string) => {
    setOpen(false);
    if (id !== currentPeriodId) router.push(`/applause/rankings/${kind}/${id}` as Route);
  };

  const cellState = (id: string) => ({
    disabled: !available.has(id),
    'aria-current': id === current ? 'page' as const : undefined,
    'data-latest': id === latestPeriodId ? 'true' : undefined,
  });

  let heading = '';
  let previous: (() => void) | undefined;
  let next: (() => void) | undefined;
  let previousLabel = t('previousYear');
  let nextLabel = t('nextYear');
  let body: ReactNode = null;

  if (kind === 'weekly' && ids.length > 0) {
    const first = weekMonth(ids[0]);
    const last = weekMonth(ids[ids.length - 1]);
    heading = formats.monthTitle.format(new Date(Date.UTC(monthCursor.year, monthCursor.month, 1)));
    previousLabel = t('previousMonth');
    nextLabel = t('nextMonth');
    if (compareCursor(monthCursor, first) > 0) previous = () => setMonthCursor(shiftMonth(monthCursor, -1));
    if (compareCursor(monthCursor, last) < 0) next = () => setMonthCursor(shiftMonth(monthCursor, 1));
    const weeks = monthWeeks(monthCursor);
    body = (
      <div className="c-rankings-picker__calendar" role="group" aria-label={heading}>
        <div className="c-rankings-picker__weekdays" aria-hidden="true">
          {weeks[0] && Array.from({ length: 7 }, (_, day) => (
            <span key={day}>{formats.weekday.format(new Date(weeks[0].getTime() + day * DAY_MS))}</span>
          ))}
        </div>
        {weeks.map((monday) => {
          const id = getBeijingPeriods(monday).week;
          return (
            <button
              key={id}
              type="button"
              className="c-rankings-picker__week"
              aria-label={labelOf('weekly', id).title}
              onClick={() => select(id)}
              {...cellState(id)}
            >
              {Array.from({ length: 7 }, (_, day) => {
                const date = new Date(monday.getTime() + day * DAY_MS);
                return (
                  <span
                    key={day}
                    className="c-rankings-picker__day"
                    data-outside={date.getUTCMonth() !== monthCursor.month ? 'true' : undefined}
                  >
                    {formats.day.format(date)}
                  </span>
                );
              })}
            </button>
          );
        })}
      </div>
    );
  } else if (kind === 'monthly' && ids.length > 0) {
    const firstYear = Number(ids[0].slice(0, 4));
    const lastYear = Number(ids[ids.length - 1].slice(0, 4));
    heading = String(yearCursor);
    if (yearCursor > firstYear) previous = () => setYearCursor(yearCursor - 1);
    if (yearCursor < lastYear) next = () => setYearCursor(yearCursor + 1);
    body = (
      <div className="c-rankings-picker__grid" role="group" aria-label={heading}>
        {Array.from({ length: 12 }, (_, month) => {
          const id = `${yearCursor}-${String(month + 1).padStart(2, '0')}`;
          return (
            <button
              key={id}
              type="button"
              className="c-rankings-picker__cell"
              aria-label={labelOf('monthly', id).title}
              onClick={() => select(id)}
              {...cellState(id)}
            >
              {formats.monthShort.format(new Date(Date.UTC(yearCursor, month, 1)))}
            </button>
          );
        })}
      </div>
    );
  } else if (kind === 'yearly') {
    heading = t('yearlyRankings');
    body = (
      <div className="c-rankings-picker__grid" role="group" aria-label={heading}>
        {ids.map((id) => (
          <button
            key={id}
            type="button"
            className="c-rankings-picker__cell"
            aria-label={labelOf('yearly', id).title}
            onClick={() => select(id)}
            {...cellState(id)}
          >
            {id}
          </button>
        ))}
      </div>
    );
  }

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen && anchorId) {
          if (kind === 'weekly') setMonthCursor(weekMonth(anchorId));
          else setYearCursor(Number(anchorId.slice(0, 4)));
        }
        setOpen(nextOpen);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className="c-rankings-board__period-trigger"
          aria-label={current
            ? `${t('selectRankingPeriod')}: ${labelOf(kind, current).title}`
            : t('selectRankingPeriod')}
          disabled={ids.length === 0}
        >
          <span>{current ? labelOf(kind, current).title : t('period')}</span>
          <ChevronDown aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="center"
        side="bottom"
        sideOffset={8}
        collisionPadding={12}
        className="c-rankings-picker"
        aria-label={t('selectRankingPeriod')}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const grid = gridRef.current;
          const target = grid?.querySelector<HTMLElement>('[aria-current="page"]')
            ?? grid?.querySelector<HTMLElement>('button:not(:disabled)');
          target?.focus({ preventScroll: true });
        }}
      >
        <div className="c-rankings-picker__header">
          <PickerStep label={previousLabel} onStep={previous} icon={<ChevronLeft aria-hidden="true" />} />
          <span className="c-rankings-picker__heading" aria-live="polite">{heading}</span>
          <PickerStep label={nextLabel} onStep={next} icon={<ChevronRight aria-hidden="true" />} />
        </div>
        <div ref={gridRef}>{body}</div>
        {latestPeriodId ? (
          <div className="c-rankings-picker__footer">
            <button
              type="button"
              className="c-rankings-picker__latest"
              aria-current={latestPeriodId === current ? 'page' : undefined}
              onClick={() => select(latestPeriodId)}
            >
              <span className="c-rankings-picker__latest-tag">{t('latest')}</span>
              {labelOf(kind, latestPeriodId).title}
            </button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

/** Header arrow; hidden but space-keeping at either end of the archive. */
function PickerStep({
  label,
  onStep,
  icon,
}: {
  label: string;
  onStep?: () => void;
  icon: ReactNode;
}) {
  return (
    <button
      type="button"
      className="c-rankings-picker__step"
      aria-label={label}
      title={label}
      disabled={!onStep}
      onClick={onStep}
    >
      {icon}
    </button>
  );
}
