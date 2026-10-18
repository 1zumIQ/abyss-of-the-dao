import { workshopAssetHttpHandlers } from '@/app/workshop/api/assets/_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftAssetPreviewRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; assetId: string }>>;
}>;

export function GET(
  request: Request,
  context: DraftAssetPreviewRouteContext,
): Promise<Response> {
  return workshopAssetHttpHandlers.getDraftAssetPreview(request, context.params);
}
