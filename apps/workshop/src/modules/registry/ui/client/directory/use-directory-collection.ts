'use client';

import { useEffect, useState } from 'react';
import { packageListQueryCodec, publisherPackageListQueryCodec } from '@/modules/registry/domain/contracts';
import type { WorkshopConsumerRegistryClient, WorkshopConsumerRegistryQueryV1 } from '@/modules/registry/client';
import { consumerDirectoryPageCodec, consumerPublisherPageCodec, type ConsumerDirectoryPageV1 } from '@/modules/registry/domain/public-index-query';
import { useWorkshopConsumerRegistry } from '@/modules/registry/ui/client/session/WorkshopConsumerRegistryContext';

/**
 * Remember successful collection reads by snapshot source, starting cursor, and query scope in a registry-
 * session WeakMap. Replaced sessions release their cache; retries run again, and leaving ready invalidates it.
 * Include the cursor because an ISR shell can have a different initial page from its pinned snapshot. Retention
 * limits bound cached ranges rather than collection coverage; evicted ranges can be read again.
 */
const MAX_COMPLETED_COLLECTIONS = 16;

const completedCollections = new WeakMap<
  WorkshopConsumerRegistryClient,
  Map<string, ConsumerDirectoryPageV1['items']>
>();

function completedCollectionsFor(
  client: WorkshopConsumerRegistryClient,
): Map<string, ConsumerDirectoryPageV1['items']> {
  const existing = completedCollections.get(client);
  if (existing) return existing;
  const created = new Map<string, ConsumerDirectoryPageV1['items']>();
  completedCollections.set(client, created);
  return created;
}

function rememberCompletedCollection(
  client: WorkshopConsumerRegistryClient,
  key: string,
  items: ConsumerDirectoryPageV1['items'],
): void {
  const entries = completedCollectionsFor(client);
  if (!entries.has(key) && entries.size >= MAX_COMPLETED_COLLECTIONS) {
    const oldest = entries.keys().next();
    if (!oldest.done) entries.delete(oldest.value);
  }
  entries.set(key, items);
}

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
  const cacheKey = `${String(registrySnapshotSource)}:${firstPage?.nextCursor ?? ''}:${scope}`;

  useEffect(() => {
    // Leaving a ready snapshot session on expiry or retry invalidates completed collection reads.
    if (status !== 'ready') {
      completedCollections.get(consumerRegistry)?.clear();
      return;
    }
    if (!firstPage?.nextCursor || completedCollections.get(consumerRegistry)?.has(cacheKey)) return;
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
      if (!cancelled) {
        const collected = [...items.values()];
        rememberCompletedCollection(consumerRegistry, cacheKey, collected);
        setResult({ firstPage, scope, items: collected, failed: false });
      }
    };
    void read().catch(() => {
      if (!cancelled) setResult({ firstPage, scope, items: firstPage.items, failed: true });
    });
    return () => { cancelled = true; };
  }, [attempt, cacheKey, consumerRegistry, firstPage, query, scope, status]);

  const current = result?.firstPage === firstPage && result.scope === scope ? result : null;
  // Read the cache only for ready snapshots; never present an old collection as complete during replacement.
  const cached = status === 'ready'
    ? completedCollections.get(consumerRegistry)?.get(cacheKey) ?? null
    : null;
  const complete = !firstPage?.nextCursor || cached !== null || current?.failed === false;
  // A failed or expired Registry cannot finish the cursor walk. Keep the first
  // page readable while the Registry status handles recovery or refresh.
  const unavailable = !complete && (status === 'failed' || status === 'expired');
  return {
    items: current?.items ?? cached ?? firstPage?.items ?? [],
    loading: !complete && !current && !unavailable,
    failed: !unavailable && (current?.failed ?? false),
    unavailable,
    retry: () => { setResult(null); setAttempt((value) => value + 1); },
  };
}
