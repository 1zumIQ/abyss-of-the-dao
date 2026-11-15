import { notificationAdministrationHandlers } from './_lib/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Announcements: site-wide notifications, newest publication first. */
export function GET(request: Request): Promise<Response> {
  return notificationAdministrationHandlers.announcements(request);
}
export function POST(request: Request): Promise<Response> {
  return notificationAdministrationHandlers.create(request);
}
