import { packageModerationHandlers } from '../../_lib/handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type PackageRouteContext = Readonly<{
  params: Promise<Readonly<{ packageRecordId: string }>>;
}>;

export function POST(
  request: Request,
  context: PackageRouteContext,
): Promise<Response> {
  return packageModerationHandlers.restorePackage(request, context.params);
}
