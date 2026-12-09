import { getPublishedModalLinksAssetResponse } from '@/features/modal/assets/published';
import { publishedModalAssetContext } from '@/features/modal/queries/published-asset-route';

type ModalLinksAssetRouteContext = Readonly<{
  params: Promise<{ manifest: string; asset: string }>;
}>;

/** A Modal links asset pinned by a published Dataset manifest revision. */
export async function GET(
  _request: Request,
  context: ModalLinksAssetRouteContext,
): Promise<Response> {
  const params = await context.params;
  // Unusable published bytes fail the handler; the Worker entry answers the 503.
  return getPublishedModalLinksAssetResponse(publishedModalAssetContext(), params);
}
