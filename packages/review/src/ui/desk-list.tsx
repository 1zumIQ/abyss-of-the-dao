'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { Route } from 'next';

import { reviewDeskViewPath, type ReviewDeskView } from '@daoyuan/review/ui/routes';
import { AdministrationDetailTabs } from '@daoyuan/workshop-governance/administration/ui/administration-detail';
import { AdministrationFilter } from '@daoyuan/workshop-governance/administration/ui/administration-list';
import { useManagementNavigationAccess } from '@daoyuan/workshop-governance/administration/ui/administration-navigation';

import { messages } from './messages';

/*
 * The desk's own pieces of the administration list vocabulary; its lists, rows and identities are
 * the shared administration list components.
 */

/**
 * The desk's tabs, as links so each is a page of its own; the current one is marked and a tab may
 * carry a count or a note beside its label. The type filter carries over between tabs.
 */
export function DeskTabs({
  view,
  packageType,
  publishingFailures,
  waitingCount,
}: Readonly<{
  view: ReviewDeskView;
  packageType: 'all' | WorkshopPackageType;
  /** Failed publication tasks; the Publishing tab counts them in the attention tone. */
  publishingFailures?: number;
  waitingCount?: number;
}>) {
  const translateCopy = useTranslations(messages);
  // Off the Waiting tab, the rail's own read counts the queue.
  const navigation = useManagementNavigationAccess();
  const waiting = waitingCount ?? navigation?.counts.pendingReviews ?? undefined;
  return (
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
