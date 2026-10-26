'use client';

import { useMemo, type ReactNode } from 'react';
import { useAuth } from '@daoyuan/auth/wiki/client';
import { GalleryClientProvider, type GalleryClientDependencies } from '@/features/gallery/gallery-client-context';
import { fortuneIndexPath } from '@/shared/catalog/fortune-routes';
import { loreIndexPath } from '@daoyuan/content/lore/routes';
import { consumeShareModalPendingTarget } from '@/features/modal/share-landing/share-modal-handoff';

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
