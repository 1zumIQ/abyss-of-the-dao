'use client';

import dynamic from 'next/dynamic';

import {
  useEmbedMode,
} from '@daoyuan/workshop-client/shell/use-embed-mode';

const LazyTavernConnectionStatusSubscriber = dynamic(
  () => import('./TavernConnectionStatusSubscriber').then(
    (module) => module.TavernConnectionStatusSubscriber,
  ),
  { ssr: false },
);

/**
 * App-composed Tavern session-control slot. Independent pages stop before the
 * bridge module;
 * Tavern embeds load the document-lifetime listener as soon as the client
 * resolves the surface, independently of Local Preview route hydration.
 */
export function WorkshopTavernConnectionBadgeSlot({ reportingAvailable }: { reportingAvailable: boolean }) {
  const surface = useEmbedMode();
  return surface === 'embed'
    ? <LazyTavernConnectionStatusSubscriber reportingAvailable={reportingAvailable} />
    : null;
}
