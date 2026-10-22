import {
  workshopAuthoringSectionMutationHandlers,
} from '../../../authoring/_lib/section-mutation-handlers';
import {
  workshopAuthoringSectionReadHandlers,
} from '../../../authoring/_lib/section-read-handlers';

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
