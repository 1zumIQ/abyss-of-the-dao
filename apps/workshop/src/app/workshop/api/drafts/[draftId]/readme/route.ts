import {
  workshopAuthoringHttpHandlers,
  workshopAuthoringReadHttpHandlers,
} from '../../../_lib/authoring-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DraftReadmeRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function GET(request: Request, context: DraftReadmeRouteContext): Promise<Response> {
  return workshopAuthoringReadHttpHandlers.getReadme(request, context.params);
}

export function PUT(request: Request, context: DraftReadmeRouteContext): Promise<Response> {
  return workshopAuthoringHttpHandlers.updateReadme(request, context.params);
}
