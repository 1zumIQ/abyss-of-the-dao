'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { registryMessages } from '@daoyuan/registry/messages';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';

import { useMemo, type ReactNode } from 'react';
import { Search, type LucideIcon } from 'lucide-react';
import { useAppEntranceReadiness } from '@daoyuan/ui/app-entrance';

import { DirectorySortMenuContent } from './DirectorySortMenuSlot';
import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import type { PublicDirectorySort } from '@daoyuan/registry/domain/directory-sort';

import { DirectorySortControl } from './DirectorySortControl';
import { DirectoryRankingStatus } from './DirectoryRankingStatus';
import { DirectoryOrderReveal } from './DirectoryOrderReveal';
import { useDirectorySortedItems, useProvisionalDirectoryOrder } from './use-directory-sort';
import { useDirectoryRanking } from './use-directory-ranking';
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
 * Full-directory collection failed: the partial collection stays readable, and download sorting keeps it in
 * Registry order instead of ranking a subset.
 */
  collectionFailed?: boolean;
  /** Loads the rest of a failed collection. Omit it while something else on the page owns that recovery. */
  onRetryCollection?: () => void;
  title: string;
  titleId: string;
  hasActiveFilters?: boolean;
  emptyPending?: boolean;
  /** Some works could not be searched, so an empty list is not an empty result. */
  searchFailed?: boolean;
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
  onRetryCollection,
  title,
  titleId,
  hasActiveFilters = false,
  emptyPending = false,
  searchFailed = false,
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
    failure: countsFailure,
    retrying: countsRetrying,
    unlisted: countsUnlisted,
    retry: retryCounts,
  } = usePackageDownloadCounts(packageIds);

  const countsComplete = items.every(({ packageId }) => downloadCounts?.has(packageId));
  const collectionPending = collectionLoading || collectionFailed;
  // Download ranking needs the complete directory and every count; missing counts cannot be ranked as zero.
  const rankingPending = sort === 'downloads' && (!countsComplete || collectionPending);
  // Waiting cannot complete a ranking after a failed read, or when the counts leave out works the current Registry
  // no longer lists. The works stay browsable in Registry order while the sort control says so. Failed counts are
  // worth marking there under any sort.
  const rankingFailure = countsFailed && !countsComplete ? 'counts'
    : sort !== 'downloads' ? null
      : collectionFailed ? 'collection'
        : countsUnlisted && !collectionLoading ? 'unlisted' : null;
  const sortedItems = useDirectorySortedItems(items, sort, rankingPending ? null : downloadCounts);
  const provisional = useProvisionalDirectoryOrder();
  // Stable random ordering applies to any subset, but newly collected entries
  // may insert before visible cards until collection finishes. This shares the
  // pending-order reveal; count failures do not bypass it, since random sorting does not use counts.
  const insertionPending = sort === 'random' && collectionLoading;
  // While the display order can still complete, keep the grid mounted but hidden under its skeleton.
  // The provisional order is the document's readable first page: no wait hides it.
  const displayPending = !provisional && (insertionPending || (rankingPending && rankingFailure === null));
  // The first screen is ready when the arranged grid or settled empty state can show. Visible count or
  // collection failures release a pending site preloader so their retry controls stay reachable.
  useAppEntranceReadiness({
    ready: items.length === 0 ? !emptyPending && !searchFailed : !provisional && !displayPending,
    failed: collectionFailed || (rankingPending && countsFailed) || (items.length === 0 && !emptyPending && searchFailed),
  });

  const ranking = useDirectoryRanking({
    chosen: sort === 'downloads',
    pending: rankingPending,
    failure: rankingFailure,
    retrying: countsRetrying,
    recoveries: {
      counts: retryCounts,
      collection: onRetryCollection,
      // A fresh document pins the current Registry, whose works all have counts.
      unlisted: () => window.location.reload(),
    },
  });

  const grid = (
    <DirectoryOrderReveal
      orderPending={displayPending}
      itemCount={sortedItems.length}
      label={rankingPending
        ? (collectionLoading ? t("preparing_the_full_directory_you_can_browse_with_another_sort_order") : t("loading_download_counts"))
        : undefined}
    >
      <VirtualizedPackageMasonry
        deferCovers={provisional}
        downloadCounts={downloadCounts}
        items={sortedItems}
        renderAction={renderAction}
        renderStatus={renderStatus}
        showPublisher={showPublisher}
      />
    </DirectoryOrderReveal>
  );

  const content = items.length === 0
    ? emptyPending || searchFailed ? null : (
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
    : grid;

  const sortControlProps = {
    sort,
    onSortChange,
    downloadsDisabled: collectionPending || (!countsComplete && !countsFailed && !countsUnlisted),
    downloadsHint: collectionPending ? t("sorting_available_after_full_directory_loads") : t("download_count_unavailable"),
    ranking,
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
      <DirectoryRankingStatus ranking={ranking} />
      {filters}
      {status}
      {content}
      {loadStatus}
      {/* The sort control holds the reason and the retry; only the copyable report needs a place in the page. */}
      {ranking.state === 'blocked' && rankingFailure === 'counts' && countsFailure ? (
        <div className="c-directory-load-status">
          {t('download_counts_did_not_load')}
          <FailureDetails {...countsFailure} line />
        </div>
      ) : null}
    </section>
  );
}
