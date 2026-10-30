import { workshopCleanupAdministrationHttpHandlers } from '../_lib/cleanup-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return workshopCleanupAdministrationHttpHandlers.listScriptReviewReportCleanup(request);
}
