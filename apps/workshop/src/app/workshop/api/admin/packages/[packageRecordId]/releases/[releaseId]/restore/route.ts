import {
  workshopPackageReleaseHttpHandlers,
} from '../../../../_lib/release-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopPackageReleaseRestoreRouteContext = Readonly<{
  params: Promise<Readonly<{ packageRecordId: string; releaseId: string }>>;
}>;

export function POST(
  request: Request,
  context: WorkshopPackageReleaseRestoreRouteContext,
): Promise<Response> {
  return workshopPackageReleaseHttpHandlers.restoreRelease(
    request,
    context.params,
  );
}
