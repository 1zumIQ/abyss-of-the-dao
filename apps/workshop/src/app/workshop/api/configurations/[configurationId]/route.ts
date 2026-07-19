import { workshopConfigurationHttpHandlers } from '../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = Readonly<{ params: Promise<{ configurationId: string }> }>;

export function GET(request: Request, context: Context): Promise<Response> {
  return workshopConfigurationHttpHandlers.get(request, context.params);
}

export function PATCH(request: Request, context: Context): Promise<Response> {
  return workshopConfigurationHttpHandlers.patch(request, context.params);
}

export function DELETE(request: Request, context: Context): Promise<Response> {
  return workshopConfigurationHttpHandlers.delete(request, context.params);
}
