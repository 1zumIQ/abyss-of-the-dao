import { createWorkshopReviewHeadHandler } from '../../../_lib/head';
import { workshopReviewHttpHandlers } from '../../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ReviewReadmeRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

export function GET(
  request: Request,
  context: ReviewReadmeRouteContext,
): Promise<Response> {
  return workshopReviewHttpHandlers.getSubmissionReadme(request, context.params);
}

export const HEAD = createWorkshopReviewHeadHandler(GET);
