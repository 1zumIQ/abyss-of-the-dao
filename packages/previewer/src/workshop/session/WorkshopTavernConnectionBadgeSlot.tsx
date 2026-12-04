'use client';

import dynamic from 'next/dynamic';
import { useEffect } from 'react';

import {
  useEmbedMode,
} from '@daoyuan/workshop-client/shell/use-embed-mode';
import {
  startWorkshopTavernBridgeForDocument,
} from '@daoyuan/previewer/workshop/client/tavern-bridge-startup';

const LazyTavernConnectionStatusSubscriber = dynamic(
  () => import('./TavernConnectionStatusSubscriber').then(
    (module) => module.TavernConnectionStatusSubscriber,
  ),
  { ssr: false },
);

/**
 * App-composed Tavern session-control slot. Independent pages stop before the
 * bridge module. Tavern embeds start the document-lifetime bridge as soon as
 * the client resolves the surface: neither the session controls nor Local
 * Preview route hydration stand before its handshake, and a bridge that
 * cannot start tells the Tavern host why.
 */
export function WorkshopTavernConnectionBadgeSlot({ reportingAvailable }: { reportingAvailable: boolean }) {
  const surface = useEmbedMode();
  useEffect(() => {
    if (surface === 'embed') startWorkshopTavernBridgeForDocument(reportingAvailable);
  }, [reportingAvailable, surface]);
  return surface === 'embed'
    ? <LazyTavernConnectionStatusSubscriber reportingAvailable={reportingAvailable} />
    : null;
}
