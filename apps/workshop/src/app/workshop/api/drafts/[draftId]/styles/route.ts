import {
  workshopAuthoringSectionMutationHandlers,
} from '../../../authoring/_lib/section-mutation-handlers';
import {
  workshopAuthoringSectionReadHandlers,
} from '../../../authoring/_lib/section-read-handlers';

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
