'use client';

import { useMemo, useSyncExternalStore } from 'react';

import {
  getBrowserWorkshopTavernBridgeClient,
  type WorkshopTavernBridgeState,
} from './tavern-bridge';

export type WorkshopRuntimeSurface = 'embed' | 'independent';

export type WorkshopRuntimeEnvironment = Readonly<{
  surface: WorkshopRuntimeSurface;
  tavern: WorkshopTavernBridgeState;
}>;

const UNAVAILABLE_TAVERN_STATE: WorkshopTavernBridgeState =
  Object.freeze({ status: 'unavailable' });
const SERVER_ENVIRONMENT: WorkshopRuntimeEnvironment = Object.freeze({
  surface: 'independent',
  tavern: UNAVAILABLE_TAVERN_STATE,
});
const noOpSubscribe = (): (() => void) => () => undefined;
const getClientWorkshopRuntimeSurface = (): WorkshopRuntimeSurface => (
  resolveWorkshopRuntimeSurface(
    typeof window === 'undefined' ? undefined : window,
  )
);
const getServerWorkshopRuntimeSurface = (): WorkshopRuntimeSurface => (
  SERVER_ENVIRONMENT.surface
);

export function resolveWorkshopRuntimeSurface(
  source: Pick<Window, 'parent'> | undefined,
): WorkshopRuntimeSurface {
  return source !== undefined && source.parent !== source
    ? 'embed'
    : 'independent';
}

/**
 * One normalized runtime-state boundary for both frame placement and Tavern
 * connectivity. An independent page can never advertise a Tavern connection.
 */
export function resolveWorkshopRuntimeEnvironment(input: Readonly<{
  source: Pick<Window, 'parent'> | undefined;
  tavern: WorkshopTavernBridgeState;
}>): WorkshopRuntimeEnvironment {
  const surface = resolveWorkshopRuntimeSurface(input.source);
  return Object.freeze({
    surface,
    tavern: surface === 'embed' ? input.tavern : UNAVAILABLE_TAVERN_STATE,
  });
}

export function getWorkshopRuntimeEnvironment(): WorkshopRuntimeEnvironment {
  if (typeof window === 'undefined') return SERVER_ENVIRONMENT;
  return resolveWorkshopRuntimeEnvironment({
    source: window,
    tavern: getBrowserWorkshopTavernBridgeClient().getSnapshot(),
  });
}

export function getServerWorkshopRuntimeEnvironment(): WorkshopRuntimeEnvironment {
  return SERVER_ENVIRONMENT;
}

export function useWorkshopRuntimeEnvironment(): WorkshopRuntimeEnvironment {
  const bridge = getBrowserWorkshopTavernBridgeClient();
  const surface = useSyncExternalStore(
    noOpSubscribe,
    getClientWorkshopRuntimeSurface,
    getServerWorkshopRuntimeSurface,
  );
  const tavern = useSyncExternalStore(
    bridge.subscribe,
    bridge.getSnapshot,
    bridge.getServerSnapshot,
  );
  return useMemo(() => Object.freeze({
    surface,
    tavern: surface === 'embed' ? tavern : UNAVAILABLE_TAVERN_STATE,
  }), [surface, tavern]);
}
