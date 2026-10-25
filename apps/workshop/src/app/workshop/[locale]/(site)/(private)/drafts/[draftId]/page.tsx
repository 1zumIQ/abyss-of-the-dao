import { publicPageRoute } from '@daoyuan/workshop-client/navigation';

import { redirect } from 'next/navigation';

import { workshopDraftEditorPath } from '@daoyuan/editor/authoring/domain';

export default async function DraftIndexPage({ params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  redirect(publicPageRoute(workshopDraftEditorPath(draftId, 'basic')));
}
