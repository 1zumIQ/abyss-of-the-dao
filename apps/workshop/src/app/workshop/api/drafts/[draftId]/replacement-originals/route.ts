import { workshopReplacementReadHttpHandlers } from '../../../authoring/_lib/replacement-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftReplacementOriginalsRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftReplacementOriginalsRouteContext): Promise<Response> {
  return workshopReplacementReadHttpHandlers.getReplacementOriginal(request, context.params);
}
