import { WORKSHOP_SEARCH_SCOPES } from '@daoyuan/content/workshop-search';
import { getSearchResourceResponse } from '@/shared/search/search-http';
import { wikiWorkshopSearchResources } from '@/platform/catalog';

type WorkshopSearchRouteContext = Readonly<{
  params: Promise<{ resource: string }>;
}>;

// A Workshop Dataset's search resources, named by its manifest revision alone:
// no Dataset segment, and outside `/workshop*`, which the Workshop Worker owns.
export async function GET(
  request: Request,
  context: WorkshopSearchRouteContext,
): Promise<Response> {
  const { resource } = await context.params;
  // Unusable published bytes fail the handler; the Worker entry answers the 503.
  return getSearchResourceResponse(wikiWorkshopSearchResources, WORKSHOP_SEARCH_SCOPES, resource, request);
}
