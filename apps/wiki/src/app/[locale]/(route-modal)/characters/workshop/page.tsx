import type { Metadata } from 'next';
import {
  WorkshopListRoute,
  workshopListRouteMetadata,
  type WorkshopListRouteParams,
} from '@/app/composition/workshop-list-route';

// The gallery of every public Workshop character, under the Modal surface so
// a card opens its entry in the intercepted route Modal. It renders on
// demand without a Suspense boundary. Package, facets, the search query and
// favorites-only are client state: the stored page ignores the query string.
// Catalog content: finite revalidation, see "KV consistency and ISR" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const dynamic = 'force-static';
export const revalidate = 300;

export function generateMetadata({ params }: { params: Promise<WorkshopListRouteParams> }): Promise<Metadata> {
  return workshopListRouteMetadata(params, 'character');
}

export default function WorkshopCharacterGalleryPage({ params }: { params: Promise<WorkshopListRouteParams> }) {
  return <WorkshopListRoute params={params} kind="character" />;
}
