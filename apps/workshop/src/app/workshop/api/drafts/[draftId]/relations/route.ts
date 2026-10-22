import {
  workshopAuthoringRelationsMutationHandlers,
} from '../../../authoring/_lib/relations-mutation-handler';
import {
  workshopAuthoringSectionReadHandlers,
} from '../../../authoring/_lib/section-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftRelationsRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftRelationsRouteContext): Promise<Response> {
  return workshopAuthoringSectionReadHandlers.getRelations(request, context.params);
}

export function PUT(request: Request, context: DraftRelationsRouteContext): Promise<Response> {
  return workshopAuthoringRelationsMutationHandlers.updateRelations(request, context.params);
}
