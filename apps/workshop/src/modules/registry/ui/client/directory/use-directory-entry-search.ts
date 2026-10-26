'use client';

import { useEffect, useMemo, useState } from 'react';
import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import { publicPackageMatchesQuery } from '@/modules/registry/domain/public-index-query';
import { useWorkshopConsumerRegistry } from '@/modules/registry/ui/client/session/WorkshopConsumerRegistryContext';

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

  useEffect(() => {
    if (!candidates.length) return;
    const controller = new AbortController();
    const isRetry = retryRequest?.source === candidates && retryRequest.client === releaseContent;
    const indexes = isRetry ? retryRequest.indexes : candidates.map((_, index) => index);
    let next = 0;
    let completed = 0;

    const read = async () => {
      while (!controller.signal.aborted && next < indexes.length) {
        const index = indexes[next++];
        const item = candidates[index];
        let matched = false;
        let failed = false;
        try {
          matched = await releaseContent.matchesEntries(item.packageId, item.latestRelease.version, query, controller.signal);
        } catch {
          failed = true;
        }
        if (controller.signal.aborted) return;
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
      }
    };
    for (let worker = 0; worker < Math.min(SEARCH_CONCURRENCY, indexes.length); worker++) void read();
    return () => controller.abort();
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
