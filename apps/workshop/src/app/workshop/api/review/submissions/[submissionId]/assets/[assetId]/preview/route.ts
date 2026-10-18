import { workshopReviewHttpHandlers } from '../../../../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ReviewAssetPreviewRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string; assetId: string }>>;
}>;

export function GET(
  request: Request,
  context: ReviewAssetPreviewRouteContext,
): Promise<Response> {
  return workshopReviewHttpHandlers.getAssetPreview(request, context.params);
}
