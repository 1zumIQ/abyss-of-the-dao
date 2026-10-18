import { workshopAuthoringHttpHandlers } from '../../../../../_lib/authoring-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type PortraitVariantsRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string; entryId: string }>>;
}>;

export function POST(request: Request, context: PortraitVariantsRouteContext): Promise<Response> {
  return workshopAuthoringHttpHandlers.createPortraitVariant(request, context.params);
}
