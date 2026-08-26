import {
  workshopAuthoringSectionMutationHandlers,
} from '../../../_lib/authoring-section-mutation-handlers';
import {
  workshopAuthoringSectionReadHandlers,
} from '../../../_lib/authoring-section-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftStylesRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftStylesRouteContext): Promise<Response> {
  return workshopAuthoringSectionReadHandlers.getStyles(request, context.params);
}

export function POST(request: Request, context: DraftStylesRouteContext): Promise<Response> {
  return workshopAuthoringSectionMutationHandlers.createStyle(request, context.params);
}
