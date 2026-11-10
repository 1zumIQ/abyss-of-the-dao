'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { ConcreteVersionKey } from '@daoyuan/content/versioning';

import type { CatalogSearchSession } from './search-session';

const CatalogSearchSessionContext = createContext<CatalogSearchSession | null>(null);

/** Hands the search session the server pinned for this page to its search hooks. */
export function CatalogSearchSessionProvider({
  session,
  children,
}: Readonly<{
  session: CatalogSearchSession;
  children: ReactNode;
}>) {
  return (
    <CatalogSearchSessionContext.Provider value={session}>
      {children}
    </CatalogSearchSessionContext.Provider>
  );
}

/**
 * The page's search session for a version; null outside a provider or for
 * another version. A refreshed page supplies a new session object.
 */
export function useCatalogSearchSession(version: ConcreteVersionKey): CatalogSearchSession | null {
  const session = useContext(CatalogSearchSessionContext);
  return session?.sourceVersion === version ? session : null;
}
