import { getPublishedModalLinksAssetResponse } from '@/features/modal/assets/published';
import { publishedModalAssetContext } from '@/features/modal/queries/published-asset-route';
import { wikiDatasetSource } from '@/platform/catalog';

type ModalLinksAssetRouteContext = Readonly<{
  params: Promise<{ manifest: string; asset: string }>;
}>;

/** A Modal links asset pinned by a published Dataset manifest revision. */
export async function GET(
  _request: Request,
  context: ModalLinksAssetRouteContext,
): Promise<Response> {
  // Deployment assets serve their Modal assets as static files.
  if (wikiDatasetSource !== 'kv') {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const params = await context.params;
  // Unusable published bytes fail the handler; the Worker entry answers the 503.
  return getPublishedModalLinksAssetResponse(publishedModalAssetContext(), params);
}
