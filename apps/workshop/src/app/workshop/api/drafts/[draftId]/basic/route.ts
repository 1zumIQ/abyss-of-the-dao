import {
  workshopAuthoringSectionMutationHandlers,
} from '../../../_lib/authoring-section-mutation-handlers';
import {
  workshopAuthoringSectionReadHandlers,
} from '../../../_lib/authoring-section-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftBasicRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftBasicRouteContext): Promise<Response> {
  return workshopAuthoringSectionReadHandlers.getBasic(request, context.params);
}

export function PUT(request: Request, context: DraftBasicRouteContext): Promise<Response> {
  return workshopAuthoringSectionMutationHandlers.updateBasic(request, context.params);
}
