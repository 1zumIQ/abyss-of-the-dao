import {
  workshopPackageReleaseGovernanceHttpHandlers,
} from '../../_lib/release-governance-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopPackageReleaseGovernanceRouteContext = Readonly<{
  params: Promise<Readonly<{ packageRecordId: string }>>;
}>;

export function GET(
  request: Request,
  context: WorkshopPackageReleaseGovernanceRouteContext,
): Promise<Response> {
  return workshopPackageReleaseGovernanceHttpHandlers.readPackageReleases(
    request,
    context.params,
  );
}
