import { workshopAuthoringHttpHandlers } from '../../_lib/authoring-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  return workshopAuthoringHttpHandlers.createMod(request);
}
