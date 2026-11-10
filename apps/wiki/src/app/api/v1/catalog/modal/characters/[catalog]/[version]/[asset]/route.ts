import { getPublishedModalCharacterAssetResponse } from '@/features/modal/assets/published';
import { publishedModalAssetContext } from '@/features/modal/queries/published-asset-route';
import { respondToDatasetUnavailable, wikiDatasetSource } from '@/platform/catalog';

type ModalCharacterAssetRouteContext = Readonly<{
  params: Promise<{ catalog: string; version: string; asset: string }>;
}>;

/** A Modal character asset pinned by a published catalog revision. */
export async function GET(
  _request: Request,
  context: ModalCharacterAssetRouteContext,
): Promise<Response> {
  // Deployment assets serve their Modal assets as static files.
  if (wikiDatasetSource !== 'kv') {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const params = await context.params;
  return respondToDatasetUnavailable('modal_character_asset', () => (
    getPublishedModalCharacterAssetResponse(publishedModalAssetContext(), params)
  ));
}
