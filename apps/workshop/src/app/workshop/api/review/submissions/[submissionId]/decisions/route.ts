import {
  workshopReviewDecisionHttpHandler,
} from '../../../_lib/decision-runtime-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ReviewDecisionRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

export function POST(
  request: Request,
  context: ReviewDecisionRouteContext,
): Promise<Response> {
  return workshopReviewDecisionHttpHandler(request, context.params);
}
