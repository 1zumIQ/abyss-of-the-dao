import type { Metadata } from 'next';
import {
  WorkshopEntryRoute,
  workshopEntryRouteMetadata,
  type WorkshopEntryRouteParams,
} from '@/app/composition/workshop-entry-route';

// A Workshop character entry. Entries render on demand and an unknown one is a
// stored 404. Catalog content: finite revalidation, see "KV consistency and
// ISR" in docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const dynamic = 'force-static';
export const revalidate = 300;

export function generateMetadata({ params }: { params: Promise<WorkshopEntryRouteParams> }): Promise<Metadata> {
  return workshopEntryRouteMetadata(params, 'character');
}

export default function WorkshopCharacterPage({ params }: { params: Promise<WorkshopEntryRouteParams> }) {
  return <WorkshopEntryRoute params={params} kind="character" />;
}
