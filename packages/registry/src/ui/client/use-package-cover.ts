'use client';

import { useMemo } from 'react';

import type { PublicThumbnailV1 } from '@daoyuan/registry/domain/contracts';
import { useWorkshopConsumerRegistry } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';

export type PackageCoverState =
  | Readonly<{ status: 'pending' }>
  | Readonly<{ status: 'ready'; thumbnail: PublicThumbnailV1 | null }>;

export const PACKAGE_COVER_UNAVAILABLE: PackageCoverState = Object.freeze({
  status: 'ready',
  thumbnail: null,
});

/**
 * The cover the directory card shows for one package. A server-rendered page passes the one it read, so the image
 * is in its HTML. Once the signed Registry takes over, the same pinned Index supplies cover and release.
 */
export function usePackageCover(packageId: string, initialCover?: PublicThumbnailV1 | null): PackageCoverState {
  const { consumerRegistry, status } = useWorkshopConsumerRegistry();
  return useMemo(() => {
    if (initialCover !== undefined && (status === 'loading' || status === 'failed')) return { status: 'ready', thumbnail: initialCover };
    if (status === 'loading') return { status: 'pending' };
    // A Registry that cannot become ready never answers.
    if (status === 'failed') return PACKAGE_COVER_UNAVAILABLE;
    try {
      return { status: 'ready', thumbnail: consumerRegistry.packageCover(packageId) };
    } catch {
      // The session files its own read failures; the page falls back to the placeholder.
      return PACKAGE_COVER_UNAVAILABLE;
    }
  }, [consumerRegistry, initialCover, packageId, status]);
}
