import { workshopReviewHttpHandlers } from '../../../review/_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RejectedRevisionRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

export function POST(
  request: Request,
  context: RejectedRevisionRouteContext,
): Promise<Response> {
  return workshopReviewHttpHandlers.createRejectedRevision(request, context.params);
}
