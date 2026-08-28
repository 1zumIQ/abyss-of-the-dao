import {
  workshopAuthoringSectionMutationHandlers,
} from '../../../../_lib/authoring-section-mutation-handlers';
import {
  workshopAuthoringSectionReadHandlers,
} from '../../../../_lib/authoring-section-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEntryRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; entryId: string }>>;
}>;

export function GET(request: Request, context: DraftEntryRouteContext): Promise<Response> {
  return workshopAuthoringSectionReadHandlers.getEntry(request, context.params);
}

export function PUT(request: Request, context: DraftEntryRouteContext): Promise<Response> {
  return workshopAuthoringSectionMutationHandlers.updateEntry(request, context.params);
}

export function DELETE(request: Request, context: DraftEntryRouteContext): Promise<Response> {
  return workshopAuthoringSectionMutationHandlers.deleteEntry(request, context.params);
}
