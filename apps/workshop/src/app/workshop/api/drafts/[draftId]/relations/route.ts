import {
  workshopAuthoringHttpHandlers,
} from '../../../_lib/authoring-runtime-handlers';
import {
  workshopAuthoringSectionReadHandlers,
} from '../../../_lib/authoring-section-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftRelationsRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftRelationsRouteContext): Promise<Response> {
  return workshopAuthoringSectionReadHandlers.getRelations(request, context.params);
}

export function PUT(request: Request, context: DraftRelationsRouteContext): Promise<Response> {
  return workshopAuthoringHttpHandlers.updateRelations(request, context.params);
}
