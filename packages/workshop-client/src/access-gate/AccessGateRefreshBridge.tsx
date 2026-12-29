'use client';

import { isBrowserAuthLoginPending } from '@daoyuan/auth/browser';
import { useWorkshopBrowserAuth } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

export function AccessGateRefreshBridge() {
  const router = useRouter();
  const { facade } = useWorkshopBrowserAuth();
  const previous = useRef(facade.getSnapshot());

  useEffect(() => facade.subscribe(() => {
    const next = facade.getSnapshot();
    // Storage Access can publish a Cookie twice before sign-in finishes. Wait for its final
    // confirmation, but always withdraw a lost session immediately.
    if (next.session && isBrowserAuthLoginPending(next.flow)) return;
    const last = previous.current;
    previous.current = next;
    const confirmed = next.session && next.flow.phase === 'authenticated'
      && last.flow !== next.flow && last.sessionRevision !== next.sessionRevision;
    if (confirmed || last.session?.sessionKey !== next.session?.sessionKey) router.refresh();
  }), [facade, router]);

  return null;
}
