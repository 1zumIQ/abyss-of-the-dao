import type { Metadata } from 'next';
import { PageSources } from '@/app/composition/PageSources';
import { WorkshopGallery } from '@/app/composition/WorkshopGallery';
import {
  workshopListRouteMetadata,
  type WorkshopListRouteParams,
} from '@/app/composition/workshop-list-route';
import { GalleryLoadingState } from '@/features/gallery/components/GalleryLoadingState';
import { workshopListPath } from '@daoyuan/content/wiki-dataset/routes';
import { wikiWorkshopDatasets } from '@/platform/catalog';
import { NavigationSuspense } from '@daoyuan/ui/navigation-suspense';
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
export default function WorkshopCharacterGalleryPage({ params }: { params: Promise<WorkshopListRouteParams> }) {
  return runPromise(Effect.gen(function* () {
    const { locale } = yield* portStep(() => params);
    yield* portStep(() => wikiWorkshopDatasets.findIndex('character'));

    return (
      <NavigationSuspense fallback={<GalleryLoadingState />}>
        <WorkshopGallery>
          <PageSources locale={locale} page={workshopListPath('character')} section="character" version={null} />
        </WorkshopGallery>
      </NavigationSuspense>
    );
  }));
}
