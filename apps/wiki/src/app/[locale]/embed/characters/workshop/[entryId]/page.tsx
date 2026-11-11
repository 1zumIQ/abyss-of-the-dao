import {
  WorkshopEntryEmbed,
  type WorkshopEntryRouteParams,
} from '@/app/composition/workshop-entry-route';

// A Workshop character entry embed. Entries render on demand and an unknown one
// is a stored 404. Catalog content: finite revalidation, see "KV consistency
// and ISR" in docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const dynamic = 'force-static';
export const revalidate = 300;

export default function WorkshopCharacterEmbedPage({ params }: { params: Promise<WorkshopEntryRouteParams> }) {
  return <WorkshopEntryEmbed params={params} kind="character" />;
}
