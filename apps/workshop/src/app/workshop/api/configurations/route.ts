import { workshopConfigurationHttpHandlers } from './_lib/runtime-handlers';
import { workshopConfigurationWriteRetired } from './_lib/retirement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return workshopConfigurationHttpHandlers.list(request);
}

export function POST(_request: Request): Response {
  return workshopConfigurationWriteRetired();
}
