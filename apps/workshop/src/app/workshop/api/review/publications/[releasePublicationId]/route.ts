import { workshopPublicationHttpHandlers } from '../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopPublicationRouteContext = Readonly<{
  params: Promise<Readonly<{ releasePublicationId: string }>>;
}>;

export function GET(
  request: Request,
  context: WorkshopPublicationRouteContext,
): Promise<Response> {
  return workshopPublicationHttpHandlers.getPublicationStatus(
    request,
    context.params,
  );
}
