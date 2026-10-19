import { notificationAdministrationHandlers } from './_lib/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return notificationAdministrationHandlers.list(request);
}
export function POST(request: Request): Promise<Response> {
  return notificationAdministrationHandlers.create(request);
}
