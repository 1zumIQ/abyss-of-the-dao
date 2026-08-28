import {
  workshopAssetPreviewHttpHandlers,
} from '@/app/workshop/api/_lib/image-asset-preview-operations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftAssetContentVersionedPreviewRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; assetId: string; contentVersion: string }>>;
}>;

export async function GET(
  request: Request,
  context: DraftAssetContentVersionedPreviewRouteContext,
): Promise<Response> {
  const { draftId, assetId } = await context.params;
  return workshopAssetPreviewHttpHandlers.getDraftAssetPreview(
    request,
    Promise.resolve({ draftId, assetId }),
  );
}
