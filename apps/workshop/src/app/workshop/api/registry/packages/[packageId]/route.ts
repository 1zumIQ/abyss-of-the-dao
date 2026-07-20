import { workshopRegistryHttpHandlers } from '../../_lib/runtime-handlers';
import { createWorkshopRegistryHeadHandler } from '../../_lib/head';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopRegistryPackageRouteContext = Readonly<{
  params: Promise<Readonly<{ packageId: string }>>;
}>;

export function GET(
  request: Request,
  context: WorkshopRegistryPackageRouteContext,
): Promise<Response> {
  return workshopRegistryHttpHandlers.getLatestPackage(request, context.params);
}

export const HEAD = createWorkshopRegistryHeadHandler(GET);
