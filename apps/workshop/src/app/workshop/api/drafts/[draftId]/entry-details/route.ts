import {
  workshopAuthoringDiffHttpHandlers,
} from '../../../authoring/_lib/diff-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEntryDetailsRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftEntryDetailsRouteContext): Promise<Response> {
  return workshopAuthoringDiffHttpHandlers.getEntryDetails(request, context.params);
}
