import { getWorkshopDraftUpdatePreview } from '../../../authoring/_lib/update-preview-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftUpdatePreviewRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftUpdatePreviewRouteContext): Promise<Response> {
  return getWorkshopDraftUpdatePreview(request, context.params);
}
