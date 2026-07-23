'use client';

import {
  createBrowserAuthFacade,
  type BrowserAuthFacade,
  type BrowserAuthSnapshot,
} from '@daoyuan/auth/browser';
import { normalizeAuthReturnTo } from '@daoyuan/auth/contracts';
import {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';

export function normalizeWorkshopReturnTo(value: string): string {
  const normalized = normalizeAuthReturnTo(value);
  if (!normalized) return '/workshop';
  const pathname = new URL(normalized, 'https://workshop.daoyuan.invalid').pathname;
  return pathname === '/workshop' || pathname.startsWith('/workshop/')
    ? normalized
    : '/workshop';
}

export function useWorkshopBrowserAuth(): Readonly<{
  facade: BrowserAuthFacade;
  snapshot: BrowserAuthSnapshot;
}> {
  const [facade] = useState<BrowserAuthFacade>(() => createBrowserAuthFacade({
    surface: 'workshop-top-level',
    adoptGrantedStorageAccessOnStart: false,
    embedCookieStrategy: 'probe-on-login',
  }));
  const subscribe = useCallback(
    (listener: () => void) => facade.subscribe(listener),
    [facade],
  );
  const getSnapshot = useCallback(() => facade.getSnapshot(), [facade]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    facade.setSurface(
      window.parent === window
        ? 'workshop-top-level'
        : 'workshop-tavern-iframe',
    );
    facade.start();
    return () => facade.stop();
  }, [facade]);

  return { facade, snapshot };
}
