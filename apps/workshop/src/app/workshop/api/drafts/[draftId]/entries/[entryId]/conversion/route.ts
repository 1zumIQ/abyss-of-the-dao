import { workshopAuthoringSectionMutationHandlers } from '../../../../../_lib/authoring-section-mutation-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEntryConversionRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; entryId: string }>>;
}>;

export function POST(
  request: Request,
  context: DraftEntryConversionRouteContext,
): Promise<Response> {
  return workshopAuthoringSectionMutationHandlers.convertEntry(request, context.params);
}
