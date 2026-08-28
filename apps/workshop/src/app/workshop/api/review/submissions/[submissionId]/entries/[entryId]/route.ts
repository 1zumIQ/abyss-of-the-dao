import { workshopReviewReadHttpHandlers } from '../../../../_lib/read-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ReviewEntryRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string; entryId: string }>>;
}>;

export function GET(
  request: Request,
  context: ReviewEntryRouteContext,
): Promise<Response> {
  return workshopReviewReadHttpHandlers.getSubmissionEntry(request, context.params);
}

export function HEAD(
  request: Request,
  context: ReviewEntryRouteContext,
): Promise<Response> {
  return workshopReviewReadHttpHandlers.getSubmissionEntry(request, context.params);
}
