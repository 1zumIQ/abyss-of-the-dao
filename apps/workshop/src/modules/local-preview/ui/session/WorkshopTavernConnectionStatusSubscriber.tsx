'use client';

import { useSyncExternalStore } from 'react';

import {
  getBrowserWorkshopTavernBridgeClient,
} from '@/modules/local-preview/client/tavern-bridge';
import {
  WorkshopTavernConnectionBadge,
} from '@/modules/shell/ui/WorkshopTavernConnectionBadge';

/**
 * Observe an already activated Tavern bridge lifecycle.
 *
 * This leaf intentionally never calls `connect()`: mounting the status badge
 * cannot activate the bridge on public pages.
 */
export function WorkshopTavernConnectionStatusSubscriber() {
  const bridge = getBrowserWorkshopTavernBridgeClient();
  const state = useSyncExternalStore(
    bridge.subscribe,
    bridge.getSnapshot,
    bridge.getServerSnapshot,
  );
  return <WorkshopTavernConnectionBadge status={state.status} />;
}
