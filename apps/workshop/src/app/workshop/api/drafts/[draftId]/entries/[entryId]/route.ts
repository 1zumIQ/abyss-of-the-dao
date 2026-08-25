import {
  workshopAuthoringHttpHandlers,
} from '../../../../_lib/authoring-runtime-handlers';
import {
  workshopAuthoringReadHttpHandlers,
} from '../../../../_lib/authoring-read-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEntryRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; entryId: string }>>;
}>;

export function GET(request: Request, context: DraftEntryRouteContext): Promise<Response> {
  return workshopAuthoringReadHttpHandlers.getEntry(request, context.params);
}

export function PUT(request: Request, context: DraftEntryRouteContext): Promise<Response> {
  return workshopAuthoringHttpHandlers.updateEntry(request, context.params);
}

export function DELETE(request: Request, context: DraftEntryRouteContext): Promise<Response> {
  return workshopAuthoringHttpHandlers.deleteEntry(request, context.params);
}
