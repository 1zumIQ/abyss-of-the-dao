'use client';

import { useEffect, useState } from 'react';

import {
  MAX_PACKAGE_LIST_PAGE_SIZE,
  MAX_REGISTRY_SEARCH_QUERY_CHARS,
  packageListQueryCodec,
  type PublicThumbnailV1,
} from '@/modules/registry/domain/contracts';
import { consumerDirectoryPageCodec } from '@/modules/registry/domain/public-index-query';

import { useWorkshopConsumerRegistry } from '@/modules/registry/ui/client/session/WorkshopConsumerRegistryContext';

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

  useEffect(() => {
    // A session that drops out of ready and returns (retry, freshness refresh) keeps the answer it already has.
    if (status !== 'ready' || result?.packageId === packageId) return undefined;
    let cancelled = false;
    void consumerRegistry.query({
      kind: 'directory',
      query: packageListQueryCodec.encode({
        query: packageId.slice(0, MAX_REGISTRY_SEARCH_QUERY_CHARS),
        type: 'all',
        tag: null,
        cursor: null,
        limit: MAX_PACKAGE_LIST_PAGE_SIZE,
      }),
    }).then(
      (page) => {
        if (cancelled) return;
        const items = page.kind === 'directory'
          ? consumerDirectoryPageCodec.decode(page.projection).data.items
          : [];
        setResult({
          packageId,
          thumbnail: items.find((item) => item.packageId === packageId)?.thumbnail ?? null,
        });
      },
      () => {
        if (!cancelled) setResult({ packageId, thumbnail: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [consumerRegistry, packageId, result, status]);

  if (result?.packageId === packageId) return { status: 'ready', thumbnail: result.thumbnail };
  // A Registry that cannot become ready never answers; fall back to the placeholder cover.
  if (status === 'failed' || status === 'expired') return PACKAGE_COVER_UNAVAILABLE;
  return { status: 'pending' };
}
