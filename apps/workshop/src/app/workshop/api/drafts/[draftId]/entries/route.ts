import {
  workshopAuthoringSectionMutationHandlers,
} from '../../../_lib/authoring-section-mutation-handlers';
import {
  workshopAuthoringSectionReadHandlers,
} from '../../../_lib/authoring-section-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEntriesRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftEntriesRouteContext): Promise<Response> {
  return workshopAuthoringSectionReadHandlers.getEntries(request, context.params);
}

export function POST(request: Request, context: DraftEntriesRouteContext): Promise<Response> {
  return workshopAuthoringSectionMutationHandlers.createEntry(request, context.params);
}

export function DELETE(request: Request, context: DraftEntriesRouteContext): Promise<Response> {
  return workshopAuthoringSectionMutationHandlers.deleteEntries(request, context.params);
}
