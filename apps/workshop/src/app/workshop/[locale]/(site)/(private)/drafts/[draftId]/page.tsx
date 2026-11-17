import { publicPageRoute } from '@daoyuan/workshop-client/navigation';

import { redirect } from 'next/navigation';

import { workshopDraftEditorPath } from '@daoyuan/editor/authoring/domain';

// Proxy redirects admitted document requests before rendering; this redirect
// serves RSC navigations, which the client router follows.
export default async function DraftIndexPage({ params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  redirect(publicPageRoute(workshopDraftEditorPath(draftId, 'basic')));
}
