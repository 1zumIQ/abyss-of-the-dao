import { workshopConfigurationHttpHandlers } from '../_lib/runtime-handlers';
import { workshopConfigurationWriteRetired } from '../_lib/retirement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = Readonly<{ params: Promise<{ configurationId: string }> }>;

export function GET(request: Request, context: Context): Promise<Response> {
  return workshopConfigurationHttpHandlers.get(request, context.params);
}

export function PATCH(_request: Request, _context: Context): Response {
  return workshopConfigurationWriteRetired();
}

export function DELETE(_request: Request, _context: Context): Response {
  return workshopConfigurationWriteRetired();
}
