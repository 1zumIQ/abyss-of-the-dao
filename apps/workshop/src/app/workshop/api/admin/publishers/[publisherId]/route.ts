import { workshopPublisherAdminHttpHandlers } from '../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type PublisherRouteContext = Readonly<{
  params: Promise<Readonly<{ publisherId: string }>>;
}>;

export function GET(
  request: Request,
  context: PublisherRouteContext,
): Promise<Response> {
  return workshopPublisherAdminHttpHandlers.getPublisher(request, context.params);
}
