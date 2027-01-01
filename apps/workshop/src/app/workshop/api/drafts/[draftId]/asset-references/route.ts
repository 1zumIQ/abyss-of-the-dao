import { workshopDraftAssetReferencesRead } from '@daoyuan/editor/authoring/server/asset-references';

import { readWorkshopDraftSection } from '../../../authoring/_lib/section-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftAssetReferencesRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftAssetReferencesRouteContext): Promise<Response> {
  return readWorkshopDraftSection(request, context.params, workshopDraftAssetReferencesRead);
}
