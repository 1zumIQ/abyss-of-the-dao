import { workshopRegistryHttpHandlers } from '../../../_lib/runtime-handlers';
import { createWorkshopHeadHandler } from '@/app/workshop/api/_lib/head';

export const runtime = 'nodejs';
export const dynamic = 'auto';

type WorkshopRegistryPublisherPackagesRouteContext = Readonly<{
  params: Promise<Readonly<{ publisherId: string }>>;
}>;

export function GET(
  request: Request,
  context: WorkshopRegistryPublisherPackagesRouteContext,
): Promise<Response> {
  return workshopRegistryHttpHandlers.listPublisherPackages(
    request,
    context.params,
  );
}

export const HEAD = createWorkshopHeadHandler(GET);
