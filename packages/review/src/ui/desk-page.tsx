'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { Route } from 'next';
import type { ReactNode } from 'react';

import { ReviewPage } from '@daoyuan/review/ui/review-page';
import { reviewDeskViewPath, type ReviewDeskView } from '@daoyuan/review/ui/routes';
import { MobileShellStatus, type MobileShellMenuItem } from '@daoyuan/ui/mobile-shell';
import { usePageRouter } from '@daoyuan/ui/page-link';
import { AdministrationDetailTabs } from '@daoyuan/workshop-administration/ui/administration-detail';
import { AdministrationFilter } from '@daoyuan/workshop-administration/ui/administration-list';
import {
  managementMenuChoice,
  useManagementNavigationAccess,
} from '@daoyuan/workshop-administration/ui/administration-navigation';

import { messages } from './messages';

type DeskType = 'all' | WorkshopPackageType;

/**
 * The desk's frame around the shown tab. Its tabs are links, so each is a page of its own, and may
 * carry a count or a note; the type filter carries over between them and ends their row. Phones
 * move both into the top bar's menu and name the shown list under the title.
 */
export function DeskPage({
  title,
  lead,
  view,
  packageType,
  busy,
  waitingCount,
  publishingFailures,
  typeFilter,
  children,
}: Readonly<{
  title: string;
  lead: string;
  view: ReviewDeskView;
  packageType: DeskType;
  busy: boolean;
  waitingCount?: number;
  /** Failed publication tasks; the Publishing tab counts them in the attention tone. */
  publishingFailures?: number;
  /**
   * The types the viewer reviews, once the tab's read says so: a reviewer is offered MOD only, an
   * administrator MOD and DLC. A filter is a view of the list, not a page of its own, so Back
   * leaves the desk.
   */
  typeFilter?: Readonly<{
    allowedPackageTypes: readonly WorkshopPackageType[];
    hrefFor: (packageType: DeskType) => Route;
  }>;
  children: ReactNode;
}>) {
  const translateCopy = useTranslations(messages);
  const router = usePageRouter();
  // Off the Waiting tab, the rail's own read counts the queue.
  const navigation = useManagementNavigationAccess();
  const waiting = waitingCount ?? navigation?.counts.pendingReviews ?? undefined;

  const typeLabels: Readonly<Record<DeskType, string>> = {
    all: translateCopy('reviewqueue.all'),
    dlc: translateCopy('typelabels.officialDlc'),
    mod: translateCopy('typelabels.communityMod'),
  };
  const viewLabels: Readonly<Record<ReviewDeskView, string>> = {
    waiting: translateCopy('desktabs.waiting'),
    publishing: translateCopy('desktabs.publishing'),
    decided: translateCopy('desktabs.decided'),
  };
  const tabs = [
    {
      view: 'waiting' as const,
      ...(waiting === undefined ? {} : { count: String(waiting), attention: waiting > 0 }),
    },
    {
      view: 'publishing' as const,
      ...(publishingFailures ? {
        count: translateCopy('desktabs.failedCount', { count: String(publishingFailures) }),
        attention: true,
      } : {}),
    },
    { view: 'decided' as const, count: translateCopy('desktabs.lastThirtyDays') },
  ].map(({ view: tabView, ...tab }) => ({
    attention: false,
    count: undefined,
    ...tab,
    label: viewLabels[tabView],
    href: reviewDeskViewPath(tabView, packageType),
    current: tabView === view,
  }));
  const typeOptions = typeFilter
    ? (['all', ...typeFilter.allowedPackageTypes] as const).map((type) => ({
      value: type,
      label: typeLabels[type],
      href: typeFilter.hrefFor(type),
    }))
    : [];

  const menuItems: readonly MobileShellMenuItem[] = [
    { kind: 'label', key: 'desk-views', label: translateCopy('desktabs.reviewDesk') },
    ...tabs.map((tab) => managementMenuChoice({
      key: `desk-view:${tab.href}`,
      label: tab.label,
      ariaLabel: tab.count === undefined ? undefined : `${tab.label} ${tab.count}`,
      current: tab.current,
      trailing: tab.count === undefined ? undefined : (
        <span className="c-admin-detail-tabs__count" data-tone={tab.attention ? 'attention' : undefined}>
          {tab.count}
        </span>
      ),
      onSelect: () => router.push(tab.href),
    })),
    ...(typeOptions.length > 0 ? [
      { kind: 'label', key: 'desk-types', label: translateCopy('reviewqueue.type') } as const,
      ...typeOptions.map((option) => managementMenuChoice({
        key: `desk-type:${option.value}`,
        label: option.label,
        current: option.value === packageType,
        onSelect: () => router.replace(option.href, { scroll: false }),
      })),
    ] : []),
  ];

  return (
    <ReviewPage
      busy={busy}
      lead={lead}
      menuItems={menuItems}
      title={title}
    >
      <MobileShellStatus
        label={packageType === 'all' ? viewLabels[view] : `${viewLabels[view]} · ${typeLabels[packageType]}`}
      />
      <div className="c-review-desk__tabs">
        <AdministrationDetailTabs label={translateCopy('desktabs.reviewDesk')} tabs={tabs} />
        {typeOptions.length > 0 ? (
          <AdministrationFilter
            label={translateCopy('reviewqueue.type')}
            options={typeOptions}
            value={packageType}
          />
        ) : null}
      </div>
      {children}
    </ReviewPage>
  );
}
