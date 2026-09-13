'use client';

import { useEffect, useMemo, useState } from 'react';
import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import { publicPackageMatchesQuery } from '@/modules/registry/domain/public-index-query';
import { useWorkshopConsumerRegistry } from '@/modules/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';

// Each explicit batch reads at most four documents (48 MiB at the existing per-document cap).
const SEARCH_BATCH_SIZE = 4;

export function useDirectoryEntrySearch<Item extends PublicPackageListItemV1>(items: readonly Item[], text: string | null, includeEntries = true) {
  const { releaseContent } = useWorkshopConsumerRegistry();
  const query = text?.trim() ?? '';
  const candidates = useMemo(() => includeEntries && query ? items.filter((item) => !publicPackageMatchesQuery(item, query)) : [], [includeEntries, items, query]);
  const [state, setState] = useState<{
    source: readonly Item[];
    client: typeof releaseContent;
    query: string;
    limit: number;
    checked: number;
    matches: Set<string>;
    failures: Set<number>;
    retrying: boolean;
  } | null>(null);
  const current = includeEntries && state?.source === items && state.query === query && state.client === releaseContent ? state : null;
  const limit = Math.min(current?.limit ?? SEARCH_BATCH_SIZE, candidates.length);
  const checked = current?.checked ?? 0;
  const loading = current?.retrying === true || checked < limit;

  useEffect(() => {
    if (!loading) return;
    const controller = new AbortController();
    const matches = new Set(current?.matches);
    const failures = new Set(current?.failures);
    const indexes = current?.retrying ? [...failures].slice(0, SEARCH_BATCH_SIZE)
      : Array.from({ length: limit - checked }, (_, index) => checked + index);
    const read = async () => {
      for (let offset = 0; offset < indexes.length; offset += 2) {
        const batchIndexes = indexes.slice(offset, offset + 2);
        const batch = batchIndexes.map((index) => candidates[index]);
        const results = await Promise.allSettled(batch.map((item) => Promise.resolve().then(() => releaseContent.matchesEntries(
          item.packageId, item.latestRelease.version, query, controller.signal,
        ))));
        if (controller.signal.aborted) return;
        results.forEach((result, index) => {
          if (result.status === 'rejected') failures.add(batchIndexes[index]);
          else {
            failures.delete(batchIndexes[index]);
            if (result.value) matches.add(batch[index].packageId);
          }
        });
      }
      setState({ source: items, client: releaseContent, query, limit, checked: current?.retrying ? checked : limit, matches, failures, retrying: false });
    };
    void read();
    return () => controller.abort();
  }, [candidates, checked, current, items, limit, loading, query, releaseContent]);

  return {
    items: query ? items.filter((item) => publicPackageMatchesQuery(item, query) || current?.matches.has(item.packageId)) : items,
    loading,
    checked,
    total: candidates.length,
    failed: current?.failures.size ?? 0,
    remaining: candidates.length - checked,
    continueSearch: () => {
      if (current && !loading) setState({ ...current, limit: current.limit + SEARCH_BATCH_SIZE });
    },
    retry: () => { if (current && !loading) setState({ ...current, retrying: true }); },
  };
}

export function DirectoryEntrySearchStatus({ search }: { search: ReturnType<typeof useDirectoryEntrySearch> }) {
  if (!search.loading && !search.remaining && !search.failed) return null;
  return <WorkshopNotice role="status" className={search.items.length === 0 ? 'c-directory-search-state' : undefined}
    title={search.loading ? '正在检索条目' : '条目检索进度'}
    action={!search.loading ? <>
      {search.remaining > 0 ? <button type="button" className="c-button c-button--outline c-button--sm" onClick={search.continueSearch}>继续检索条目</button> : null}
      {search.failed > 0 ? <button type="button" className="c-button c-button--ghost c-button--sm" onClick={search.retry}>重试条目检索</button> : null}
    </> : undefined}>
    已检查 {search.checked}/{search.total} 项作品的条目。作品标题、简介和作者的匹配结果已显示。
    {search.remaining > 0 ? '其余作品的条目尚未检查。' : null}
    {search.failed > 0 ? `${search.failed} 项作品的条目暂时无法读取。` : null}
  </WorkshopNotice>;
}
