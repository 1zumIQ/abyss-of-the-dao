import {
  workshopValidationManualRestartHttpHandler,
} from '../../_lib/runtime-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type WorkshopValidationAttemptRouteContext = Readonly<{
  params: Promise<Readonly<{ validationRunId: string }>>;
}>;

export function POST(
  request: Request,
  context: WorkshopValidationAttemptRouteContext,
): Promise<Response> {
  return workshopValidationManualRestartHttpHandler(
    request,
    context.params,
  );
}
