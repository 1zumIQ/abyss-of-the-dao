import { createWorkshopReviewHeadHandler } from '../../../../_lib/head';
import { workshopReviewHttpHandlers } from '../../../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ReviewStyleRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string; stylePath: string[] }>>;
}>;

export function GET(
  request: Request,
  context: ReviewStyleRouteContext,
): Promise<Response> {
  return workshopReviewHttpHandlers.getSubmissionStyle(request, context.params);
}

export const HEAD = createWorkshopReviewHeadHandler(GET);
