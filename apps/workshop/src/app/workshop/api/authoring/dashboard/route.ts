import {
  getWorkshopAuthoringDashboard,
} from '../../_lib/authoring-dashboard-read-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return getWorkshopAuthoringDashboard(request);
}
