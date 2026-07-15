'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { VersionKey } from '@/modules/catalog/versioning';

type GalleryIndexPathResolver = (version: VersionKey) => import('next').Route;

export type GalleryClientDependencies = {
  openSettings: () => void;
  consumePendingModalTarget: () => string | undefined;
  resolveFortuneIndexPath: GalleryIndexPathResolver;
  resolveLoreIndexPath: GalleryIndexPathResolver;
};

function missingRouteResolver(): never {
  throw new Error('GalleryClientProvider must configure Gallery index route resolvers.');
}

const unconfiguredDependencies: GalleryClientDependencies = {
  openSettings() {
    return undefined;
  },
  consumePendingModalTarget() {
    return undefined;
  },
  resolveFortuneIndexPath: missingRouteResolver,
  resolveLoreIndexPath: missingRouteResolver,
};

const GalleryClientContext = createContext<GalleryClientDependencies>(unconfiguredDependencies);

export function GalleryClientProvider({
  children,
  dependencies,
}: {
  children: ReactNode;
  dependencies: GalleryClientDependencies;
}) {
  return (
    <GalleryClientContext.Provider value={dependencies}>
      {children}
    </GalleryClientContext.Provider>
  );
}

export function useGalleryClient(): GalleryClientDependencies {
  return useContext(GalleryClientContext);
}
