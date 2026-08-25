import {
  workshopAuthoringReadHttpHandlers,
} from '../../../_lib/authoring-read-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftAssetsRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftAssetsRouteContext): Promise<Response> {
  return workshopAuthoringReadHttpHandlers.getAssets(request, context.params);
}
