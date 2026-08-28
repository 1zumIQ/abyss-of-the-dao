import { workshopReviewReadHttpHandlers } from '../../../../review/_lib/read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type AuthoringSubmissionRejectionRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

export function GET(
  request: Request,
  context: AuthoringSubmissionRejectionRouteContext,
): Promise<Response> {
  return workshopReviewReadHttpHandlers.getRejection(request, context.params);
}
