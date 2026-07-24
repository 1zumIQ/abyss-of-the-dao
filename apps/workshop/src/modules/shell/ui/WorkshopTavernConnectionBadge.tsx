'use client';

import { Badge } from '@daoyuan/ui/badge';
import { useSyncExternalStore } from 'react';

import {
  getBrowserWorkshopTavernBridgeClient,
  type WorkshopTavernBridgeState,
} from '@/modules/local-preview/client';

export type WorkshopTavernConnectionStatus =
  WorkshopTavernBridgeState['status'];

export type WorkshopTavernConnectionLabel = Readonly<{
  label: string;
  variant: 'secondary' | 'outline' | 'destructive';
}>;

/**
 * Map Tavern-bridge state to a concise, user-safe connection label.
 *
 * `unavailable` is the only status that signals an independent Workshop
 * deployment — in that case the consumer page owns its own header chrome and
 * there is no Tavern peer to advertise, so the badge is simply not rendered.
 */
export function workshopTavernConnectionLabel(
  status: WorkshopTavernConnectionStatus,
): WorkshopTavernConnectionLabel | null {
  switch (status) {
    case 'connecting':
      return { label: '连接 Tavern 中', variant: 'outline' };
    case 'ready':
      return { label: 'Tavern 已连接', variant: 'secondary' };
    case 'invalidated':
      return { label: 'Tavern 已失效', variant: 'destructive' };
    default:
      return null;
  }
}

/**
 * Connection status badge shown inside the global Workshop header.
 *
 * Reads the live Tavern-bridge snapshot so it reflects the same connection
 * lifecycle that drives the local-preview page. The badge is hidden on the
 * independent Workshop deployment (where there is no Tavern parent to talk
 * to) — the parent-iframe detection lives in the tavern-bridge client itself,
 * so this component stays a thin projection of its state.
 */
export function WorkshopTavernConnectionBadge() {
  const bridge = getBrowserWorkshopTavernBridgeClient();
  const state = useSyncExternalStore(
    bridge.subscribe,
    bridge.getSnapshot,
    bridge.getServerSnapshot,
  );
  const summary = workshopTavernConnectionLabel(state.status);
  if (!summary) return null;
  return (
    <Badge
      className="c-workshop-header__connection"
      data-state={state.status}
      variant={summary.variant}
    >
      {summary.label}
    </Badge>
  );
}