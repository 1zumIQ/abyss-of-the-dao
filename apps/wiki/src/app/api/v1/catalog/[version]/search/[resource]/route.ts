import { getCatalogSearchResourceResponse } from '@/shared/search/search-http';
import { respondToDatasetUnavailable, wikiCatalogSearchResources } from '@/platform/catalog';

type CatalogSearchRouteContext = Readonly<{
  params: Promise<{ version: string; resource: string }>;
}>;

export async function GET(
  request: Request,
  context: CatalogSearchRouteContext,
): Promise<Response> {
  const { version, resource } = await context.params;
  return respondToDatasetUnavailable('catalog_search_resource', () => (
    getCatalogSearchResourceResponse(wikiCatalogSearchResources, version, resource, request)
  ));
}
