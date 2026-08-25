import {
  workshopAuthoringReadHttpHandlers,
} from '../../../_lib/authoring-read-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEditorRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftEditorRouteContext): Promise<Response> {
  return workshopAuthoringReadHttpHandlers.getEditorShell(request, context.params);
}
