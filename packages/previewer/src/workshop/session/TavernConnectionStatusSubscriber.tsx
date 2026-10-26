'use client';

import { useEffect, useEffectEvent, useSyncExternalStore } from 'react';

import { useThemeMode } from '@daoyuan/ui/theme';

import {
  getBrowserWorkshopTavernBridgeClient,
} from '@daoyuan/previewer/workshop/client/tavern-bridge';
import { TavernSessionControls } from '@daoyuan/workshop-client/shell/TavernSessionControls';

/**
 * The app shell renders this leaf only for an embed document, so it owns the
 * earliest route-independent bridge lease. The client itself deduplicates its
 * window listeners when Local Preview later takes another feature lease.
 */
export function TavernConnectionStatusSubscriber({ reportingAvailable }: { reportingAvailable: boolean }) {
  const bridge = getBrowserWorkshopTavernBridgeClient(reportingAvailable);
  useEffect(() => bridge.connect(), [bridge]);
  const state = useSyncExternalStore(
    bridge.subscribe,
    bridge.getSnapshot,
    bridge.getServerSnapshot,
  );
  const { setMode: setThemeMode } = useThemeMode();
  const inheritedTheme = state.status === 'ready' ? state.theme : undefined;
  const applyInheritedTheme = useEffectEvent(setThemeMode);
  useEffect(() => {
    if (inheritedTheme) {
      applyInheritedTheme(inheritedTheme);
    }
  }, [inheritedTheme]);
  const dismissible = state.status === 'ready' || state.status === 'invalidated'
    ? state.dismissible
    : undefined;
  return (
    <TavernSessionControls
      status={state.status}
      dismissible={dismissible}
      onDismiss={bridge.dismissModal}
    />
  );
}
