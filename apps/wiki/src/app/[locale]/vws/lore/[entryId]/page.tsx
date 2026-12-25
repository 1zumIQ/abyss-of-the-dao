import type { Metadata } from 'next';
import { workshopEntryRouteMetadata, type WorkshopEntryRouteParams } from '@/app/composition/workshop-entry-metadata';
import { WorkshopLoreEntryRoute } from '@/app/composition/workshop-lore-entry-route';

// A Workshop lore entry. Entries render on demand and an unknown one is a
// stored 404. Catalog content: refreshed on catalog change, see "Page
// refresh" in docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const dynamic = 'force-static';
export const revalidate = 31_536_000;

export function generateMetadata({ params }: { params: Promise<WorkshopEntryRouteParams> }): Promise<Metadata> {
  return workshopEntryRouteMetadata(params, 'lore');
}

export default function WorkshopLorePage({ params }: { params: Promise<WorkshopEntryRouteParams> }) {
  return <WorkshopLoreEntryRoute params={params} />;
}
