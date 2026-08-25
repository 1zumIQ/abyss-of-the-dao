import {
  workshopAuthoringHttpHandlers,
} from '../../../_lib/authoring-runtime-handlers';
import {
  workshopAuthoringReadHttpHandlers,
} from '../../../_lib/authoring-read-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftBasicRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftBasicRouteContext): Promise<Response> {
  return workshopAuthoringReadHttpHandlers.getBasic(request, context.params);
}

export function PUT(request: Request, context: DraftBasicRouteContext): Promise<Response> {
  return workshopAuthoringHttpHandlers.updateBasic(request, context.params);
}
