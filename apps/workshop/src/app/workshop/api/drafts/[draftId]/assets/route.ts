import {
  workshopAuthoringSectionReadHandlers,
} from '../../../_lib/authoring-section-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftAssetsRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftAssetsRouteContext): Promise<Response> {
  return workshopAuthoringSectionReadHandlers.getAssets(request, context.params);
}
