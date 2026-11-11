import type { Metadata } from 'next';
import {
  WorkshopListRoute,
  workshopListRouteMetadata,
  type WorkshopListRouteParams,
} from '@/app/composition/workshop-list-route';

// The list of every public Workshop Lore entry by category. It renders on
// demand without a Suspense boundary. Package, category and the search query
// are client state: the stored page ignores the query string. Catalog
// content: finite revalidation, see "KV consistency and ISR" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const dynamic = 'force-static';
export const revalidate = 300;

export function generateMetadata({ params }: { params: Promise<WorkshopListRouteParams> }): Promise<Metadata> {
  return workshopListRouteMetadata(params, 'lore');
}

export default function WorkshopLoreListPage({ params }: { params: Promise<WorkshopListRouteParams> }) {
  return <WorkshopListRoute params={params} kind="lore" />;
}
