import { Suspense } from 'react';
import type { Metadata } from 'next';
import { WorkshopGallery } from '@/app/composition/WorkshopGallery';
import {
  workshopListRouteMetadata,
  type WorkshopListRouteParams,
} from '@/app/composition/workshop-list-route';
import { GalleryLoadingState } from '@/features/gallery/components/GalleryLoadingState';
import { wikiWorkshopDatasets } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

// The gallery of every public Workshop character, under the Modal surface so
// a card opens its entry in the intercepted route Modal. Its filters and
// search query are client state: the stored page ignores the query string.
// Catalog content: refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const dynamic = 'force-static';
export const revalidate = 31_536_000;

export function generateMetadata({ params }: { params: Promise<WorkshopListRouteParams> }): Promise<Metadata> {
  return workshopListRouteMetadata(params, 'character');
}

/**
 * As the version Gallery's page does, and for the same reason, the page owns
 * what a layout and a loading file would: the request's catalog and its
 * character index are read before the loading boundary, so unusable bytes
 * fail the response status. The gallery reads the same index again from the
 * reader's memo.
 */
export default function WorkshopCharacterGalleryPage() {
  return runPromise(Effect.gen(function* () {
    yield* portStep(() => wikiWorkshopDatasets.requireIndex('character'));

    return (
      <Suspense fallback={<GalleryLoadingState />}>
        <WorkshopGallery />
      </Suspense>
    );
  }));
}
