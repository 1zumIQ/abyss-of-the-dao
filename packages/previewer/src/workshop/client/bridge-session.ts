'use client';

import type { WorkshopTavernBridgeState } from './tavern-bridge';

/** The host connection a prepared change was decided in; the host drops its handles with it. */
export type WorkshopTavernBridgeSession = Readonly<{
  releaseId: string;
  generation: number;
}>;

/** Whether the bridge is still connected to the host release and generation of `session`. */
export function isSameBridgeSession(
  state: WorkshopTavernBridgeState,
  session: WorkshopTavernBridgeSession,
): boolean {
  return state.status === 'ready'
    && state.releaseId === session.releaseId
    && state.generation === session.generation;
}
