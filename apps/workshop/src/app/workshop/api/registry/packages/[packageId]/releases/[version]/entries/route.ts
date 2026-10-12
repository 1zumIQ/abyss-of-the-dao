import { createWorkshopRegistryHeadHandler } from '../../../../../_lib/head';
import { workshopRegistryHttpHandlers } from '../../../../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'auto';

type WorkshopRegistryEntriesRouteContext = Readonly<{
  params: Promise<Readonly<{ packageId: string; version: string }>>;
}>;

export function GET(
  request: Request,
  context: WorkshopRegistryEntriesRouteContext,
): Promise<Response> {
  return workshopRegistryHttpHandlers.getReleaseEntries(request, context.params);
}

export const HEAD = createWorkshopRegistryHeadHandler(GET);
