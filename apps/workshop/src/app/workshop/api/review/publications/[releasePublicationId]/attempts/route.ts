import { workshopPublicationHttpHandlers } from '../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopPublicationAttemptRouteContext = Readonly<{
  params: Promise<Readonly<{ releasePublicationId: string }>>;
}>;

export function POST(
  request: Request,
  context: WorkshopPublicationAttemptRouteContext,
): Promise<Response> {
  return workshopPublicationHttpHandlers.retryPublication(
    request,
    context.params,
  );
}
