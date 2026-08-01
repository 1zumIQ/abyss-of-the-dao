import { getCatalogSearchResourceResponse } from '@/modules/catalog/search/server';

export const dynamic = 'force-dynamic';

type CatalogSearchRouteContext = Readonly<{
  params: Promise<{ version: string; resource: string }>;
}>;

export async function GET(
  request: Request,
  context: CatalogSearchRouteContext,
): Promise<Response> {
  const { version, resource } = await context.params;
  return getCatalogSearchResourceResponse(version, resource, request);
}
