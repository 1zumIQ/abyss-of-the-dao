'use client';

import { useEffect, useSyncExternalStore } from 'react';

import {
  getBrowserWorkshopTavernBridgeClient,
} from '@/modules/local-preview/client/tavern-bridge';
import {
  WorkshopTavernConnectionBadge,
} from '@/modules/shell/ui/WorkshopTavernConnectionBadge';

/**
 * The app shell renders this leaf only for an embed document, so it owns the
 * earliest route-independent bridge lease. The client itself deduplicates its
 * window listeners when Local Preview later takes another feature lease.
 */
export function WorkshopTavernConnectionStatusSubscriber() {
  const bridge = getBrowserWorkshopTavernBridgeClient();
  useEffect(() => bridge.connect(), [bridge]);
  const state = useSyncExternalStore(
    bridge.subscribe,
    bridge.getSnapshot,
    bridge.getServerSnapshot,
  );
  return <WorkshopTavernConnectionBadge status={state.status} />;
}
