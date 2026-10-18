import { workshopAuthoringHttpHandlers } from '../../../../../../_lib/authoring-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type PortraitVariantRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; entryId: string; variantId: string }>>;
}>;

export function DELETE(request: Request, context: PortraitVariantRouteContext): Promise<Response> {
  return workshopAuthoringHttpHandlers.deletePortraitVariant(request, context.params);
}
