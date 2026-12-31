import { workshopRegistryHttpHandlers } from '../../../../_lib/runtime-handlers';
import { createWorkshopHeadHandler } from '@/app/workshop/api/_lib/head';

export const runtime = 'nodejs';
export const dynamic = 'auto';

type WorkshopRegistryReleaseRouteContext = Readonly<{
  params: Promise<Readonly<{ packageId: string; version: string }>>;
}>;

export function GET(
  request: Request,
  context: WorkshopRegistryReleaseRouteContext,
): Promise<Response> {
  return workshopRegistryHttpHandlers.getExactRelease(request, context.params);
}

export const HEAD = createWorkshopHeadHandler(GET);
