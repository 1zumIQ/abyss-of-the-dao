import { WorkshopCharacterModal } from '@/app/composition/workshop-character-route';

export const dynamic = 'force-static';
export const revalidate = 31_536_000;

// The slot renders no Suspense boundary, so the page reads the request's
// catalog, the entry's Dataset manifest and its document first.
export default function WorkshopCharacterModalPage({ params }: { params: Promise<{ entryId: string }> }) {
  return <WorkshopCharacterModal params={params} />;
}
