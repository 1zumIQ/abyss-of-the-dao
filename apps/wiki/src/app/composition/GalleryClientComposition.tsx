'use client';

import { useMemo, type ReactNode } from 'react';
import { useAuth } from '@daoyuan/auth/wiki/client';
import {
  GalleryClientProvider,
  type GalleryClientDependencies,
} from '@daoyuan/catalog-gallery/client/gallery-client-context';
import { fortuneIndexPath } from '@daoyuan/catalog-data/domain/fortune-routes';
import { loreIndexPath } from '@daoyuan/content/lore/routes';
import { consumeShareModalPendingTarget } from '@daoyuan/catalog-modal/share-landing';

export function GalleryClientComposition({ children }: { children: ReactNode }) {
  const { openSettings } = useAuth();
  const dependencies = useMemo<GalleryClientDependencies>(() => ({
    openSettings,
    consumePendingModalTarget: consumeShareModalPendingTarget,
    resolveFortuneIndexPath: (version) => fortuneIndexPath(version) as import('next').Route,
    resolveLoreIndexPath: (version) => loreIndexPath(version) as import('next').Route,
  }), [openSettings]);

  return (
    <GalleryClientProvider dependencies={dependencies}>
      {children}
    </GalleryClientProvider>
  );
}
