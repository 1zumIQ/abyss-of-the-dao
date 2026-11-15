import { workshopAdministrationNavigationHttpHandlers } from './_lib/handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return workshopAdministrationNavigationHttpHandlers.getNavigation(request);
}
