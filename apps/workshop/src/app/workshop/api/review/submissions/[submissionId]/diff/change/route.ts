import { workshopReviewReadHttpHandlers } from '../../../../_lib/read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type SubmissionDiffChangeRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

export function GET(
  request: Request,
  context: SubmissionDiffChangeRouteContext,
): Promise<Response> {
  return workshopReviewReadHttpHandlers.getDiffChange(request, context.params);
}
