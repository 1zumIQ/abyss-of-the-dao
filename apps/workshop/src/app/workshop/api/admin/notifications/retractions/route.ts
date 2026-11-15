import { notificationAdministrationHandlers } from '../_lib/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Retracts personal notifications: picked rows, a list's selection or one send. */
export function POST(request: Request): Promise<Response> {
  return notificationAdministrationHandlers.retract(request);
}
