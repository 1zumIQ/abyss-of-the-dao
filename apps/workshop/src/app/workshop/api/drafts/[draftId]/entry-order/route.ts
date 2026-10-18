import { workshopAuthoringHttpHandlers } from '../../../_lib/authoring-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEntryOrderRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function PUT(request: Request, context: DraftEntryOrderRouteContext): Promise<Response> {
  return workshopAuthoringHttpHandlers.reorderEntries(request, context.params);
}
