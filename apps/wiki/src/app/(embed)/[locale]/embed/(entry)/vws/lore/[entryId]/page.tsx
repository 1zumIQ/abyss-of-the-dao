import { WorkshopLoreEntryEmbed } from '@/app/composition/workshop-lore-entry-route';
import type { WorkshopEntryRouteParams } from '@/app/composition/workshop-entry-metadata';

// A Workshop lore entry embed. Entries render on demand and an unknown one
// is a stored 404. Catalog content: refreshed on catalog change, see "Page
// refresh" in docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const dynamic = 'force-static';
export const revalidate = 31_536_000;

export default function WorkshopLoreEmbedPage({ params }: { params: Promise<WorkshopEntryRouteParams> }) {
  return <WorkshopLoreEntryEmbed params={params} />;
}
