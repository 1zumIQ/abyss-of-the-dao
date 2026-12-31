'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { Route } from 'next';
import type { ReactNode } from 'react';

import { reviewDeskViewPath, type ReviewDeskView } from '@daoyuan/review/ui/routes';
import { AdministrationDetailTabs } from '@daoyuan/workshop-administration/ui/administration-detail';
import { AdministrationFilter } from '@daoyuan/workshop-administration/ui/administration-list';
import { useManagementNavigationAccess } from '@daoyuan/workshop-administration/ui/administration-navigation';
import { Notice } from '@daoyuan/ui/notice';

import { formatAbsoluteTime } from '@daoyuan/release-presentation/domain/format-time';

import { messages } from './messages';

/*
 * The desk's own pieces of the administration list vocabulary; its lists, rows and identities are
 * the shared administration list components.
 */

/**
 * The desk's tabs, as links so each is a page of its own; the current one is marked and a tab may
 * carry a count or a note beside its label. The type filter carries over between tabs. The shown
 * tab's own filter sits at the row's end.
 */
export function DeskTabs({
  view,
  packageType,
  publishingFailures,
  waitingCount,
  filter,
}: Readonly<{
  view: ReviewDeskView;
  packageType: 'all' | WorkshopPackageType;
  /** Failed publication tasks; the Publishing tab counts them in the attention tone. */
  publishingFailures?: number;
  waitingCount?: number;
  filter?: ReactNode;
}>) {
  const translateCopy = useTranslations(messages);
  // Off the Waiting tab, the rail's own read counts the queue.
  const navigation = useManagementNavigationAccess();
  const waiting = waitingCount ?? navigation?.counts.pendingReviews ?? undefined;
  return (
    <div className="c-review-desk__tabs">
      <AdministrationDetailTabs
        label={translateCopy('desktabs.reviewDesk')}
        tabs={[
          {
            view: 'waiting' as const,
            label: translateCopy('desktabs.waiting'),
            ...(waiting === undefined ? {} : { count: String(waiting), attention: waiting > 0 }),
          },
          {
            view: 'publishing' as const,
            label: translateCopy('desktabs.publishing'),
            ...(publishingFailures ? {
              count: translateCopy('desktabs.failedCount', { count: String(publishingFailures) }),
              attention: true,
            } : {}),
          },
          { view: 'decided' as const, label: translateCopy('desktabs.decided'), count: translateCopy('desktabs.lastThirtyDays') },
        ].map(({ view: tabView, ...tab }) => ({
          ...tab,
          href: reviewDeskViewPath(tabView, packageType),
          current: tabView === view,
        }))}
      />
      {filter}
    </div>
  );
}

/**
 * The type filter over the types the viewer reviews: a reviewer is offered MOD only, an
 * administrator MOD and DLC. A filter is a view of the list, not a page of its own, so Back
 * leaves the desk.
 */
export function DeskTypeFilter({
  allowedPackageTypes,
  packageType,
  hrefFor,
}: Readonly<{
  allowedPackageTypes: readonly WorkshopPackageType[];
  packageType: 'all' | WorkshopPackageType;
  hrefFor: (packageType: 'all' | WorkshopPackageType) => Route;
}>) {
  const translateCopy = useTranslations(messages);
  const typeLabels = Object.freeze({
    dlc: translateCopy('typelabels.officialDlc'),
    mod: translateCopy('typelabels.communityMod'),
  });
  return (
    <AdministrationFilter
      label={translateCopy('reviewqueue.type')}
      options={(['all', ...allowedPackageTypes] as const).map((type) => ({
        value: type,
        label: type === 'all' ? translateCopy('reviewqueue.all') : typeLabels[type],
        href: hrefFor(type),
      }))}
      value={packageType}
    />
  );
}

/**
 * Names the rows of a desk page that failed verification. They are listed by ID and time only
 * and open nothing, so the page says it is incomplete without trusting what failed, and a
 * reviewer can pass the IDs to an operator.
 */
export function DeskUnavailableRows({
  rows,
}: Readonly<{
  rows: readonly Readonly<{ id: string; at: string }>[];
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  if (rows.length === 0) return null;
  return (
    <Notice
      title={translateCopy(
        rows.length === 1 ? 'desklist.unavailableRow' : 'desklist.unavailableRows',
        { count: rows.length },
      )}
      tone="warning"
    >
      <p>{translateCopy('desklist.unavailableRowsHelp')}</p>
      <ul className="c-review-desk__unavailable">
        {rows.map((row) => (
          <li key={row.id}>
            <code>{row.id}</code>
            {' · '}
            <time dateTime={row.at}>{formatAbsoluteTime(row.at, locale)}</time>
          </li>
        ))}
      </ul>
    </Notice>
  );
}
