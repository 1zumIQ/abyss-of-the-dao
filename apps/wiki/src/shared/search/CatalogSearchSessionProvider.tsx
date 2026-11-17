'use client';

import { createContext, useContext, type ReactNode } from 'react';

import type { CatalogSearchSession } from './search-session';
import type { CatalogSearchSource } from './search-source';

const CatalogSearchSessionContext = createContext<CatalogSearchSession | null>(null);

/**
 * Hands the search session the server pinned for this page to its search
 * hooks; null for a page whose Dataset publishes no search.
 */
export function CatalogSearchSessionProvider({
  session,
  children,
}: Readonly<{
  session: CatalogSearchSession | null;
  children: ReactNode;
}>) {
  return (
    <CatalogSearchSessionContext.Provider value={session}>
      {children}
    </CatalogSearchSessionContext.Provider>
  );
}

/**
 * The page's search session for a source; null outside a provider or for
 * another source. A refreshed page supplies a new session object.
 */
export function useCatalogSearchSession(source: CatalogSearchSource): CatalogSearchSession | null {
  const session = useContext(CatalogSearchSessionContext);
  return session?.sourceVersion === source ? session : null;
}
