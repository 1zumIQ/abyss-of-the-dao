import { workshopScriptReviewAnalysisHttpHandler } from '../../../_lib/script-review-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ScriptReviewAnalysisRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

export function GET(
  request: Request,
  context: ScriptReviewAnalysisRouteContext,
): Promise<Response> {
  return workshopScriptReviewAnalysisHttpHandler(request, context.params);
}
