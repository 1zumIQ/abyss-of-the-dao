'use client';

import { messages } from '../messages';
import { useTranslations } from '@daoyuan/i18n/react';
import type { Route } from 'next';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';

import type {
  ApplauseBoardLatestPeriods,
  ApplauseBoardPeriodArchive,
  ApplauseBoardPeriodKind,
} from '@/modules/catalog/applause/application';

import { RankingsPeriodPicker } from './RankingsPeriodPicker';

/** Latest closed period id per kind; `yearly` may be the open (in-progress) year. */
export type RankingsPeriodLatest = ApplauseBoardLatestPeriods;

export type RankingsPeriodNavProps = {
  active: ApplauseBoardPeriodKind;
  latest: RankingsPeriodLatest;
  /** Full ascending period history per kind, fed to the archive picker. */
  periods: ApplauseBoardPeriodArchive;
  /** Period id of the current page (period pages only). */
  currentPeriodId?: string;
  previousHref?: Route;
  nextHref?: Route;
};

const SEGMENTS: readonly { kind: ApplauseBoardPeriodKind; label: keyof typeof messages.en }[] = [
  { kind: 'weekly', label: 'weeklyRankings' },
  { kind: 'monthly', label: 'monthlyRankings' },
  { kind: 'yearly', label: 'yearlyRankings' },
];

function segmentHref(
  kind: ApplauseBoardPeriodKind,
  latest: RankingsPeriodLatest,
): Route | undefined {
  const periodId = latest[kind];
  return periodId
    ? `/applause/rankings/${kind}/${periodId}` as Route
    : undefined;
}

export function RankingsPeriodNav({
  active,
  latest,
  periods,
  currentPeriodId,
  previousHref,
  nextHref,
}: RankingsPeriodNavProps) {
  const t = useTranslations(messages);
  return (
    <nav className="c-rankings-board__period-nav" aria-label={t('rankingPeriods')}>
      <div className="c-rankings-board__period-row">
        <PeriodArrow
          href={previousHref}
          direction="previous"
          label={t('previousPeriod')}
          icon={<ChevronLeft aria-hidden="true" />}
        />
        <div className="c-rankings-board__period-segments" role="group">
          {SEGMENTS.map(({ kind, label }) => {
            const href = segmentHref(kind, latest);
            if (!href) {
              return (
                <span
                  key={kind}
                  className="c-rankings-board__period-segment"
                  aria-disabled="true"
                >
                  {t(label)}
                </span>
              );
            }
            return (
              <Link
                key={kind}
                href={href}
                prefetch={false}
                aria-current={kind === active ? 'page' : undefined}
                className="c-rankings-board__period-segment"
              >
                {t(label)}
              </Link>
            );
          })}
          <span className="c-rankings-board__period-segments-divider" aria-hidden="true" />
          <RankingsPeriodPicker
            initialKind={active}
            periods={periods}
            currentPeriodId={currentPeriodId}
          />
        </div>
        <PeriodArrow
          href={nextHref}
          direction="next"
          label={t('nextPeriod')}
          icon={<ChevronRight aria-hidden="true" />}
        />
      </div>
      {previousHref || nextHref ? (
        <div className="c-rankings-board__period-siblings">
          {previousHref ? (
            <Link
              href={previousHref}
              prefetch={false}
              className="c-rankings-board__period-sibling"
              rel="prev"
            >
              <ChevronLeft aria-hidden="true" />
              {t('previousPeriod')}</Link>
          ) : null}
          {currentPeriodId ? (
            <span className="c-rankings-board__period-current">{currentPeriodId}</span>
          ) : null}
          {nextHref ? (
            <Link
              href={nextHref}
              prefetch={false}
              className="c-rankings-board__period-sibling"
              rel="next"
            >
              {t('nextPeriod')}<ChevronRight aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      ) : null}
    </nav>
  );
}

/** Desktop-only round arrow flanking the segments; a dimmed placeholder keeps the row symmetric. */
function PeriodArrow({
  href,
  direction,
  label,
  icon,
}: {
  href?: Route;
  direction: 'previous' | 'next';
  label: string;
  icon: ReactNode;
}) {
  const className = `c-rankings-board__period-arrow c-rankings-board__period-arrow--${direction}`;
  if (!href) {
    return <span className={className} aria-hidden="true">{icon}</span>;
  }
  return (
    <Link
      href={href}
      prefetch={false}
      className={className}
      rel={direction === 'previous' ? 'prev' : 'next'}
      aria-label={label}
      title={label}
    >
      {icon}
    </Link>
  );
}
