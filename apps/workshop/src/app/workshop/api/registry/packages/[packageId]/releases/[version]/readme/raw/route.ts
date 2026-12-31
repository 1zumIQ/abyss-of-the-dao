import { createWorkshopHeadHandler } from '@/app/workshop/api/_lib/head';
import { workshopRegistryHttpHandlers } from '../../../../../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'auto';

type WorkshopRegistryRawReadmeRouteContext = Readonly<{
  params: Promise<Readonly<{ packageId: string; version: string }>>;
}>;

export function GET(
  request: Request,
  context: WorkshopRegistryRawReadmeRouteContext,
): Promise<Response> {
  return workshopRegistryHttpHandlers.getReleaseReadmeRaw(request, context.params);
}

export const HEAD = createWorkshopHeadHandler(GET);
