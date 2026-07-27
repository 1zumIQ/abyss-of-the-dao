import {
  workshopPublicationRetryHttpHandler,
} from '../../_lib/retry-runtime-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopPublicationAttemptRouteContext = Readonly<{
  params: Promise<Readonly<{ releasePublicationId: string }>>;
}>;

export function POST(
  request: Request,
  context: WorkshopPublicationAttemptRouteContext,
): Promise<Response> {
  return workshopPublicationRetryHttpHandler(
    request,
    context.params,
  );
}
