import { workshopRegistryHttpHandlers } from '../../_lib/runtime-handlers';
import { createWorkshopHeadHandler } from '@/app/workshop/api/_lib/head';

export const runtime = 'nodejs';
export const dynamic = 'auto';

type WorkshopRegistryPublisherRouteContext = Readonly<{
  params: Promise<Readonly<{ publisherId: string }>>;
}>;

export function GET(
  request: Request,
  context: WorkshopRegistryPublisherRouteContext,
): Promise<Response> {
  return workshopRegistryHttpHandlers.getPublisher(request, context.params);
}

export const HEAD = createWorkshopHeadHandler(GET);
