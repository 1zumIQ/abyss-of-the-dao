import { workshopDraftAssetHttpHandlers } from '../../_lib/asset-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftCoverRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function DELETE(
  request: Request,
  context: DraftCoverRouteContext,
): Promise<Response> {
  return workshopDraftAssetHttpHandlers.deleteCover(request, context.params);
}
