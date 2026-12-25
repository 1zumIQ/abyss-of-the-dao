import { WorkshopLoreEntryModal } from '@/app/composition/workshop-lore-entry-route';

// The slot renders no Suspense boundary, so the page reads the request's
// catalog, the entry's Dataset manifest and its document first.
export default function WorkshopLoreModalPage({ params }: { params: Promise<{ entryId: string }> }) {
  return <WorkshopLoreEntryModal params={params} />;
}
