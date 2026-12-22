import { workshopRegistryHttpHandlers } from '../../../_lib/runtime-handlers';
import { createWorkshopHeadHandler } from '@/app/workshop/api/_lib/head';

export const runtime = 'nodejs';
export const dynamic = 'auto';

type WorkshopRegistryReleaseHistoryRouteContext = Readonly<{
  params: Promise<Readonly<{ packageId: string }>>;
}>;

export function GET(
  request: Request,
  context: WorkshopRegistryReleaseHistoryRouteContext,
): Promise<Response> {
  return workshopRegistryHttpHandlers.getReleaseHistory(request, context.params);
}

export const HEAD = createWorkshopHeadHandler(GET);
