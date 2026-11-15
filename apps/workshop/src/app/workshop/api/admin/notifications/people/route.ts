import { notificationAdministrationHandlers } from '../_lib/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** People to address by name or @username, each role's size, and who the form sends as. */
export function GET(request: Request): Promise<Response> {
  return notificationAdministrationHandlers.recipients(request);
}
