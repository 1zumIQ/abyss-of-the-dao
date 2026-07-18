import { workshopReviewHttpHandlers } from '../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ReviewSubmissionRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

export function GET(
  request: Request,
  context: ReviewSubmissionRouteContext,
): Promise<Response> {
  return workshopReviewHttpHandlers.getSubmission(request, context.params);
}
