import {
  workshopAuthoringDiffHttpHandlers,
} from '../../../authoring/_lib/diff-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftDiffRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftDiffRouteContext): Promise<Response> {
  return workshopAuthoringDiffHttpHandlers.getDraftDiff(request, context.params);
}
