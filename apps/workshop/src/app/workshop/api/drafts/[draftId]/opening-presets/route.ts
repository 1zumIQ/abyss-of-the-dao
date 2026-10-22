import {
  workshopAuthoringSectionMutationHandlers,
} from '../../../authoring/_lib/section-mutation-handlers';
import {
  workshopAuthoringSectionReadHandlers,
} from '../../../authoring/_lib/section-read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftOpeningPresetsRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftOpeningPresetsRouteContext): Promise<Response> {
  return workshopAuthoringSectionReadHandlers.getOpeningPresets(request, context.params);
}

export function PUT(request: Request, context: DraftOpeningPresetsRouteContext): Promise<Response> {
  return workshopAuthoringSectionMutationHandlers.updateOpeningPresets(request, context.params);
}
