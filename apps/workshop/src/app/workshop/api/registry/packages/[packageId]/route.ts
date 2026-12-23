import { workshopRegistryHttpHandlers } from '../../_lib/runtime-handlers';
import { createWorkshopHeadHandler } from '@/app/workshop/api/_lib/head';

export const runtime = 'nodejs';
export const dynamic = 'auto';

type WorkshopRegistryPackageRouteContext = Readonly<{
  params: Promise<Readonly<{ packageId: string }>>;
}>;

export function GET(
  request: Request,
  context: WorkshopRegistryPackageRouteContext,
): Promise<Response> {
  return workshopRegistryHttpHandlers.getLatestPackage(request, context.params);
}

export const HEAD = createWorkshopHeadHandler(GET);
