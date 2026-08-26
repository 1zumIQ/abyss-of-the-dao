import {
  handleWorkshopValidationRunStatus,
} from '../_lib/run-status-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ValidationRunRouteContext = Readonly<{
  params: Promise<Readonly<{ runId: string }>>;
}>;

export function GET(
  request: Request,
  context: ValidationRunRouteContext,
): Promise<Response> {
  return handleWorkshopValidationRunStatus(request, context.params);
}
