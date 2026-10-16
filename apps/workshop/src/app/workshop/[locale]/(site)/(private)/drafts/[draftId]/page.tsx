import { publicPageRoute } from '@/platform/navigation/public-page-route';

import { redirect } from 'next/navigation';

import { workshopDraftEditorPath } from '@/modules/authoring/domain';

export default async function DraftIndexPage({ params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  redirect(publicPageRoute(workshopDraftEditorPath(draftId, 'basic')));
}
