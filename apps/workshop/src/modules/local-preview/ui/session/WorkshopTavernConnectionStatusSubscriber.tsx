'use client';

import { useEffect, useSyncExternalStore } from 'react';

import { useThemeMode } from '@daoyuan/ui/theme';

import {
  getBrowserWorkshopTavernBridgeClient,
} from '@/modules/local-preview/client/tavern-bridge';
import {
  WorkshopTavernSessionControls,
} from '@/modules/shell/ui';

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
  const { setMode: setThemeMode } = useThemeMode();
  const inheritedTheme = state.status === 'ready' ? state.theme : undefined;
  useEffect(() => {
    if (inheritedTheme) {
      setThemeMode(inheritedTheme);
    }
  }, [inheritedTheme, setThemeMode]);
  const dismissible = state.status === 'ready' || state.status === 'invalidated'
    ? state.dismissible
    : undefined;
  return (
    <WorkshopTavernSessionControls
      status={state.status}
      dismissible={dismissible}
      onDismiss={bridge.dismissModal}
    />
  );
}
