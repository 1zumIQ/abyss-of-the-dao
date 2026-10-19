import {
  workshopPackageReleaseHttpHandlers,
} from '../../_lib/release-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopPackageReleaseGovernanceRouteContext = Readonly<{
  params: Promise<Readonly<{ packageRecordId: string }>>;
}>;

export function GET(
  request: Request,
  context: WorkshopPackageReleaseGovernanceRouteContext,
): Promise<Response> {
  return workshopPackageReleaseHttpHandlers.readPackageReleases(
    request,
    context.params,
  );
}
