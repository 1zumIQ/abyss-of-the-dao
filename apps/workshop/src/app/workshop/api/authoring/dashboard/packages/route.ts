import { getWorkshopAuthoringDashboardPage } from '../../_lib/dashboard-read-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return getWorkshopAuthoringDashboardPage(request);
}
