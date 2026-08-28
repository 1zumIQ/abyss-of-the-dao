import { workshopReviewReadHttpHandlers } from '../../../_lib/read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type SubmissionDiffRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

export function GET(
  request: Request,
  context: SubmissionDiffRouteContext,
): Promise<Response> {
  return workshopReviewReadHttpHandlers.getDiff(request, context.params);
}
