'use client';

import { useSyncExternalStore } from 'react';

function subscribeToHydration(): () => void {
  return () => undefined;
}

/** False on the server and while the document hydrates, then true. */
export function useHydrated(): boolean {
  return useSyncExternalStore(subscribeToHydration, () => true, () => false);
}
