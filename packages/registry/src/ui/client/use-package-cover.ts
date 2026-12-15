'use client';

import * as Effect from 'effect/Effect';
import { useState } from 'react';

import { useScopedEffect } from '@daoyuan/effect-kit/react';

import {
  MAX_PACKAGE_LIST_PAGE_SIZE,
  packageListQueryCodec,
  type PublicThumbnailV1,
} from '@daoyuan/registry/domain/contracts';
import { MAX_REGISTRY_SEARCH_QUERY_CHARS } from '@daoyuan/registry/domain/search-limits';
import { consumerDirectoryPageCodec } from '@daoyuan/registry/domain/public-index-query';

import { useWorkshopConsumerRegistry } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';

import { portCall } from './effect-port';

export type PackageCoverState =
  | Readonly<{ status: 'pending' }>
  | Readonly<{ status: 'ready'; thumbnail: PublicThumbnailV1 | null }>;

export const PACKAGE_COVER_UNAVAILABLE: PackageCoverState = Object.freeze({
  status: 'ready',
  thumbnail: null,
});

type CoverResult = Readonly<{ packageId: string; thumbnail: PublicThumbnailV1 | null }>;

/**
 * Read the cover the directory card shows for one package. Package and release projections carry no thumbnail,
 * so the browser looks the package up in its signed Registry index with the directory's own package-ID search.
 */
export function usePackageCover(packageId: string): PackageCoverState {
  const { consumerRegistry, status } = useWorkshopConsumerRegistry();
  const [result, setResult] = useState<CoverResult | null>(null);

  useScopedEffect(() => {
    // A session that drops out of ready and returns (retry, freshness refresh) keeps the answer it already has.
    if (status !== 'ready' || result?.packageId === packageId) return undefined;
    return portCall(() => consumerRegistry.query({
      kind: 'directory',
      query: packageListQueryCodec.encode({
        query: packageId.slice(0, MAX_REGISTRY_SEARCH_QUERY_CHARS),
        type: 'all',
        tag: null,
        cursor: null,
        limit: MAX_PACKAGE_LIST_PAGE_SIZE,
      }),
    })).pipe(
      Effect.map((page) => {
        const items = page.kind === 'directory'
          ? consumerDirectoryPageCodec.decode(page.projection).data.items
          : [];
        return items.find((item) => item.packageId === packageId)?.thumbnail ?? null;
      }),
      // A cover the Registry cannot answer falls back to the placeholder.
      Effect.orElseSucceed(() => null),
      Effect.flatMap((thumbnail) => Effect.sync(() => setResult({ packageId, thumbnail }))),
    );
  }, [consumerRegistry, packageId, result, status]);

  if (result?.packageId === packageId) return { status: 'ready', thumbnail: result.thumbnail };
  // A Registry that cannot become ready never answers; fall back to the placeholder cover.
  if (status === 'failed' || status === 'expired') return PACKAGE_COVER_UNAVAILABLE;
  return { status: 'pending' };
}
