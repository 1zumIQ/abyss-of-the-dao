import { workshopValidationHttpHandlers } from '../../../validation/_lib/runtime-handlers';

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
  return workshopValidationHttpHandlers.validateDraft(request, context.params);
}
