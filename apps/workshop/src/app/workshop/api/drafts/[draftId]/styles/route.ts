import {
  workshopAuthoringHttpHandlers,
} from '../../../_lib/authoring-runtime-handlers';
import {
  workshopAuthoringReadHttpHandlers,
} from '../../../_lib/authoring-read-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftStylesRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftStylesRouteContext): Promise<Response> {
  return workshopAuthoringReadHttpHandlers.getStyles(request, context.params);
}

export function POST(request: Request, context: DraftStylesRouteContext): Promise<Response> {
  return workshopAuthoringHttpHandlers.createStyle(request, context.params);
}
