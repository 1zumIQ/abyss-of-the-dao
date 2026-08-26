import {
  workshopAuthoringSectionMutationHandlers,
} from '../../../../_lib/authoring-section-mutation-handlers';
import {
  workshopAuthoringSectionReadHandlers,
} from '../../../../_lib/authoring-section-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftStyleRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; styleName: string }>>;
}>;

export function GET(request: Request, context: DraftStyleRouteContext): Promise<Response> {
  return workshopAuthoringSectionReadHandlers.getStyle(request, context.params);
}

export function PUT(request: Request, context: DraftStyleRouteContext): Promise<Response> {
  return workshopAuthoringSectionMutationHandlers.updateStyle(request, context.params);
}

export function DELETE(request: Request, context: DraftStyleRouteContext): Promise<Response> {
  return workshopAuthoringSectionMutationHandlers.deleteStyle(request, context.params);
}
