'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import { useMemo, type ReactNode } from 'react';
import { useAppEntranceReadiness } from '@daoyuan/ui/app-entrance';

import { DirectorySortMenuContent } from './DirectorySortMenuSlot';
import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import type { PublicDirectorySort } from '@/modules/registry/domain/directory-sort';

import { DirectorySortControl } from './DirectorySortControl';
import { DirectoryOrderReveal } from './DirectoryOrderReveal';
import { useDirectoryOrderPending, useDirectorySortedItems } from './use-directory-sort';
import { usePackageDownloadCounts } from './use-package-download-counts';
import { VirtualizedPackageGrid } from './VirtualizedPackageGrid';

export interface ConsumerPackageDirectoryProps<
  Item extends PublicPackageListItemV1 = PublicPackageListItemV1,
> {
  items: readonly Item[];
  sort: PublicDirectorySort;
  onSortChange: (sort: PublicDirectorySort) => void;
  /**
 * Full-directory collection is still loading: random ordering awaits the collection, and download sorting awaits
 * the complete directory.
 */
  collectionLoading?: boolean;
  /**
 * Full-directory collection failed: download sorting stays blocked to avoid ranking missing items as zero;
 * random sorting reveals the partial collection.
 */
  collectionFailed?: boolean;
  layout?: 'list' | 'gallery';
  title: string;
  titleId: string;
  hasActiveFilters?: boolean;
  emptyPending?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  /** Full-directory loading or failure status rendered after the list. */
  loadStatus?: ReactNode;
  status?: ReactNode;
  headingActions?: ReactNode;
  showPublisher?: boolean;
  renderAction?: (item: Item) => ReactNode;
  /** Installation status below card actions. */
  renderStatus?: (item: Item) => ReactNode;
}

/**
 * The consumer directory owns composition: the same items determine batched download counts, sorting, empty
 * state, and static or virtual lists.
 */
export function ConsumerPackageDirectory<
  Item extends PublicPackageListItemV1 = PublicPackageListItemV1,
>({
  items,
  layout = 'list',
  sort,
  onSortChange,
  collectionLoading = false,
  collectionFailed = false,
  title,
  titleId,
  hasActiveFilters = false,
  emptyPending = false,
  emptyTitle: suppliedEmptyTitle,
  emptyDescription: suppliedEmptyDescription,
  loadStatus,
  status,
  headingActions,
  showPublisher = true,
  renderAction,
  renderStatus,
}: ConsumerPackageDirectoryProps<Item>) {
  const t = useTranslations(registryMessages);
  const emptyDescription = suppliedEmptyDescription ?? t("the_first_approved_and_published_version_will_appear_here");
  const emptyTitle = suppliedEmptyTitle ?? t("the_public_directory_is_empty");
  const packageIds = useMemo(
    () => items.map(({ packageId }) => packageId),
    [items],
  );
  const { counts: downloadCounts, failed: countsFailed, retry: retryCounts } = usePackageDownloadCounts(packageIds);

  const sortedItems = useDirectorySortedItems(items, sort, downloadCounts);
  const orderPending = useDirectoryOrderPending();
  const collectionPending = collectionLoading || collectionFailed;
  const downloadsSortPending = downloadCounts === null || collectionPending;
  // Download ranking needs complete counts; missing counts cannot be ranked as zero.
  // Reuse the ordering reveal while the display order is still incomplete:
  // keep the grid mounted but hidden under its skeleton, then reveal it again.
  // A failure remains a visible alert with retry instead of a loading state.
  const rankingPending = sort === 'downloads' && downloadsSortPending;
  // Stable random ordering applies to any subset, but newly collected entries
  // may insert before visible cards until collection finishes. This shares the
  // pending-order reveal; count failures do not bypass it, since random sorting does not use counts.
  const insertionPending = sort === 'random' && collectionLoading;
  const displayPending = orderPending || insertionPending || (rankingPending && !countsFailed);
  const countsAlert = !orderPending && rankingPending && countsFailed;
  // The first screen is ready when the revealed grid or settled empty state can show. Visible count or
  // collection failures release a pending site preloader so their retry controls stay reachable.
  useAppEntranceReadiness({
    ready: items.length === 0 ? !emptyPending : !displayPending,
    failed: items.length === 0 ? collectionFailed : countsAlert,
  });

  const grid = (
    <DirectoryOrderReveal
      orderPending={displayPending}
      itemCount={sortedItems.length}
      // Hydration copy must match the ISR shell, which knows only the default order.
      // Expose order-specific waiting reasons only after ordering is ready.
      label={!orderPending && rankingPending
        ? (collectionPending ? t("preparing_the_full_directory_you_can_browse_with_another_sort_order") : t("loading_download_counts"))
        : undefined}
    >
      <VirtualizedPackageGrid
        downloadCounts={downloadCounts}
        items={sortedItems}
        layout={layout}
        renderAction={renderAction}
        renderStatus={renderStatus}
        showPublisher={showPublisher}
      />
    </DirectoryOrderReveal>
  );

  const content = items.length === 0
    ? emptyPending ? null : (
      <section className="c-empty">
        <p className="c-empty__title">
          {hasActiveFilters ? t("no_matching_content") : emptyTitle}
        </p>
        <p className="c-empty__description">
          {hasActiveFilters
            ? t("try_shorter_keywords_or_clear_filters_to_view_all_content")
            : emptyDescription}
        </p>
      </section>
    )
    // The initial seed-less hydration frame always follows the reveal branch,
    // regardless of ordering. Failure content appears only after ordering is ready.
    : countsAlert
      ? <div role="alert" className="c-directory-load-status">
          {t("download_counts_failed_to_load")}<button type="button" className="c-button c-button--outline" onClick={retryCounts}>{t("retry_download_counts")}</button>
        </div>
      : grid;

  const sortControlProps = {
    sort,
    onSortChange,
    downloadsDisabled: collectionPending || (downloadCounts === null && !countsFailed),
    downloadsHint: collectionPending ? t("sorting_available_after_full_directory_loads") : t("download_count_unavailable"),
  };

  return (
    <section className="l-stack" aria-labelledby={titleId}>
      <div className={`c-pub-list-head c-app-entrance__controls${layout === 'gallery' ? ' c-pub-list-head--gallery' : ''}`}>
        {headingActions}
        <h2 className="sr-only" id={titleId} tabIndex={-1}>{title}</h2>
        <DirectorySortControl {...sortControlProps} />
      </div>
      <DirectorySortMenuContent><DirectorySortControl {...sortControlProps} mobile /></DirectorySortMenuContent>
      {status}
      {content}
      {loadStatus}
    </section>
  );
}
