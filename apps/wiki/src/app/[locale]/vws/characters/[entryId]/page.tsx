import type { Metadata } from 'next';
import { workshopEntryRouteMetadata, type WorkshopEntryRouteParams } from '@/app/composition/workshop-entry-metadata';
import { WorkshopCharacterRoute } from '@/app/composition/workshop-character-route';

// A Workshop character entry. Entries render on demand and an unknown one is a
// stored 404. Catalog content: refreshed on catalog change, see "Page
// refresh" in docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const dynamic = 'force-static';
export const revalidate = 31_536_000;

export function generateMetadata({ params }: { params: Promise<WorkshopEntryRouteParams> }): Promise<Metadata> {
  return workshopEntryRouteMetadata(params, 'character');
}

export default function WorkshopCharacterPage({ params }: { params: Promise<WorkshopEntryRouteParams> }) {
  return <WorkshopCharacterRoute params={params} />;
}
