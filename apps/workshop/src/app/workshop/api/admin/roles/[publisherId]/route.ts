import { workshopPublisherAdminHttpHandlers } from '../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type PublisherRolesRouteContext = Readonly<{
  params: Promise<Readonly<{ publisherId: string }>>;
}>;

export function GET(
  request: Request,
  context: PublisherRolesRouteContext,
): Promise<Response> {
  return workshopPublisherAdminHttpHandlers.listRoleHistory(request, context.params);
}
