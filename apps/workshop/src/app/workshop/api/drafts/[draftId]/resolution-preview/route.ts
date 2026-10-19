import {
  workshopAuthoringResolutionPreviewHttpHandlers,
} from '../../../_lib/authoring-resolution-preview-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftResolutionPreviewRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(
  request: Request,
  context: DraftResolutionPreviewRouteContext,
): Promise<Response> {
  return workshopAuthoringResolutionPreviewHttpHandlers.getResolutionPreview(
    request,
    context.params,
  );
}
