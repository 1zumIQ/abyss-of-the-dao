'use client';

import { ApplauseCoreBoundary } from '@daoyuan/applause/client/core-boundary';
import { CharacterCardApplausePill } from '@daoyuan/applause/ui';
import { useWikiVisibility } from '@daoyuan/content/wiki-dataset/visibility';
import useSWRImmutable from 'swr/immutable';

import { GalleryClient, type GalleryClientProps } from './GalleryClient';
import type { BuiltinGalleryData } from './gallery';
import { WORLD_MAP_VISIBILITY_PATH } from './world-map-visibility-path';

/** Only a game version offers applause and, once the Wiki admits it, the atlas and place filter. */
export function VersionGalleryClient(props: GalleryClientProps & { initialData: BuiltinGalleryData }) {
  const visible = useWikiVisibility(WORLD_MAP_VISIBILITY_PATH);
  const { data: map, error: mapError } = useSWRImmutable<typeof import('./components/WorldMapFilter'), unknown>(
    visible ? 'gallery-world-map' : null,
    () => import('./components/WorldMapFilter'),
    // The Wiki's provider turns retries off; a place link cannot filter without this module.
    { shouldRetryOnError: true, errorRetryCount: 2, onError: (error) => globalThis.reportError(error) },
  );
  return (
    <ApplauseCoreBoundary>
      <GalleryClient {...props} CardApplause={CharacterCardApplausePill} map={map} mapFailed={map === undefined && mapError !== undefined} />
    </ApplauseCoreBoundary>
  );
}
