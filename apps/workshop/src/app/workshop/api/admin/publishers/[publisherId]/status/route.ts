import { workshopPublisherAdminHttpHandlers } from '../../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type PublisherStatusRouteContext = Readonly<{
  params: Promise<Readonly<{ publisherId: string }>>;
}>;

export function PUT(
  request: Request,
  context: PublisherStatusRouteContext,
): Promise<Response> {
  return workshopPublisherAdminHttpHandlers.setStatus(request, context.params);
}
