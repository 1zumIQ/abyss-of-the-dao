'use client';

import dynamic from 'next/dynamic';

import {
  useWorkshopEmbedMode,
} from '@/modules/shell/ui/useWorkshopEmbedMode';

const LazyWorkshopTavernConnectionStatusSubscriber = dynamic(
  () => import('./WorkshopTavernConnectionStatusSubscriber').then(
    (module) => module.WorkshopTavernConnectionStatusSubscriber,
  ),
  { ssr: false },
);

/**
 * App-composed Tavern session-control slot. Independent pages stop before the
 * bridge module;
 * Tavern embeds load the document-lifetime listener as soon as the client
 * resolves the surface, independently of Local Preview route hydration.
 */
export function WorkshopTavernConnectionBadgeSlot() {
  const surface = useWorkshopEmbedMode();
  return surface === 'embed'
    ? <LazyWorkshopTavernConnectionStatusSubscriber />
    : null;
}
