import { workshopPackageGovernanceHttpHandlers } from './_lib/governance-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return workshopPackageGovernanceHttpHandlers.listPublishedPackages(request);
}
