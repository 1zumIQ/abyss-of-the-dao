import {
  workshopPackageReleaseHttpHandlers,
} from '../../../_lib/release-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopPackageReleaseModerationRouteContext = Readonly<{
  params: Promise<Readonly<{ packageRecordId: string; releaseId: string }>>;
}>;

export function DELETE(
  request: Request,
  context: WorkshopPackageReleaseModerationRouteContext,
): Promise<Response> {
  return workshopPackageReleaseHttpHandlers.yankRelease(
    request,
    context.params,
  );
}
