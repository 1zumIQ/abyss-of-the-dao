'use client';

import * as Effect from 'effect/Effect';
import { useState } from 'react';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { packageListQueryCodec, publisherPackageListQueryCodec } from '@daoyuan/registry/domain/contracts';
import type { WorkshopConsumerRegistryClient, WorkshopConsumerRegistryQueryV1 } from '@daoyuan/registry/client';
import type { ConsumerDirectoryPageV1 } from '@daoyuan/registry/domain/public-index-query';
import { useWorkshopConsumerRegistry } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import {
  reportUnfiledWorkshopClientFailure,
  workshopClientFailureDetails,
} from '@daoyuan/workshop-observability/browser-reporter';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';
import { portStep } from '@daoyuan/effect-kit/ports';


/**
 * Remember successful collection reads by snapshot source, starting cursor, and query scope in a registry-
 * session WeakMap. Replaced sessions release their cache; retries run again, and leaving ready invalidates it.
 * Include the cursor because an ISR shell can have a different initial page from its pinned snapshot. Retention
 * limits bound cached ranges rather than collection coverage; evicted ranges can be read again.
 */
const MAX_COMPLETED_COLLECTIONS = 16;
const COLLECTION_REPORT = { subsystem: 'registry', operation: 'collect_directory' } as const;

/** The Registry answered a continuation in a way that cannot finish the walk. */
class DirectoryContinuationError extends Error {
  readonly _tag = 'DirectoryContinuationError' as const;

  constructor(readonly reason: 'cursor-repeated' | 'page-missing', options?: ErrorOptions) {
    super('Directory continuation cannot be read', options);
    this.name = 'DirectoryContinuationError';
  }
}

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
    failure: WorkshopFailureDetailsData | null;
  } | null>(null);
  const scope = JSON.stringify(query);
  const cacheKey = `${String(registrySnapshotSource)}:${firstPage?.nextCursor ?? ''}:${scope}`;

  // A newer scope, snapshot or retry interrupts the cursor walk, so only the current one settles.
  useScopedEffect(() => {
    // Leaving a ready snapshot session on expiry or retry invalidates completed collection reads.
    if (status !== 'ready') {
      completedCollections.get(consumerRegistry)?.clear();
      return undefined;
    }
    if (!firstPage?.nextCursor || completedCollections.get(consumerRegistry)?.has(cacheKey)) return undefined;
    const first = firstPage;
    const items = new Map(first.items.map((item) => [item.packageId, item]));
    const walk = Effect.gen(function* (): Effect.fn.Return<void, unknown> {
      let cursor: string | null = first.nextCursor;
      const seen = new Set<string>();
      while (cursor) {
        if (seen.has(cursor)) return yield* Effect.fail(new DirectoryContinuationError('cursor-repeated'));
        seen.add(cursor);
        const pageCursor: string = cursor;
        const page = yield* portStep(() => consumerRegistry.query(query.kind === 'directory'
          ? { ...query, query: packageListQueryCodec.encode({ ...query.query.data, cursor: pageCursor }) }
          : { ...query, query: publisherPackageListQueryCodec.encode({ ...query.query.data, cursor: pageCursor }) }));
        const next = page.kind !== query.kind ? null
          : page.kind === 'directory' ? page.projection
            : page.kind === 'publisher' ? page.projection.packages : null;
        if (next === null) return yield* Effect.fail(new DirectoryContinuationError('page-missing'));
        for (const item of next.items) items.set(item.packageId, item);
        cursor = next.nextCursor;
      }
    });
    return walk.pipe(
      failWithRecordedDefects,
      Effect.matchEffect({
        onSuccess: () => Effect.sync(() => {
          const collected = [...items.values()];
          rememberCompletedCollection(consumerRegistry, cacheKey, collected);
          setResult({ firstPage: first, scope, items: collected, failure: null });
        }),
        // A walk that cannot finish keeps the pages it read and offers a retry.
        // The session files its own query failures; any other is reported here.
        onFailure: (error) => Effect.sync(() => {
          reportUnfiledWorkshopClientFailure(error, COLLECTION_REPORT);
          setResult({
            firstPage: first, scope, items: [...items.values()],
            failure: workshopClientFailureDetails(error, COLLECTION_REPORT),
          });
        }),
      }),
    );
  }, [attempt, cacheKey, consumerRegistry, firstPage, query, scope, status]);

  const current = result?.firstPage === firstPage && result.scope === scope ? result : null;
  // Read the cache only for ready snapshots; never present an old collection as complete during replacement.
  const cached = status === 'ready'
    ? completedCollections.get(consumerRegistry)?.get(cacheKey) ?? null
    : null;
  const complete = !firstPage?.nextCursor || cached !== null || current?.failure === null;
  // A failed or expired Registry cannot finish the cursor walk. Keep the first
  // page readable while the Registry status handles recovery or refresh.
  const unavailable = !complete && (status === 'failed' || status === 'expired');
  return {
    items: current?.items ?? cached ?? firstPage?.items ?? [],
    loading: !complete && !current && !unavailable,
    /** Why the rest could not be read, beside the items that were. */
    failure: unavailable ? null : current?.failure ?? null,
    unavailable,
    retry: () => { setResult(null); setAttempt((value) => value + 1); },
  };
}
