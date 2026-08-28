import {
  workshopAuthoringSectionMutationHandlers,
} from '../../../_lib/authoring-section-mutation-handlers';
import {
  workshopAuthoringSectionReadHandlers,
} from '../../../_lib/authoring-section-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftReadmeRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftReadmeRouteContext): Promise<Response> {
  return workshopAuthoringSectionReadHandlers.getReadme(request, context.params);
}

export function PUT(request: Request, context: DraftReadmeRouteContext): Promise<Response> {
  return workshopAuthoringSectionMutationHandlers.updateReadme(request, context.params);
}
