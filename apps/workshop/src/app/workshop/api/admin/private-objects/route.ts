import { workshopCleanupAdministrationHttpHandlers } from '../_lib/cleanup-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return workshopCleanupAdministrationHttpHandlers.listPrivateObjectCleanup(request);
}
