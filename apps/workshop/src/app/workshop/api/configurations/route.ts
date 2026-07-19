import { workshopConfigurationHttpHandlers } from './_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return workshopConfigurationHttpHandlers.list(request);
}

export function POST(request: Request): Promise<Response> {
  return workshopConfigurationHttpHandlers.create(request);
}
