import { workshopPublisherAdminHttpHandlers } from '../../../_lib/runtime-handlers';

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
