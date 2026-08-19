import { workshopReviewHttpHandlers } from '../../../../review/_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type AuthoringSubmissionRejectionRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

export function GET(
  request: Request,
  context: AuthoringSubmissionRejectionRouteContext,
): Promise<Response> {
  return workshopReviewHttpHandlers.getRejection(request, context.params);
}
