'use client';

import { useEffect, useMemo, useState } from 'react';
import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import { publicPackageMatchesQuery } from '@/modules/registry/domain/public-index-query';
import { useWorkshopConsumerRegistry } from '@/modules/registry/ui/client/session/WorkshopConsumerRegistryContext';

// Continue automatically, keeping at most two release documents in flight.
const SEARCH_CONCURRENCY = 2;

export function useDirectoryEntrySearch<Item extends PublicPackageListItemV1>(items: readonly Item[], text: string | null, includeEntries = true) {
  const { releaseContent } = useWorkshopConsumerRegistry();
  const query = text?.trim() ?? '';
  const candidates = useMemo(() => includeEntries && query ? items.filter((item) => !publicPackageMatchesQuery(item, query)) : [], [includeEntries, items, query]);
  const [state, setState] = useState<{
    source: readonly Item[];
    client: typeof releaseContent;
    query: string;
    checked: number;
    matches: Set<string>;
    failures: Set<number>;
    retryIndexes: readonly number[];
  } | null>(null);
  const current = includeEntries && state?.source === items && state.query === query && state.client === releaseContent ? state : null;
  const checked = current?.checked ?? 0;
  const retrying = (current?.retryIndexes.length ?? 0) > 0;
  const limit = Math.min(checked + SEARCH_CONCURRENCY, candidates.length);
  const loading = retrying || checked < candidates.length;

  useEffect(() => {
    if (!loading) return;
    const controller = new AbortController();
    const matches = new Set(current?.matches);
    const failures = new Set(current?.failures);
    const indexes = retrying ? (current?.retryIndexes.slice(0, SEARCH_CONCURRENCY) ?? [])
      : Array.from({ length: limit - checked }, (_, index) => checked + index);
    const read = async () => {
      const batch = indexes.map((index) => candidates[index]);
      const results = await Promise.allSettled(batch.map((item) => Promise.resolve().then(() => {
        controller.signal.throwIfAborted();
        return releaseContent.matchesEntries(item.packageId, item.latestRelease.version, query, controller.signal);
      })));
      if (controller.signal.aborted) return;
      results.forEach((result, index) => {
        if (result.status === 'rejected') failures.add(indexes[index]);
        else {
          failures.delete(indexes[index]);
          if (result.value) matches.add(batch[index].packageId);
        }
      });
      setState({ source: items, client: releaseContent, query, checked: retrying ? checked : limit, matches, failures, retryIndexes: retrying ? (current?.retryIndexes.slice(SEARCH_CONCURRENCY) ?? []) : [] });
    };
    void read();
    return () => controller.abort();
  }, [candidates, checked, current, items, limit, loading, query, releaseContent, retrying]);

  return {
    items: query ? items.filter((item) => publicPackageMatchesQuery(item, query) || current?.matches.has(item.packageId)) : items,
    loading,
    retrying,
    checked,
    total: candidates.length,
    failed: current?.failures.size ?? 0,
    remaining: candidates.length - checked,
    retry: () => { if (current && !loading) setState({ ...current, retryIndexes: [...current.failures] }); },
  };
}
