import { getCatalogSearchResourceResponse } from '@daoyuan/catalog-data/server/search';
import { wikiCatalogSearchAssets } from '@/platform/catalog';

type CatalogSearchRouteContext = Readonly<{
  params: Promise<{ version: string; resource: string }>;
}>;

export async function GET(
  request: Request,
  context: CatalogSearchRouteContext,
): Promise<Response> {
  const { version, resource } = await context.params;
  return getCatalogSearchResourceResponse(wikiCatalogSearchAssets, version, resource, request);
}
