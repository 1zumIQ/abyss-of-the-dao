'use client';
import { useMemo, type ReactNode } from 'react';

import { WorkshopDataProvider } from '@daoyuan/workshop-client/data';

import { useWorkshopBrowserAuth } from './useWorkshopBrowserAuth';

let nextOpaqueScopeId = 0;

function createOpaqueScopeKey(_sessionAuthority: unknown): string {
  nextOpaqueScopeId += 1;
  return `workshop-data-scope-${nextOpaqueScopeId}`;
}

/**
 * This is the only client-data component that observes the auth lifecycle.
 * Private resource hooks remain credential-agnostic. A principal authority
 * change rotates their opaque SWR key space while leaving the private route
 * subtree mounted. Same-account session refreshes retain both the cache scope
 * and every local interaction state. Anonymous preview and bridge lifecycles
 * must stay outside.
 *
 * A null session also rotates into the first key on a cold load on purpose:
 * private reads send the browser cookie, so data read before the snapshot
 * resolved belongs to an unconfirmed principal and is not adopted.
 */
export function DataScopeBridge({
  children,
}: Readonly<{ children: ReactNode }>) {
  const { snapshot } = useWorkshopBrowserAuth();
  const scopeKey = useMemo(
    () => createOpaqueScopeKey(snapshot.session?.sessionKey),
    [snapshot.session?.sessionKey],
  );
  return (
    <WorkshopDataProvider scopeKey={scopeKey}>
      {children}
    </WorkshopDataProvider>
  );
}
