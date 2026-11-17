import { notificationAdministrationHandlers } from '../_lib/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** One send from the form: everyone, picked people or a role, under one batch ID. */
export function POST(request: Request): Promise<Response> {
  return notificationAdministrationHandlers.send(request);
}
