'use client';

import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import { useMemo, useState } from 'react';

import { useScopedEffect } from '@daoyuan/effect-kit/react';
import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import { publicPackageMatchesQuery } from '@daoyuan/registry/domain/public-index-query';
import { useWorkshopConsumerRegistry } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { workshopClientFailureDetails } from '@daoyuan/workshop-observability/browser-reporter';
import { useConsumerRegistryActions } from '../ConsumerRegistryActionsContext';
import type { usePinnedDirectoryProjection } from '../use-pinned-consumer-projection';
import { matchReleaseEntries } from './entry-search';
import { useDirectoryScope } from './DirectoryScopeFilters';
import { useDirectorySearchMode } from './use-directory-search-mode';

// Search the visible scope first. Badge-only candidates use the same slots afterwards.
const SEARCH_CONCURRENCY = 4;
const EMPTY_MATCHES: ReadonlySet<string> = new Set();
/** Candidate indexes whose entries could not be read, with the read's error. */
type SearchFailures = ReadonlyMap<number, unknown>;
const EMPTY_FAILURES: SearchFailures = new Map();

/** Only a page from the pinned Index names releases the search can read. */
type PageReadiness = 'pinned' | 'pending' | 'unavailable';

/** Directory and publisher pages apply the same local scope before reading searchable texts. */
export function useDirectoryResults<Item extends PublicPackageListItemV1>(items: readonly Item[], text: string | null, page: Pick<ReturnType<typeof usePinnedDirectoryProjection>, 'source' | 'status'>) {
  const { installedPackageIds, isPackageUpdatable } = useConsumerRegistryActions();
  const { searchMode } = useDirectorySearchMode();
  const { visibleItems, updatableItems, ...controls } = useDirectoryScope(items, installedPackageIds, isPackageUpdatable);
  const detailed = searchMode === 'detailed';
  const readiness = page.source === 'registry' ? 'pinned' : page.status === 'loading' ? 'pending' : 'unavailable';
  const entrySearch = useDirectoryEntrySearch(visibleItems, text, detailed, readiness);

  // Only Favorites can hide a work needed for the update badge. Search those works after the
  // visible ones so the same four read slots suffice and badge failures cannot hide an empty result.
  const badgeOnly = useMemo(() => {
    if (controls.scope !== 'favorited' || !text || !updatableItems.length) return [];
    const visible = new Set(visibleItems);
    return updatableItems.filter((item) => !visible.has(item));
  }, [controls.scope, text, updatableItems, visibleItems]);
  const badgeSearch = useDirectoryEntrySearch(badgeOnly, text, detailed && !entrySearch.loading, readiness);
  const updatableCount = useMemo(() => {
    if (!text || !updatableItems.length) return updatableItems.length;
    const updates = new Set(updatableItems);
    return badgeSearch.items.length + entrySearch.items.filter((item) => updates.has(item)).length;
  }, [badgeSearch.items, entrySearch.items, text, updatableItems]);
  return { ...controls, entrySearch, visibleItems: entrySearch.items, updatableCount };
}

export function useDirectoryEntrySearch<Item extends PublicPackageListItemV1>(items: readonly Item[], text: string | null, includeEntries = true, page: PageReadiness = 'pinned') {
  const { consumerRegistry, status } = useWorkshopConsumerRegistry();
  const canRead = page === 'pinned' && status === 'ready';
  const pending = page === 'pending' || (page === 'pinned' && status === 'loading');
  const query = text?.trim() ?? '';
  const candidates = useMemo(() => includeEntries && query ? items.filter((item) => !publicPackageMatchesQuery(item, query)) : [], [includeEntries, items, query]);
  const [state, setState] = useState<{
    source: readonly Item[];
    client: typeof consumerRegistry;
    query: string;
    checked: number;
    matches: ReadonlySet<string>;
    failures: SearchFailures;
    retrying: boolean;
  } | null>(null);
  const [retryRequest, setRetryRequest] = useState<{
    source: readonly Item[];
    client: typeof consumerRegistry;
    indexes: readonly number[];
  } | null>(null);
  const current = includeEntries && state?.source === candidates && state.query === query && state.client === consumerRegistry ? state : null;
  const checked = current?.checked ?? 0;
  const retrying = canRead && Boolean(current?.retrying);
  const loading = retrying || ((canRead || pending) && checked < candidates.length);
  const matches = current?.matches ?? EMPTY_MATCHES;
  const visibleItems = useMemo(() => query
    ? items.filter((item) => publicPackageMatchesQuery(item, query) || matches.has(item.packageId))
    : items, [items, matches, query]);

  // A newer query, candidate list or retry interrupts the search, which aborts its reads.
  useScopedEffect(() => {
    // Keep already matched rows visible when the pinned Index expires,
    // but cancel the work and leave recovery to the Registry's refresh.
    if (!canRead || !candidates.length) return undefined;
    const isRetry = retryRequest?.source === candidates && retryRequest.client === consumerRegistry;
    const indexes = isRetry ? retryRequest.indexes : candidates.map((_, index) => index);
    let completed = 0;

    const check = (index: number) => {
      const item = candidates[index];
      return matchReleaseEntries(consumerRegistry, item.packageId, item.latestRelease.version, query).pipe(
        // A package whose entries cannot be read keeps its error, which the user can copy and retry.
        Effect.result,
        Effect.flatMap((read) => Effect.sync(() => {
          const matched = Result.isSuccess(read) && read.success;
          completed++;
          const finished = completed === indexes.length;
          setState((previous) => {
            const progress = previous?.source === candidates && previous.client === consumerRegistry && previous.query === query
              ? previous
              : { source: candidates, client: consumerRegistry, query, checked: 0, matches: EMPTY_MATCHES, failures: EMPTY_FAILURES, retrying: false };
            const matches = matched && !progress.matches.has(item.packageId)
              ? new Set(progress.matches).add(item.packageId)
              : progress.matches;
            let failures = progress.failures;
            if (Result.isFailure(read)) {
              failures = new Map(failures).set(index, read.failure);
            } else if (failures.has(index)) {
              const remaining = new Map(failures);
              remaining.delete(index);
              failures = remaining;
            }
            return { ...progress, checked: progress.checked + (isRetry ? 0 : 1), matches, failures, retrying: isRetry && !finished };
          });
        })),
      );
    };
    return Effect.forEach(indexes, check, { concurrency: SEARCH_CONCURRENCY, discard: true });
  }, [candidates, canRead, query, consumerRegistry, retryRequest]);

  const failures = current?.failures ?? EMPTY_FAILURES;
  const interrupted = !canRead && !pending;
  const failure = useMemo(() => {
    const [first] = failures;
    if (first === undefined) return null;
    const [index, error] = first;
    return { ...workshopClientFailureDetails(error, { subsystem: 'registry', operation: 'read_release_content' }), packageId: candidates[index].packageId };
  }, [candidates, failures]);

  return {
    items: visibleItems,
    loading,
    retrying,
    checked,
    total: candidates.length,
    /** Works not searched: their read failed, or the Registry stopped before reaching them. */
    failed: failures.size + (interrupted ? candidates.length - checked : 0),
    /** The first package that could not be searched, and why. */
    failure,
    /** The Registry status owns the recovery of an interrupted search. */
    canRetry: canRead,
    retry: () => {
      if (canRead && current && !loading && current.failures.size) {
        setState({ ...current, retrying: true });
        setRetryRequest({ source: candidates, client: consumerRegistry, indexes: [...current.failures.keys()] });
      }
    },
  };
}
