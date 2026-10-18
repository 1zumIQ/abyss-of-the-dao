import { workshopRegistryHttpHandlers } from '../../_lib/runtime-handlers';
import { createWorkshopRegistryHeadHandler } from '../../_lib/head';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopRegistryPublisherRouteContext = Readonly<{
  params: Promise<Readonly<{ publisherId: string }>>;
}>;

export function GET(
  request: Request,
  context: WorkshopRegistryPublisherRouteContext,
): Promise<Response> {
  return workshopRegistryHttpHandlers.getPublisher(request, context.params);
}

export const HEAD = createWorkshopRegistryHeadHandler(GET);
