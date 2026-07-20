import { workshopAuthoringHttpHandlers } from '../../../../../_lib/authoring-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEntryConversionRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; entryId: string }>>;
}>;

export function POST(
  request: Request,
  context: DraftEntryConversionRouteContext,
): Promise<Response> {
  return workshopAuthoringHttpHandlers.convertEntry(request, context.params);
}
