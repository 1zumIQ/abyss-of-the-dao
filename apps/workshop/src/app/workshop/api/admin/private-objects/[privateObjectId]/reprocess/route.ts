import { workshopCleanupAdministrationHttpHandlers } from '../../../_lib/cleanup-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopPrivateObjectCleanupRouteContext = Readonly<{
  params: Promise<Readonly<{ privateObjectId: string }>>;
}>;

export function POST(
  request: Request,
  context: WorkshopPrivateObjectCleanupRouteContext,
): Promise<Response> {
  return workshopCleanupAdministrationHttpHandlers.reprocessPrivateObjectCleanup(
    request,
    context.params,
  );
}
