import { createWorkshopReviewHeadHandler } from '../../../../_lib/head';
import { workshopReviewReadHttpHandlers } from '../../../../_lib/read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ReviewStyleRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string; stylePath: string[] }>>;
}>;

export function GET(
  request: Request,
  context: ReviewStyleRouteContext,
): Promise<Response> {
  return workshopReviewReadHttpHandlers.getSubmissionStyle(request, context.params);
}

export const HEAD = createWorkshopReviewHeadHandler(GET);
