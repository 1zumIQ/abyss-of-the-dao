import { notificationAdministrationHandlers } from '../_lib/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Every sender with its weekly volume, read share and latest send. */
export function GET(request: Request): Promise<Response> {
  return notificationAdministrationHandlers.senders(request);
}
/** Pauses or resumes one sender. */
export function PUT(request: Request): Promise<Response> {
  return notificationAdministrationHandlers.pauseSender(request);
}
