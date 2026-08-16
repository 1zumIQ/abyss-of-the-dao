import { workshopCleanupAdministrationHttpHandlers } from '../../../_lib/cleanup-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopPublicationCleanupRouteContext = Readonly<{
  params: Promise<Readonly<{ cleanupBatchId: string }>>;
}>;

export function POST(
  request: Request,
  context: WorkshopPublicationCleanupRouteContext,
): Promise<Response> {
  return workshopCleanupAdministrationHttpHandlers.reprocessPublicationCleanup(
    request,
    context.params,
  );
}
