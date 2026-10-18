import { workshopDraftAssetHttpHandlers } from '../../../_lib/asset-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftAssetRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; assetId: string }>>;
}>;

export function PATCH(
  request: Request,
  context: DraftAssetRouteContext,
): Promise<Response> {
  return workshopDraftAssetHttpHandlers.renameAsset(request, context.params);
}

export function DELETE(
  request: Request,
  context: DraftAssetRouteContext,
): Promise<Response> {
  return workshopDraftAssetHttpHandlers.deleteAsset(request, context.params);
}
