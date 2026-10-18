import { workshopPublisherAdminHttpHandlers } from '../../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type PublisherRoleRouteContext = Readonly<{
  params: Promise<Readonly<{ publisherId: string; role: string }>>;
}>;

export function PUT(
  request: Request,
  context: PublisherRoleRouteContext,
): Promise<Response> {
  return workshopPublisherAdminHttpHandlers.grantRole(request, context.params);
}

export function DELETE(
  request: Request,
  context: PublisherRoleRouteContext,
): Promise<Response> {
  return workshopPublisherAdminHttpHandlers.revokeRole(request, context.params);
}
