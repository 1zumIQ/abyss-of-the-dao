import { notificationAdministrationHandlers } from '../_lib/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = Readonly<{ params: Promise<{ notificationId: string }> }>;

export async function GET(request: Request, context: Context): Promise<Response> {
  return notificationAdministrationHandlers.get(request, (await context.params).notificationId);
}
export async function PUT(request: Request, context: Context): Promise<Response> {
  return notificationAdministrationHandlers.edit(request, (await context.params).notificationId);
}
export async function DELETE(request: Request, context: Context): Promise<Response> {
  return notificationAdministrationHandlers.remove(request, (await context.params).notificationId);
}
