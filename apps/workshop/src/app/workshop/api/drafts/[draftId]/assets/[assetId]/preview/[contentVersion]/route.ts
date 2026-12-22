import {
  workshopAssetPreviewHttpHandlers,
} from '@/app/workshop/api/assets/_lib/preview-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftAssetContentVersionedPreviewRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; assetId: string; contentVersion: string }>>;
}>;

export function GET(
  request: Request,
  context: DraftAssetContentVersionedPreviewRouteContext,
): Promise<Response> {
  return workshopAssetPreviewHttpHandlers.getDraftAssetPreview(request, context.params);
}
