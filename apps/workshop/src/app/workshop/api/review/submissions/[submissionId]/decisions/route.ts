import { workshopReviewHttpHandlers } from '../../../_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ReviewDecisionRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

export function POST(
  request: Request,
  context: ReviewDecisionRouteContext,
): Promise<Response> {
  return workshopReviewHttpHandlers.decide(request, context.params);
}
