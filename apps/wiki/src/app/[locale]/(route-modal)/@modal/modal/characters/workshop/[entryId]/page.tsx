import { WorkshopEntryModal } from '@/app/composition/workshop-entry-route';

// The slot renders no Suspense boundary, so the page reads the request's
// catalog, the entry's Dataset manifest and its document first.
export default function WorkshopCharacterModalPage({ params }: { params: Promise<{ entryId: string }> }) {
  return <WorkshopEntryModal params={params} kind="character" />;
}
