'use client';

import * as Effect from 'effect/Effect';
import { useMemo, useState } from 'react';

import { useScopedEffect } from '@daoyuan/effect-kit/react';
import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import { publicPackageMatchesQuery } from '@daoyuan/registry/domain/public-index-query';
import { useWorkshopConsumerRegistry } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { portStep } from '@daoyuan/effect-kit/ports';


// Leave capacity for foreground content reads in the six-document session limit.
const SEARCH_CONCURRENCY = 4;
const EMPTY_MATCHES: ReadonlySet<string> = new Set();
const EMPTY_FAILURES: ReadonlySet<number> = new Set();

export function useDirectoryEntrySearch<Item extends PublicPackageListItemV1>(items: readonly Item[], text: string | null, includeEntries = true) {
  const { releaseContent } = useWorkshopConsumerRegistry();
  const query = text?.trim() ?? '';
  const candidates = useMemo(() => includeEntries && query ? items.filter((item) => !publicPackageMatchesQuery(item, query)) : [], [includeEntries, items, query]);
  const [state, setState] = useState<{
    source: readonly Item[];
    client: typeof releaseContent;
    query: string;
    checked: number;
    matches: ReadonlySet<string>;
    failures: ReadonlySet<number>;
    retrying: boolean;
  } | null>(null);
  const [retryRequest, setRetryRequest] = useState<{
    source: readonly Item[];
    client: typeof releaseContent;
    indexes: readonly number[];
  } | null>(null);
  const current = includeEntries && state?.source === candidates && state.query === query && state.client === releaseContent ? state : null;
  const checked = current?.checked ?? 0;
  const retrying = current?.retrying ?? false;
  const loading = retrying || checked < candidates.length;
  const matches = current?.matches ?? EMPTY_MATCHES;
  const visibleItems = useMemo(() => query
    ? items.filter((item) => publicPackageMatchesQuery(item, query) || matches.has(item.packageId))
    : items, [items, matches, query]);

  // A newer query, candidate list or retry interrupts the search, which aborts its reads.
  useScopedEffect(() => {
    if (!candidates.length) return undefined;
    const isRetry = retryRequest?.source === candidates && retryRequest.client === releaseContent;
    const indexes = isRetry ? retryRequest.indexes : candidates.map((_, index) => index);
    let completed = 0;

    const check = (index: number) => {
      const item = candidates[index];
      return portStep((signal) => releaseContent.matchesEntries(item.packageId, item.latestRelease.version, query, signal)).pipe(
        // A package whose entries cannot be read counts as a failure the user can retry.
        Effect.match({
          onSuccess: (matched) => ({ matched, failed: false }),
          onFailure: () => ({ matched: false, failed: true }),
        }),
        Effect.flatMap(({ matched, failed }) => Effect.sync(() => {
          completed++;
          const finished = completed === indexes.length;
          setState((previous) => {
            const progress = previous?.source === candidates && previous.client === releaseContent && previous.query === query
              ? previous
              : { source: candidates, client: releaseContent, query, checked: 0, matches: EMPTY_MATCHES, failures: EMPTY_FAILURES, retrying: false };
            const matches = matched && !progress.matches.has(item.packageId)
              ? new Set(progress.matches).add(item.packageId)
              : progress.matches;
            let failures = progress.failures;
            if (failed && !failures.has(index)) {
              failures = new Set(failures).add(index);
            } else if (!failed && failures.has(index)) {
              const remaining = new Set(failures);
              remaining.delete(index);
              failures = remaining;
            }
            return { ...progress, checked: progress.checked + (isRetry ? 0 : 1), matches, failures, retrying: isRetry && !finished };
          });
        })),
      );
    };
    return Effect.forEach(indexes, check, { concurrency: SEARCH_CONCURRENCY, discard: true });
  }, [candidates, items, query, releaseContent, retryRequest]);

  return {
    items: visibleItems,
    loading,
    retrying,
    checked,
    total: candidates.length,
    failed: current?.failures.size ?? 0,
    remaining: candidates.length - checked,
    retry: () => {
      if (current && !loading && current.failures.size) {
        setState({ ...current, retrying: true });
        setRetryRequest({ source: candidates, client: releaseContent, indexes: [...current.failures] });
      }
    },
  };
}
