import { workshopScriptReviewRetryHttpHandler } from '../../../../_lib/script-review-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ScriptReviewRetryRouteContext = Readonly<{
  params: Promise<Readonly<{ submissionId: string }>>;
}>;

export function POST(
  request: Request,
  context: ScriptReviewRetryRouteContext,
): Promise<Response> {
  return workshopScriptReviewRetryHttpHandler(request, context.params);
}
