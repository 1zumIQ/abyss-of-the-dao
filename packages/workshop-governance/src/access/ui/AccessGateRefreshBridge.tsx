'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

import { useWorkshopBrowserAuth } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';

export function AccessGateRefreshBridge() {
  const router = useRouter();
  const { facade } = useWorkshopBrowserAuth();
  const sessionKey = useRef(
    facade.getSnapshot().session?.sessionKey,
  );

  useEffect(() => facade.subscribeSessionChanges((session) => {
    const nextSessionKey = session?.sessionKey;
    if (sessionKey.current === nextSessionKey) return;
    sessionKey.current = nextSessionKey;
    router.refresh();
  }), [facade, router]);

  return null;
}
