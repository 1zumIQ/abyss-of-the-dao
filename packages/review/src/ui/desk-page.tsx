'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { Route } from 'next';
import type { ReactNode } from 'react';

import { ReviewPage } from '@daoyuan/review/ui/review-page';
import { reviewDeskViewPath, type ReviewDeskView } from '@daoyuan/review/ui/routes';
import { DropdownMenuItem } from '@daoyuan/ui/dropdown-menu';
import type { MobileShellMenuItem } from '@daoyuan/ui/mobile-shell';
import { usePageRouter } from '@daoyuan/ui/page-link';
import { AdministrationDetailTabs } from '@daoyuan/workshop-administration/ui/administration-detail';
import { AdministrationFilter } from '@daoyuan/workshop-administration/ui/administration-list';
import { useManagementNavigationAccess } from '@daoyuan/workshop-administration/ui/administration-navigation';

import { messages } from './messages';

type DeskType = 'all' | WorkshopPackageType;

/** A segmented control in the phone menu; its options are menu items, so picking one closes the menu. */
function menuSegment(
  label: string,
  options: readonly Readonly<{ label: string; current: boolean; onSelect: () => void }>[],
): MobileShellMenuItem {
  return {
    kind: 'custom',
    key: label,
    content: (
      <div aria-label={label} className="c-segmented c-segmented--fill" role="group">
        {options.map((option) => (
          <DropdownMenuItem
            aria-current={option.current ? 'page' : undefined}
            className="c-segmented__item"
            key={option.label}
            onSelect={option.onSelect}
          >
            {option.label}
          </DropdownMenuItem>
        ))}
      </div>
    ),
  };
}

/**
 * The desk's frame around the shown tab. Its tabs are links, so each is a page of its own, and may
 * carry a count or a note; the type filter carries over between them and ends their row. Phones
 * move both into the top bar's menu.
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
  const tabs = [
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
    attention: false,
    count: undefined,
    ...tab,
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

  const menuItems = [
    menuSegment(translateCopy('desktabs.reviewDesk'), tabs.map((tab) => ({
      label: tab.label,
      current: tab.current,
      onSelect: () => router.push(tab.href),
    }))),
    ...(typeOptions.length > 0 ? [menuSegment(translateCopy('reviewqueue.type'), typeOptions.map((option) => ({
      label: option.label,
      current: option.value === packageType,
      onSelect: () => router.replace(option.href, { scroll: false }),
    })))] : []),
  ];

  return (
    <ReviewPage
      busy={busy}
      lead={lead}
      menuItems={menuItems}
      title={title}
    >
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
