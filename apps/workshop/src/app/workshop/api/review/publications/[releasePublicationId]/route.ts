import {
  getWorkshopPublicationStatusHttpHandler,
} from '../_lib/read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopPublicationRouteContext = Readonly<{
  params: Promise<Readonly<{ releasePublicationId: string }>>;
}>;

export function GET(
  request: Request,
  context: WorkshopPublicationRouteContext,
): Promise<Response> {
  return getWorkshopPublicationStatusHttpHandler(request, context.params);
}
