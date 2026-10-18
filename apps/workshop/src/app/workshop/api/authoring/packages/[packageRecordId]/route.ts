import { workshopAuthoringHttpHandlers } from '../../../_lib/authoring-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type PackageRouteContext = Readonly<{
  params: Promise<Readonly<{ packageRecordId: string }>>;
}>;

export function DELETE(request: Request, context: PackageRouteContext): Promise<Response> {
  return workshopAuthoringHttpHandlers.deleteUnpublishedPackage(request, context.params);
}
