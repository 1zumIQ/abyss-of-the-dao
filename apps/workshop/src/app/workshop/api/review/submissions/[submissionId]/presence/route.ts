import { workshopReviewPresenceHttpHandlers } from '../../../_lib/presence-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ReviewPresenceRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

/** Renews the viewer's presence on an open submission page and names the other reviewers there. */
export function PUT(
  request: Request,
  context: ReviewPresenceRouteContext,
): Promise<Response> {
  return workshopReviewPresenceHttpHandlers.renew(request, context.params);
}

/** Leaves the submission page. */
export function DELETE(
  request: Request,
  context: ReviewPresenceRouteContext,
): Promise<Response> {
  return workshopReviewPresenceHttpHandlers.leave(request, context.params);
}
