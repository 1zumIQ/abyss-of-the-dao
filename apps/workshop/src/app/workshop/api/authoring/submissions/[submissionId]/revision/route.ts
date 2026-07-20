import { workshopReviewHttpHandlers } from '../../../../review/_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type AuthoringRejectedRevisionRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

/** Authoring alias; the review-owned handler remains the single mutation boundary. */
export function POST(
  request: Request,
  context: AuthoringRejectedRevisionRouteContext,
): Promise<Response> {
  return workshopReviewHttpHandlers.createRejectedRevision(request, context.params);
}
