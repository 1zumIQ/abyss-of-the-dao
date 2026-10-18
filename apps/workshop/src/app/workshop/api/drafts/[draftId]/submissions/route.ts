import {
  workshopValidationExecutionHttpHandlers,
} from '../../../validation/_lib/execution-runtime-handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

type DraftSubmissionRouteContext = Readonly<{
  params: Promise<Readonly<{ draftId: string }>>;
}>;

export function POST(
  request: Request,
  context: DraftSubmissionRouteContext,
): Promise<Response> {
  return workshopValidationExecutionHttpHandlers.submitDraft(
    request,
    context.params,
  );
}
