import { workshopAuthoringHttpHandlers } from '../../../../_lib/authoring-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  return workshopAuthoringHttpHandlers.importEntries(request, context.params);
}
