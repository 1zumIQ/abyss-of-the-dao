import { releaseModerationHandlers } from '../../../../_lib/release-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ReleaseRouteContext = Readonly<{
  params: Promise<Readonly<{ packageRecordId: string; releaseId: string }>>;
}>;

export function POST(
  request: Request,
  context: ReleaseRouteContext,
): Promise<Response> {
  return releaseModerationHandlers.restoreRelease(request, context.params);
}
