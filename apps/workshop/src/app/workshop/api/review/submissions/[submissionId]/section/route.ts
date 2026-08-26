import { workshopReviewReadHttpHandlers } from '../../../_lib/read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ReviewSubmissionSectionRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

export function GET(
  request: Request,
  context: ReviewSubmissionSectionRouteContext,
): Promise<Response> {
  return workshopReviewReadHttpHandlers.getSubmissionSection(
    request,
    context.params,
  );
}
