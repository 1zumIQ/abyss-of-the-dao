import { getCatalogSearchResourceResponse } from '@/shared/search/search-http';
import { wikiCatalogSearchResources } from '@/platform/catalog';

type CatalogSearchRouteContext = Readonly<{
  params: Promise<{ version: string; resource: string }>;
}>;

export async function GET(
  request: Request,
  context: CatalogSearchRouteContext,
): Promise<Response> {
  const { version, resource } = await context.params;
  // Unusable published bytes fail the handler; the Worker entry answers the 503.
  return getCatalogSearchResourceResponse(wikiCatalogSearchResources, version, resource, request);
}
