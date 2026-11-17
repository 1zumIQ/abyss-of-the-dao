import { notificationAdministrationHandlers } from '../_lib/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Personal notifications, newest publication first. */
export function GET(request: Request): Promise<Response> {
  return notificationAdministrationHandlers.messages(request);
}
