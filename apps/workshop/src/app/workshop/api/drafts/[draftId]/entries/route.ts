import {
  workshopAuthoringHttpHandlers,
} from '../../../_lib/authoring-runtime-handlers';
import {
  workshopAuthoringReadHttpHandlers,
} from '../../../_lib/authoring-read-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEntriesRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftEntriesRouteContext): Promise<Response> {
  return workshopAuthoringReadHttpHandlers.getEntries(request, context.params);
}

export function POST(request: Request, context: DraftEntriesRouteContext): Promise<Response> {
  return workshopAuthoringHttpHandlers.createEntry(request, context.params);
}
