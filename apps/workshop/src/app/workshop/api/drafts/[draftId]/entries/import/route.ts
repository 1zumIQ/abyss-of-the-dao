import { workshopAuthoringHttpHandlers } from '../../../../_lib/authoring-runtime-handlers';

type RouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  return workshopAuthoringHttpHandlers.importEntries(request, context.params);
}
