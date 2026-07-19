import { createWorkshopRegistryHeadHandler } from '../../../../../_lib/head';
import { workshopRegistryHttpHandlers } from '../../../../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopRegistryRelationsRouteContext = Readonly<{
  params: Promise<Readonly<{ packageId: string; version: string }>>;
}>;

export function GET(
  request: Request,
  context: WorkshopRegistryRelationsRouteContext,
): Promise<Response> {
  return workshopRegistryHttpHandlers.getReleaseRelations(request, context.params);
}

export const HEAD = createWorkshopRegistryHeadHandler(GET);
