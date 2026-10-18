import { workshopModerationHttpHandlers } from '../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopPackageRestoreRouteContext = Readonly<{
  params: Promise<Readonly<{ packageRecordId: string }>>;
}>;

export function POST(
  request: Request,
  context: WorkshopPackageRestoreRouteContext,
): Promise<Response> {
  return workshopModerationHttpHandlers.restorePackage(request, context.params);
}
