import { releaseGovernanceHandlers } from '../../_lib/release-governance-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type PackageRouteContext = Readonly<{
  params: Promise<Readonly<{ packageRecordId: string }>>;
}>;

export function GET(
  request: Request,
  context: PackageRouteContext,
): Promise<Response> {
  return releaseGovernanceHandlers.readPackageReleases(request, context.params);
}
