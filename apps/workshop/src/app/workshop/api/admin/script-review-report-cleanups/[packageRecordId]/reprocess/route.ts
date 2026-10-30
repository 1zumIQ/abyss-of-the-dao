import { workshopCleanupAdministrationHttpHandlers } from '../../../_lib/cleanup-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopScriptReviewReportCleanupRouteContext = Readonly<{
  params: Promise<Readonly<{ packageRecordId: string }>>;
}>;

export function POST(
  request: Request,
  context: WorkshopScriptReviewReportCleanupRouteContext,
): Promise<Response> {
  return workshopCleanupAdministrationHttpHandlers.reprocessScriptReviewReportCleanup(
    request,
    context.params,
  );
}
