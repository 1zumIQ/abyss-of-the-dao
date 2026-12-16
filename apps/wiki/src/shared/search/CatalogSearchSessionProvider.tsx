'use client';

import { createContext, useContext, type ReactNode } from 'react';

import type { CatalogSearchSession } from './search-session';
import type { CatalogSearchSource } from './search-source';

const CatalogSearchSessionContext = createContext<CatalogSearchSession | null>(null);
const CatalogSearchSessionRefreshContext = createContext<(() => void) | null>(null);

/**
 * Hands the search session the server pinned for this page to its search
 * hooks; null for a page whose Dataset publishes no search. `refresh` resolves
 * a new session when its resources are gone, for a session the page loaded
 * itself; a session the page rendered with comes again with a page refresh.
 */
export function CatalogSearchSessionProvider({
  session,
  refresh = null,
  children,
}: Readonly<{
  session: CatalogSearchSession | null;
  refresh?: (() => void) | null;
  children: ReactNode;
}>) {
  return (
    <CatalogSearchSessionContext.Provider value={session}>
      <CatalogSearchSessionRefreshContext.Provider value={refresh}>
        {children}
      </CatalogSearchSessionRefreshContext.Provider>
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

/** How the page resolves a new search session; null when a page refresh does. */
export function useCatalogSearchSessionRefresh(): (() => void) | null {
  return useContext(CatalogSearchSessionRefreshContext);
}
