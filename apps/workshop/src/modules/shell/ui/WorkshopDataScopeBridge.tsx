'use client';

import { useMemo, type ReactNode } from 'react';

import { WorkshopDataProvider } from '@/modules/client-data';

import { useWorkshopBrowserAuth } from './useWorkshopBrowserAuth';

let nextOpaqueScopeId = 0;

function createOpaqueScopeKey(_sessionRevision: unknown): string {
  nextOpaqueScopeId += 1;
  return `workshop-data-scope-${nextOpaqueScopeId}`;
}

/**
 * This is the only client-data component that observes the auth lifecycle.
 * Resource hooks remain credential-agnostic; a session application replaces
 * the complete in-memory SWR cache by remounting its provider.
 */
export function WorkshopDataScopeBridge({
  children,
}: Readonly<{ children: ReactNode }>) {
  const { snapshot } = useWorkshopBrowserAuth();
  const scopeKey = useMemo(
    () => createOpaqueScopeKey(snapshot.sessionRevision),
    [snapshot.sessionRevision],
  );
  return (
    <WorkshopDataProvider key={scopeKey}>
      {children}
    </WorkshopDataProvider>
  );
}
