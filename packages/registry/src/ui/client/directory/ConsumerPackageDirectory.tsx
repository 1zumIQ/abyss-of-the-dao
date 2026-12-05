'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { registryMessages } from '@daoyuan/registry/messages';

import { useMemo, type ReactNode } from 'react';
import { Search, type LucideIcon } from 'lucide-react';
import { useAppEntranceReadiness } from '@daoyuan/ui/app-entrance';

import { DirectorySortMenuContent } from './DirectorySortMenuSlot';
import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import type { PublicDirectorySort } from '@daoyuan/registry/domain/directory-sort';

import { DirectorySortControl } from './DirectorySortControl';
import { DirectoryOrderReveal } from './DirectoryOrderReveal';
import { useDirectoryOrderPending, useDirectorySortedItems } from './use-directory-sort';
import { usePackageDownloadCounts } from '../use-package-download-counts';
import { VirtualizedPackageMasonry } from './VirtualizedPackageMasonry';

interface ConsumerPackageDirectoryProps<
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
  title: string;
  titleId: string;
  hasActiveFilters?: boolean;
  emptyPending?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  /** Glyph in the empty state's icon circle; a search mark unless the page's scope has its own. */
  emptyIcon?: LucideIcon;
  /** One recovery action under the empty state, such as clearing filters or browsing every work. */
  emptyAction?: Readonly<{ label: string; onAction: () => void }>;
  /** Full-directory loading or failure status rendered after the list. */
  loadStatus?: ReactNode;
  status?: ReactNode;
  /** Page title block at the start of the list head row, before the heading actions. */
  lead?: ReactNode;
  headingActions?: ReactNode;
  /** Active-filter summary directly under the list head row. */
  filters?: ReactNode;
  showPublisher?: boolean;
  renderAction?: (item: Item) => ReactNode;
  /** Installation status below card actions. */
  renderStatus?: (item: Item) => ReactNode;
}

/**
 * The consumer directory owns composition: the same items determine batched download counts, sorting, empty
 * state, and the virtual masonry gallery.
 */
export function ConsumerPackageDirectory<
  Item extends PublicPackageListItemV1 = PublicPackageListItemV1,
>({
  items,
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
  emptyIcon: EmptyIcon = Search,
  emptyAction,
  loadStatus,
  status,
  lead,
  headingActions,
  filters,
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
  const {
    counts: downloadCounts,
    failed: countsFailed,
    unlisted: countsUnlisted,
    retry: retryCounts,
  } = usePackageDownloadCounts(packageIds);

  const countsComplete = items.every(({ packageId }) => downloadCounts?.has(packageId));
  const sortedItems = useDirectorySortedItems(items, sort, countsComplete ? downloadCounts : null);
  const orderPending = useDirectoryOrderPending();
  const collectionPending = collectionLoading || collectionFailed;
  const downloadsSortPending = !countsComplete || collectionPending;
  // Download ranking needs complete counts; missing counts cannot be ranked as zero.
  // Reuse the ordering reveal while the display order is still incomplete:
  // keep the grid mounted but hidden under its skeleton, then reveal it again.
  // A failure remains a visible alert with retry instead of a loading state.
  const rankingPending = sort === 'downloads' && downloadsSortPending;
  // Counts that load but leave out works the current Registry no longer lists cannot rank this page's pinned
  // generation, and asking again returns the same answer. Keep the works browsable in Registry order instead.
  const rankingUnavailable = rankingPending && !collectionPending && !countsFailed && countsUnlisted;
  // Stable random ordering applies to any subset, but newly collected entries
  // may insert before visible cards until collection finishes. This shares the
  // pending-order reveal; count failures do not bypass it, since random sorting does not use counts.
  const insertionPending = sort === 'random' && collectionLoading;
  const displayPending = orderPending || insertionPending
    || (rankingPending && !countsFailed && !rankingUnavailable);
  const countsAlert = !orderPending && rankingPending && countsFailed;
  // The first screen is ready when the revealed grid or settled empty state can show. Visible count or
  // collection failures release a pending site preloader so their retry controls stay reachable.
  useAppEntranceReadiness({
    ready: items.length === 0 ? !emptyPending : !displayPending,
    failed: collectionFailed || countsAlert,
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
      <VirtualizedPackageMasonry
        downloadCounts={downloadCounts}
        items={sortedItems}
        renderAction={renderAction}
        renderStatus={renderStatus}
        showPublisher={showPublisher}
      />
    </DirectoryOrderReveal>
  );

  const content = items.length === 0
    ? emptyPending ? null : (
      <section className="c-empty c-directory-empty">
        <span className="c-directory-empty__icon" aria-hidden="true"><EmptyIcon /></span>
        <p className="c-empty__title">
          {hasActiveFilters ? t("no_matching_content") : emptyTitle}
        </p>
        <p className="c-empty__description">
          {hasActiveFilters
            ? t("try_shorter_keywords_or_clear_filters_to_view_all_content")
            : emptyDescription}
        </p>
        {emptyAction ? (
          <div className="c-empty__action">
            <Button type="button" variant="outline" onClick={emptyAction.onAction}>{emptyAction.label}</Button>
          </div>
        ) : null}
      </section>
    )
    // The initial seed-less hydration frame always follows the reveal branch,
    // regardless of ordering. Failure content appears only after ordering is ready.
    : countsAlert
      ? <div role="alert" className="c-directory-load-status">
          {t("download_counts_failed_to_load")}<Button type="button" variant="outline" onClick={retryCounts}>{t("retry_download_counts")}</Button>
        </div>
      : !orderPending && rankingUnavailable
        ? <>
            <p role="status" className="c-directory-load-status">{t("some_works_changed_after_this_page_loaded_refresh_to_sort_by_downloads")}</p>
            {grid}
          </>
        : grid;

  const sortControlProps = {
    sort,
    onSortChange,
    downloadsDisabled: collectionPending || (!countsComplete && !countsFailed && !countsUnlisted),
    downloadsHint: collectionPending ? t("sorting_available_after_full_directory_loads") : t("download_count_unavailable"),
  };

  const listControls = <>{headingActions}<DirectorySortControl {...sortControlProps} /></>;

  return (
    <section className="l-stack" aria-labelledby={titleId}>
      <div className="c-pub-list-head c-pub-list-head--gallery c-app-entrance__controls">
        {lead}
        <h2 className="sr-only" id={titleId} tabIndex={-1}>{title}</h2>
        {/* Beside a title, scope and sort stay together and wrap under it as one group. */}
        {lead ? <div className="c-pub-list-head__controls">{listControls}</div> : listControls}
      </div>
      <DirectorySortMenuContent><DirectorySortControl {...sortControlProps} mobile /></DirectorySortMenuContent>
      {filters}
      {status}
      {content}
      {loadStatus}
    </section>
  );
}
