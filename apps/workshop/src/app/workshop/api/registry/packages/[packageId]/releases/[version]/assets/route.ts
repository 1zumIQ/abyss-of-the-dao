import { createWorkshopRegistryHeadHandler } from '../../../../../_lib/head';
import { workshopRegistryHttpHandlers } from '../../../../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopRegistryAssetsRouteContext = Readonly<{
  params: Promise<Readonly<{ packageId: string; version: string }>>;
}>;

export function GET(
  request: Request,
  context: WorkshopRegistryAssetsRouteContext,
): Promise<Response> {
  return workshopRegistryHttpHandlers.getReleaseAssets(request, context.params);
}

export const HEAD = createWorkshopRegistryHeadHandler(GET);
