import { workshopModerationHttpHandlers } from '../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopPackageModerationRouteContext = Readonly<{
  params: Promise<Readonly<{ packageRecordId: string }>>;
}>;

export function DELETE(
  request: Request,
  context: WorkshopPackageModerationRouteContext,
): Promise<Response> {
  return workshopModerationHttpHandlers.softDeletePackage(request, context.params);
}
