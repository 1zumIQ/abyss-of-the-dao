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
 * Until the browser confirms its first session answer, the key the server read
 * from the same cookie stands in, so reads sent at hydration belong to a known
 * principal and are adopted when that session is confirmed. The key only decides
 * when the scope rotates: it enters no cache key and authorizes nothing.
 */
export function DataScopeBridge({
  children,
  initialSessionKey,
}: Readonly<{ children: ReactNode; initialSessionKey: string | null }>) {
  const { snapshot } = useWorkshopBrowserAuth();
  const sessionAuthority = snapshot.sessionRevision === 0
    ? initialSessionKey
    : snapshot.session?.sessionKey ?? null;
  const scopeKey = useMemo(
    () => createOpaqueScopeKey(sessionAuthority),
    [sessionAuthority],
  );
  return (
    <WorkshopDataProvider scopeKey={scopeKey}>
      {children}
    </WorkshopDataProvider>
  );
}
