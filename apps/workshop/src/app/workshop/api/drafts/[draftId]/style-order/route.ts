import { workshopAuthoringSectionMutationHandlers } from '../../../_lib/authoring-section-mutation-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftStyleOrderRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function PUT(request: Request, context: DraftStyleOrderRouteContext): Promise<Response> {
  return workshopAuthoringSectionMutationHandlers.reorderStyles(request, context.params);
}
