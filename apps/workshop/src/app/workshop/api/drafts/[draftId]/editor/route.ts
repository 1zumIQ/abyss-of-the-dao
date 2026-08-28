import {
  getWorkshopAuthoringEditor,
} from '../../../_lib/authoring-editor-read-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftEditorRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftEditorRouteContext): Promise<Response> {
  return getWorkshopAuthoringEditor(request, context.params);
}
