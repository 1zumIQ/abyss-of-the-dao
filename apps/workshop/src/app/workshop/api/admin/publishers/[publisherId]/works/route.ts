import { workshopPublisherAdminHttpHandlers } from '../../../_lib/handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type PublisherWorksRouteContext = Readonly<{
  params: Promise<Readonly<{ publisherId: string }>>;
}>;

export function GET(
  request: Request,
  context: PublisherWorksRouteContext,
): Promise<Response> {
  return workshopPublisherAdminHttpHandlers.listWorks(request, context.params);
}
