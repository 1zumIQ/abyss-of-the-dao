import { workshopAuthoringHttpHandlers } from '../../../../_lib/authoring-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type NextVersionRouteContext = Readonly<{
  params: Promise<Readonly<{ packageRecordId: string }>>;
}>;

export function POST(request: Request, context: NextVersionRouteContext): Promise<Response> {
  return workshopAuthoringHttpHandlers.createNextVersion(request, context.params);
}
