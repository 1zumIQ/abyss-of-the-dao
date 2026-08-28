import {
  workshopReviewAssetPreviewHttpHandler,
} from '../../../../../_lib/asset-preview-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ReviewAssetPreviewRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string; assetId: string }>>;
}>;

export function GET(
  request: Request,
  context: ReviewAssetPreviewRouteContext,
): Promise<Response> {
  return workshopReviewAssetPreviewHttpHandler(request, context.params);
}
