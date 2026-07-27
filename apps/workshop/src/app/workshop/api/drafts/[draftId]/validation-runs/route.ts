import {
  workshopValidationExecutionHttpHandlers,
} from '../../../validation/_lib/execution-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

type DraftValidationRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function POST(
  request: Request,
  context: DraftValidationRouteContext,
): Promise<Response> {
  return workshopValidationExecutionHttpHandlers.validateDraft(
    request,
    context.params,
  );
}
