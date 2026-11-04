import {
  workshopAuthoringSectionMutationHandlers,
} from '../../../../../authoring/_lib/section-mutation-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEntryMetadataRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; entryId: string }>>;
}>;

export function PATCH(request: Request, context: DraftEntryMetadataRouteContext): Promise<Response> {
  return workshopAuthoringSectionMutationHandlers.updateEntryMetadata(request, context.params);
}
