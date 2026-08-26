import { createWorkshopReviewHeadHandler } from '../../../_lib/head';
import { workshopReviewReadHttpHandlers } from '../../../_lib/read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ReviewReadmeRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

export function GET(
  request: Request,
  context: ReviewReadmeRouteContext,
): Promise<Response> {
  return workshopReviewReadHttpHandlers.getSubmissionReadme(request, context.params);
}

export const HEAD = createWorkshopReviewHeadHandler(GET);
