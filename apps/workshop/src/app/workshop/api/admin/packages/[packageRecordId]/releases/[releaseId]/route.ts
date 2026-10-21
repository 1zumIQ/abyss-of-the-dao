import { releaseModerationHandlers } from '../../../_lib/release-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ReleaseRouteContext = Readonly<{
  params: Promise<Readonly<{ packageRecordId: string; releaseId: string }>>;
}>;

export function DELETE(
  request: Request,
  context: ReleaseRouteContext,
): Promise<Response> {
  return releaseModerationHandlers.yankRelease(request, context.params);
}
