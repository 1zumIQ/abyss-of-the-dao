import { workshopPublisherAdminHttpHandlers } from '../../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type PublisherPunishmentsRouteContext = Readonly<{
  params: Promise<Readonly<{ publisherId: string }>>;
}>;

export function GET(
  request: Request,
  context: PublisherPunishmentsRouteContext,
): Promise<Response> {
  return workshopPublisherAdminHttpHandlers.listPunishments(request, context.params);
}
