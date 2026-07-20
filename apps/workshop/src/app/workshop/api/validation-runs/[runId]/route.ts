import { workshopValidationHttpHandlers } from '../../validation/_lib/runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ValidationRunRouteContext = Readonly<{
  params: Promise<Readonly<{ runId: string }>>;
}>;

export function GET(
  request: Request,
  context: ValidationRunRouteContext,
): Promise<Response> {
  return workshopValidationHttpHandlers.getValidationRun(request, context.params);
}
