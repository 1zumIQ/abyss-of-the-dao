import { workshopReviewHttpHandlers } from '../../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ReviewClaimRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

export function POST(
  request: Request,
  context: ReviewClaimRouteContext,
): Promise<Response> {
  return workshopReviewHttpHandlers.acquireClaim(request, context.params);
}

export function DELETE(
  request: Request,
  context: ReviewClaimRouteContext,
): Promise<Response> {
  return workshopReviewHttpHandlers.releaseClaim(request, context.params);
}
