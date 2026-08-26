import { workshopAuthoringSectionMutationHandlers } from '../../../_lib/authoring-section-mutation-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEntryOrderRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function PUT(request: Request, context: DraftEntryOrderRouteContext): Promise<Response> {
  return workshopAuthoringSectionMutationHandlers.reorderEntries(request, context.params);
}
