import type { Metadata } from 'next';
import { WorkshopLoreRoute } from '@/app/composition/lore/WorkshopLoreRoute';
import {
  workshopListRouteMetadata,
  type WorkshopListRouteParams,
} from '@/app/composition/workshop-list-route';

// The Lore pages over every public Workshop Lore entry. It renders on demand
// without a Suspense boundary. Category, package and the search query are
// client state: the stored page ignores the query string. Catalog content:
// refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const dynamic = 'force-static';
export const revalidate = 31_536_000;

export function generateMetadata({ params }: { params: Promise<WorkshopListRouteParams> }): Promise<Metadata> {
  return workshopListRouteMetadata(params, 'lore');
}

export default function WorkshopLoreListPage({ params }: { params: Promise<WorkshopListRouteParams> }) {
  return <WorkshopLoreRoute params={params} />;
}
