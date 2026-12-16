import { workshopReplacementReadHttpHandlers } from '../../../authoring/_lib/replacement-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftReplacementTargetsRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftReplacementTargetsRouteContext): Promise<Response> {
  return workshopReplacementReadHttpHandlers.listReplacementTargets(request, context.params);
}
