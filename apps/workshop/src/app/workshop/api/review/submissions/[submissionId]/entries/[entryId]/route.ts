import { createWorkshopReviewHeadHandler } from '../../../../_lib/head';
import { workshopReviewHttpHandlers } from '../../../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ReviewEntryRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string; entryId: string }>>;
}>;

export function GET(
  request: Request,
  context: ReviewEntryRouteContext,
): Promise<Response> {
  return workshopReviewHttpHandlers.getSubmissionEntry(request, context.params);
}

export const HEAD = createWorkshopReviewHeadHandler(GET);
