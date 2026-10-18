import { workshopRegistryHttpHandlers } from '../../../../_lib/runtime-handlers';
import { createWorkshopRegistryHeadHandler } from '../../../../_lib/head';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopRegistryReleaseRouteContext = Readonly<{
  params: Promise<Readonly<{ packageId: string; version: string }>>;
}>;

export function GET(
  request: Request,
  context: WorkshopRegistryReleaseRouteContext,
): Promise<Response> {
  return workshopRegistryHttpHandlers.getExactRelease(request, context.params);
}

export const HEAD = createWorkshopRegistryHeadHandler(GET);
