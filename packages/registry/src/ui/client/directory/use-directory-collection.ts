'use client';

import { useMemo, useState } from 'react';

import type {
  ConsumerCollectionScope,
  ConsumerDirectoryItemV1,
  ConsumerDirectoryPageV1,
} from '@daoyuan/registry/domain/public-index-query';
import { useWorkshopConsumerRegistry } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { workshopClientFailureDetails } from '@daoyuan/workshop-observability/browser-reporter';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';

const COLLECTION_REPORT = { subsystem: 'registry', operation: 'collect_directory' } as const;

type CollectionRead = Readonly<{
  scope: ConsumerCollectionScope;
  /** Null when the read failed. */
  items: readonly ConsumerDirectoryItemV1[] | null;
  failure: WorkshopFailureDetailsData | null;
}>;

/**
 * The whole scope a first page starts, for virtual scrolling and
 * whole-directory sorting. A ready session holds the signed Index in memory, so
 * the page reads it while rendering and a remount shows it at once. The result
 * replaces the first page: a prerendered one can list packages the pinned Index
 * does not. `scope` must be stable across renders.
 */
export function useDirectoryCollection(firstPage: ConsumerDirectoryPageV1 | null, scope: ConsumerCollectionScope) {
  const { consumerRegistry, status } = useWorkshopConsumerRegistry();
  const [attempt, setAttempt] = useState(0);
  const partial = Boolean(firstPage?.nextCursor);
  const read = useMemo((): CollectionRead | null => {
    if (!partial || status !== 'ready') return null;
    try {
      return { scope, items: consumerRegistry.collection(scope), failure: null };
    } catch (error) {
      return { scope, items: null, failure: workshopClientFailureDetails(error, COLLECTION_REPORT) };
    }
    // `attempt` reads again after a failure.
  }, [attempt, consumerRegistry, partial, scope, status]);
  // A list that was complete stays so when its snapshot expires under the reader.
  const [complete, setComplete] = useState<CollectionRead | null>(null);
  if (read?.items && read !== complete) setComplete(read);
  const items = read?.items
    ?? (partial && status === 'expired' && complete?.scope === scope ? complete.items : null);

  return {
    items: items ?? firstPage?.items ?? [],
    loading: partial && status === 'loading',
    /** Why the rest could not be read, beside the first page. */
    failure: read?.failure ?? null,
    /** The Registry status owns the recovery: a failed or expired one cannot list the rest. */
    unavailable: partial && items === null && (status === 'failed' || status === 'expired'),
    retry: () => setAttempt((value) => value + 1),
  };
}
