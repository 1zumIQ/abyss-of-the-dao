import { workshopCleanupAdministrationHttpHandlers } from '../../../_lib/cleanup-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopUploadCleanupRouteContext = Readonly<{
  params: Promise<Readonly<{ uploadIntentId: string }>>;
}>;

export function POST(
  request: Request,
  context: WorkshopUploadCleanupRouteContext,
): Promise<Response> {
  return workshopCleanupAdministrationHttpHandlers.reprocessUploadCleanup(
    request,
    context.params,
  );
}
