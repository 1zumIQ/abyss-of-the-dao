import { workshopPublisherAdminHttpHandlers } from '../../../_lib/handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type PublisherReleasesRouteContext = Readonly<{
  params: Promise<Readonly<{ publisherId: string }>>;
}>;

export function GET(
  request: Request,
  context: PublisherReleasesRouteContext,
): Promise<Response> {
  return workshopPublisherAdminHttpHandlers.listReleases(request, context.params);
}
