import { getPublishedModalCharacterAssetResponse } from '@/features/modal/assets/published';
import { publishedModalAssetContext } from '@/features/modal/queries/published-asset-route';

type ModalCharacterAssetRouteContext = Readonly<{
  params: Promise<{ catalog: string; version: string; asset: string }>;
}>;

/** A Modal character asset pinned by a published catalog revision. */
export async function GET(
  _request: Request,
  context: ModalCharacterAssetRouteContext,
): Promise<Response> {
  const params = await context.params;
  // Unusable published bytes fail the handler; the Worker entry answers the 503.
  return getPublishedModalCharacterAssetResponse(publishedModalAssetContext(), params);
}
