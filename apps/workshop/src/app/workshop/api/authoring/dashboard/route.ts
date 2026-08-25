import {
  workshopAuthoringReadHttpHandlers,
} from '../../_lib/authoring-read-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return workshopAuthoringReadHttpHandlers.getDashboard(request);
}
