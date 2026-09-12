'use client';

import { useEffect, useState } from 'react';
import { packageListQueryCodec, publisherPackageListQueryCodec } from '@/modules/registry/domain/contracts';
import type { WorkshopConsumerRegistryQueryV1 } from '@/modules/registry/client';
import { consumerDirectoryPageCodec, consumerPublisherPageCodec, type ConsumerDirectoryPageV1 } from '@/modules/registry/domain/public-index-query';
import { useWorkshopConsumerRegistry } from '@/modules/registry/ui/client/session/WorkshopConsumerRegistryContext';

/** The signed registry already lives in the browser. Walk its existing cursor API
 * to build one collection for virtual scrolling and whole-directory sorting. */
export function useDirectoryCollection(firstPage: ConsumerDirectoryPageV1 | null, query: Extract<WorkshopConsumerRegistryQueryV1, { kind: 'directory' | 'publisher' }>) {
  const { consumerRegistry, status, registrySnapshotSource } = useWorkshopConsumerRegistry();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    firstPage: ConsumerDirectoryPageV1;
    scope: string;
    items: ConsumerDirectoryPageV1['items'];
    failed: boolean;
  } | null>(null);
  const scope = JSON.stringify(query);

  useEffect(() => {
    if (!firstPage?.nextCursor || status !== 'ready') return;
    let cancelled = false;
    const read = async () => {
      let cursor: string | null = firstPage.nextCursor;
      const seen = new Set<string>();
      const items = new Map(firstPage.items.map((item) => [item.packageId, item]));
      while (cursor) {
        if (seen.has(cursor)) throw new Error('Directory cursor did not advance');
        seen.add(cursor);
        const page = await consumerRegistry.query(query.kind === 'directory'
          ? { ...query, query: packageListQueryCodec.encode({ ...query.query.data, cursor }) }
          : { ...query, query: publisherPackageListQueryCodec.encode({ ...query.query.data, cursor }) });
        if (cancelled) return;
        if (page.kind !== query.kind) throw new Error('Directory continuation unavailable');
        const next = page.kind === 'directory' ? consumerDirectoryPageCodec.decode(page.projection).data
          : page.kind === 'publisher' ? consumerPublisherPageCodec.decode(page.projection).data.packages : null;
        if (next === null) throw new Error('Directory continuation unavailable');
        for (const item of next.items) items.set(item.packageId, item);
        cursor = next.nextCursor;
      }
      if (!cancelled) setResult({ firstPage, scope, items: [...items.values()], failed: false });
    };
    void read().catch(() => {
      if (!cancelled) setResult({ firstPage, scope, items: firstPage.items, failed: true });
    });
    return () => { cancelled = true; };
  }, [attempt, consumerRegistry, firstPage, query, registrySnapshotSource, scope, status]);

  const current = result?.firstPage === firstPage && result.scope === scope ? result : null;
  return {
    items: current?.items ?? firstPage?.items ?? [],
    loading: Boolean(firstPage?.nextCursor && !current),
    failed: current?.failed ?? false,
    retry: () => { setResult(null); setAttempt((value) => value + 1); },
  };
}
