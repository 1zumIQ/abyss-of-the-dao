import { workshopReviewReadHttpHandlers } from '../../_lib/read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ReviewSubmissionRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

export function GET(
  request: Request,
  context: ReviewSubmissionRouteContext,
): Promise<Response> {
  return workshopReviewReadHttpHandlers.getSubmission(request, context.params);
}
