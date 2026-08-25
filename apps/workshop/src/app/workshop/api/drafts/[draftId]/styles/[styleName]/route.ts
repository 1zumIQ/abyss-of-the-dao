import {
  workshopAuthoringHttpHandlers,
} from '../../../../_lib/authoring-runtime-handlers';
import {
  workshopAuthoringReadHttpHandlers,
} from '../../../../_lib/authoring-read-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftStyleRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; styleName: string }>>;
}>;

export function GET(request: Request, context: DraftStyleRouteContext): Promise<Response> {
  return workshopAuthoringReadHttpHandlers.getStyle(request, context.params);
}

export function PUT(request: Request, context: DraftStyleRouteContext): Promise<Response> {
  return workshopAuthoringHttpHandlers.updateStyle(request, context.params);
}

export function DELETE(request: Request, context: DraftStyleRouteContext): Promise<Response> {
  return workshopAuthoringHttpHandlers.deleteStyle(request, context.params);
}
